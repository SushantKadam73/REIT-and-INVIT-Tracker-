#!/usr/bin/env node
/**
 * discover.mjs — NSE corporate-announcements discovery for REITs/InvITs.
 *
 * Rules:
 *  1. NEVER mutate data/trusts.json. Newly discovered symbols go strictly to
 *     data/candidates.json with status: "discovered_raw".
 *  2. Fix NSE date parsing (parseIsoDate -> YYYY-MM-DD; never slice '16-Sep-202').
 *  3. Enforce strict document pre-filter (reject Regulation 60 / NCD / Debenture /
 *     Commercial Paper / Newspaper / Audio / Transcript / Analyst Meet / Intimation of
 *     Board Meeting) before queuing to data/filings-queue.json.
 *  4. Only queue distribution filings for approved trusts (in trusts.json, !needsReview).
 *  5. Bounded AbortSignal timeout + Retry-After/exponential backoff + deduplicated alerts.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { fetchWithRetry } from "./lib/http.mjs";
import { parseIsoDate } from "./lib/dates.mjs";
import { addAlerts } from "./lib/alerts.mjs";
import { loadCandidatesDoc, saveCandidatesDoc } from "./lib/candidates.mjs";
import { looksLikeDebtAnnouncement, classifyDistributionFiling } from "./lib/filing-filter.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadJson(rel, fallback) {
  try {
    if (existsSync(join(root, rel))) return JSON.parse(readFileSync(join(root, rel), "utf8"));
  } catch {
    /* fall through */
  }
  return fallback;
}

const NSE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "application/json",
  Referer: "https://www.nseindia.com/companies-listing/corporate-filings-announcements",
};

async function fetchNseFeed() {
  const warm = await fetchWithRetry(
    "https://www.nseindia.com",
    { headers: { "User-Agent": NSE_HEADERS["User-Agent"] }, redirect: "follow" },
    { timeoutMs: 15000, maxRetries: 2 }
  );
  const setCookies = warm.headers.getSetCookie?.() ?? [];
  const cookie = setCookies.map((c) => c.split(";")[0]).join("; ");

  const res = await fetchWithRetry(
    "https://www.nseindia.com/api/corporate-announcements?index=invitsreits",
    { headers: { ...NSE_HEADERS, ...(cookie ? { Cookie: cookie } : {}) } },
    { timeoutMs: 15000, maxRetries: 3 }
  );
  if (!res.ok) throw new Error(`NSE feed -> HTTP ${res.status}`);
  const j = await res.json();
  return Array.isArray(j) ? j : [];
}

async function main() {
  const trustsDoc = loadJson("data/trusts.json", null);
  if (!trustsDoc || !Array.isArray(trustsDoc.universe)) {
    console.error("FATAL: data/trusts.json missing or unreadable");
    process.exit(1);
  }

  const candState = loadCandidatesDoc(root);
  const alerts = [];

  let rows;
  try {
    rows = await fetchNseFeed();
  } catch (e) {
    console.error(`NSE feed fetch failed: ${e.message} — leaving data untouched`);
    addAlerts(root, [
      {
        key: "discover-failed",
        type: "discover-failed",
        message: `NSE invitsreits feed failed: ${e.message}`,
        at: new Date().toISOString(),
      },
    ]);
    process.exit(0); // discovery failure must not break nightly pipeline
  }
  console.log(`NSE invitsreits feed: ${rows.length} announcements`);

  const approvedSymbols = new Set(
    trustsDoc.universe.filter((t) => t.isin && !t.needsReview).map((t) => String(t.nseSymbol).toUpperCase())
  );
  const knownSymbols = new Set([
    ...trustsDoc.universe.map((t) => String(t.nseSymbol || "").toUpperCase()),
    ...candState.list.map((c) => String(c.nseSymbol || "").toUpperCase()),
  ]);

  const newCandidates = [];

  // 1) New-trust discovery -> ONLY data/candidates.json (never mutate trusts.json!)
  for (const row of rows) {
    const symbol = String(row.symbol || "").trim().toUpperCase();
    if (!symbol || knownSymbols.has(symbol)) continue;
    if (looksLikeDebtAnnouncement(row)) continue;

    const firstSeen = parseIsoDate(row.an_dt) || parseIsoDate(row.sort_date) || new Date().toISOString().slice(0, 10);
    const stub = {
      nseSymbol: symbol,
      name: String(row.sm_name || symbol).trim(),
      status: "discovered_raw",
      bseCode: null,
      isin: row.isin && /^INE[0-9A-Z]{8}[0-9]$/.test(String(row.isin).trim()) ? String(row.isin).trim() : null,
      type: null,
      sector: null,
      sponsor: null,
      lotSize: null,
      firstSeen,
      sourceUrl: row.attchmntFile || null,
      note: "Auto-discovered from NSE invitsreits feed — verify ISIN, BSE code, series (RR/IV), and lotSize=1 before promoting to data/trusts.json.",
    };
    newCandidates.push(stub);
    knownSymbols.add(symbol);
  }

  if (newCandidates.length > 0) {
    candState.list.push(...newCandidates);
    saveCandidatesDoc(root, candState);
    for (const c of newCandidates) {
      console.log(`NEW  ${c.nseSymbol}: candidate added to data/candidates.json (status=discovered_raw)`);
      alerts.push({
        key: `new-candidate::${c.nseSymbol}`,
        type: "new-trust",
        message: `New symbol ${c.nseSymbol} found on NSE invitsreits feed — added to data/candidates.json for review.`,
        at: new Date().toISOString(),
      });
    }
  } else {
    console.log("No new candidate trusts discovered.");
  }

  // 2) Distribution-filing queue (strictly pre-filtered + approved universe only)
  const queue = loadJson("data/filings-queue.json", []);
  const seen = new Set(queue.map((f) => String(f.seq_id ?? `${f.symbol}|${f.date}|${f.pdfUrl}`)));
  let added = 0;
  let rejectedNoise = 0;
  let skippedCandidate = 0;

  for (const row of rows) {
    const symbol = String(row.symbol || "").trim().toUpperCase();
    const pdfUrl = row.attchmntFile || null;
    if (!symbol || !pdfUrl) continue;

    const verdict = classifyDistributionFiling(row);
    if (!verdict.accept) {
      rejectedNoise++;
      continue;
    }

    if (!approvedSymbols.has(symbol)) {
      skippedCandidate++;
      continue;
    }

    const isoDate = parseIsoDate(row.an_dt) || parseIsoDate(row.sort_date) || null;
    const filing = {
      symbol,
      date: isoDate,
      desc: (row.attchmntText || row.desc || "").trim(),
      docType: verdict.docType,
      pdfUrl,
      seq_id: row.seq_id ?? null,
      queuedAt: new Date().toISOString(),
    };
    const dedupeKey = String(filing.seq_id ?? `${filing.symbol}|${filing.date}|${filing.pdfUrl}`);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    queue.push(filing);
    added++;
  }

  writeFileSync(join(root, "data/filings-queue.json"), JSON.stringify(queue, null, 2) + "\n");
  console.log(
    `filings-queue.json: ${added} queued, ${rejectedNoise} non-distribution/debt/BM filings filtered, ${skippedCandidate} unapproved candidate filings skipped, ${queue.length} total in queue.`
  );

  addAlerts(root, alerts);
}

main().catch((e) => {
  console.error(`FATAL: ${e.message}`);
  process.exit(1);
});
