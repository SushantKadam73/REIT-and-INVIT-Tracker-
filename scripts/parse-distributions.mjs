#!/usr/bin/env node
/**
 * parse-distributions.mjs — ingest official IR distribution tables & queued PDFs.
 *
 * Pipeline:
 *  1. HTML IR table parsers (INDUSINVIT, ANANTAM, PGINVIT, INDIGRID, EMBASSY, NXST, BAGMANE)
 *     fetch official investor-relations pages / linked cumulative PDFs and reconcile via eventKey.
 *  2. Automatic retry of existing `partial_split` entries in data/distributions.json
 *     without ever clobbering `complete` rows with null.
 *  3. Queued Board-Outcome & Form 64B/77 PDFs from data/filings-queue.json:
 *     - Rejects stale noise (Reg 60 / NCD / BM intimations / ads) & unapproved symbols.
 *     - Extracts text with poppler `pdftotext` and safe `pdf-parse` v1/v2 fallback.
 *     - Validates `quarter`, `fy`, ISO dates, and component sum within ±₹0.02.
 *     - Deduplicates by `eventKey` ("${symbol}::${fy}::${quarter}") and bumps `revision`
 *       + appends `supersededUrls` when Form 64B/77 or revisions update a row.
 *     - Never writes `quarter: null` rows to distributions.json.
 */

import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from "fs";
import { join, dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { tmpdir } from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { fetchWithRetry, sleep } from "./lib/http.mjs";
import { isValidIsoDate, compareDistributionsChronological } from "./lib/dates.mjs";
import { addAlerts } from "./lib/alerts.mjs";
import { classifyDistributionFiling } from "./lib/filing-filter.mjs";
import { finalizeParsedRow, sumsToTotal, makeEventKey } from "./parsers/_utils.mjs";

const execFileAsync = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const ARGS = new Set(process.argv.slice(2));
const QUEUE_ONLY = ARGS.has("--queue-only");
const IR_ONLY = ARGS.has("--ir-only");
const NO_RETRY = ARGS.has("--no-retry");

const loadJson = (rel, fallback) => {
  try {
    if (existsSync(join(root, rel))) return JSON.parse(readFileSync(join(root, rel), "utf8"));
  } catch {
    /* fall through */
  }
  return fallback;
};

const FETCH_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Referer: "https://www.nseindia.com/",
};

async function extractPdfText(buf) {
  const tmp = join(tmpdir(), `filing-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
  writeFileSync(tmp, buf);
  try {
    try {
      const { stdout } = await execFileAsync("pdftotext", ["-layout", tmp, "-"], {
        maxBuffer: 32 * 1024 * 1024,
        timeout: 30000,
      });
      if (stdout && stdout.trim().length > 0) return stdout;
    } catch {
      /* pdftotext unavailable or failed — fall back to pdf-parse */
    }
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      /* ignore cleanup errors */
    }
  }

  try {
    const mod = await import("pdf-parse");
    const fn = typeof mod.default === "function" ? mod.default : typeof mod === "function" ? mod : null;
    if (fn) {
      const out = await fn(buf);
      return out?.text || "";
    }
    if (typeof mod.PDFParse === "function") {
      const parser = new mod.PDFParse({ data: buf });
      const out = await parser.getText();
      if (typeof parser.destroy === "function") await parser.destroy().catch(() => {});
      return out?.text || "";
    }
    throw new Error("Unsupported pdf-parse module export shape");
  } catch (e) {
    const err = new Error(
      `PDF text extraction unavailable on this host (pdftotext + pdf-parse not available): ${e.message}`
    );
    err.toolUnavailable = true;
    throw err;
  }
}

async function downloadBuffer(url, referer = "https://www.nseindia.com/") {
  const res = await fetchWithRetry(
    url,
    { headers: { ...FETCH_HEADERS, Referer: referer } },
    { timeoutMs: 20000, maxRetries: 3, baseDelayMs: 700 }
  );
  if (!res.ok) throw new Error(`Download ${url} -> HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function downloadText(url) {
  const res = await fetchWithRetry(
    url,
    { headers: { "User-Agent": FETCH_HEADERS["User-Agent"], Accept: "text/html,application/xhtml+xml" } },
    { timeoutMs: 15000, maxRetries: 2, baseDelayMs: 600 }
  );
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res.text();
}

async function loadParserModule(symbol) {
  const dir = join(root, "scripts/parsers");
  try {
    const files = readdirSync(dir);
    if (files.includes(`${symbol}.mjs`)) {
      return await import(pathToFileURL(join(dir, `${symbol}.mjs`)).href);
    }
  } catch {
    /* ignore */
  }
  return await import(pathToFileURL(join(dir, "generic.mjs")).href);
}

function isRowComplete(row) {
  if (!row) return false;
  if (row.status === "complete") return true;
  if (row.status === "partial_split" || row.status === "pending_review") return false;
  return sumsToTotal(row, 0.02);
}

function numbersDiffer(a, b) {
  const fields = ["totalDPU", "interest", "dividend", "returnOfCapital", "directRent", "other"];
  for (const f of fields) {
    const va = a?.[f] ?? 0;
    const vb = b?.[f] ?? 0;
    if (Math.abs(va - vb) > 0.0005) return true;
  }
  return false;
}

/**
 * Reconcile an incoming finalized distribution row into `list` by `eventKey`.
 * Never clobbers an already-complete row with null/incomplete values.
 * Bumps `revision` and appends `supersededUrls` when Form 64B/77 or complete updates arrive.
 */
export function upsertDistributionRow(symbol, list, incoming, meta = {}) {
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  if (!incoming || !incoming.quarter || !incoming.fy || incoming.totalDPU == null) {
    return { action: "rejected_invalid", row: incoming };
  }

  const eventKey = incoming.eventKey || makeEventKey(symbol, incoming.fy, incoming.quarter, incoming.tranche);
  const candidate = {
    ...incoming,
    eventKey,
    fetchedAt: incoming.fetchedAt || nowIso,
    asOf: incoming.asOf || incoming.recordDate || incoming.paymentDate || todayIso,
  };

  // Match by exact eventKey first, then fallback to (fy, quarter) when legacy row lacks eventKey
  let idx = list.findIndex((d) => d.eventKey && d.eventKey === eventKey);
  if (idx < 0) {
    idx = list.findIndex(
      (d) =>
        !d.eventKey &&
        d.fy === candidate.fy &&
        d.quarter === candidate.quarter &&
        (!candidate.tranche || !d.recordDate || !candidate.recordDate || d.recordDate === candidate.recordDate)
    );
  }

  if (idx < 0) {
    list.push(candidate);
    return { action: "inserted", row: candidate };
  }

  const existing = list[idx];
  const existingComplete = isRowComplete(existing);
  const incomingComplete = isRowComplete(candidate);

  // Rule 1: NEVER clobber a complete row with an incomplete/null parse
  if (existingComplete && !incomingComplete) {
    list[idx] = {
      ...existing,
      eventKey: existing.eventKey || eventKey,
      status: "complete",
      recordDate: existing.recordDate || (isValidIsoDate(candidate.recordDate) ? candidate.recordDate : null),
      exDate: existing.exDate || (isValidIsoDate(candidate.exDate) ? candidate.exDate : null),
      paymentDate: existing.paymentDate || (isValidIsoDate(candidate.paymentDate) ? candidate.paymentDate : null),
    };
    return { action: "preserved_complete", row: list[idx] };
  }

  const superseded = new Set(Array.isArray(existing.supersededUrls) ? existing.supersededUrls : []);
  if (existing.sourceUrl && candidate.sourceUrl && existing.sourceUrl !== candidate.sourceUrl) {
    superseded.add(existing.sourceUrl);
  }

  // Rule 2: Upgrade partial_split -> complete, OR update complete on Form 64B/77 / changed components
  const changed = numbersDiffer(existing, candidate);
  if ((!existingComplete && incomingComplete) || (existingComplete && incomingComplete && (changed || meta.isForm64B))) {
    const cleanNote =
      incomingComplete && existing.note && /split unavailable|incomplete/i.test(existing.note)
        ? candidate.note
        : candidate.note ?? existing.note;

    const merged = {
      ...existing,
      ...candidate,
      eventKey,
      status: "complete",
      revision: (existing.revision || 1) + (changed || !existingComplete || meta.isForm64B ? 1 : 0),
      supersededUrls: [...superseded],
      recordDate: candidate.recordDate || existing.recordDate || null,
      exDate: candidate.exDate || existing.exDate || null,
      paymentDate: candidate.paymentDate || existing.paymentDate || null,
      ...(cleanNote ? { note: cleanNote } : {}),
    };
    if (!cleanNote) delete merged.note;
    list[idx] = merged;
    return { action: !existingComplete ? "upgraded_complete" : "revised", row: merged };
  }

  // Rule 3: Both complete and numerically identical -> backfill missing dates/metadata only
  if (existingComplete && incomingComplete) {
    list[idx] = {
      ...existing,
      eventKey: existing.eventKey || eventKey,
      status: "complete",
      revision: existing.revision || 1,
      supersededUrls: Array.isArray(existing.supersededUrls) ? existing.supersededUrls : [],
      recordDate: existing.recordDate || candidate.recordDate || null,
      exDate: existing.exDate || candidate.exDate || null,
      paymentDate: existing.paymentDate || candidate.paymentDate || null,
    };
    return { action: "unchanged", row: list[idx] };
  }

  // Rule 4: Both incomplete -> merge any newly found non-null components/dates without null-clobbering
  const mergedPartial = {
    ...existing,
    eventKey,
    status: "partial_split",
    totalDPU: candidate.totalDPU ?? existing.totalDPU,
    interest: candidate.interest ?? existing.interest ?? null,
    dividend: candidate.dividend ?? existing.dividend ?? null,
    returnOfCapital: candidate.returnOfCapital ?? existing.returnOfCapital ?? null,
    ...(candidate.directRent != null || existing.directRent != null
      ? { directRent: candidate.directRent ?? existing.directRent }
      : {}),
    other: candidate.other ?? existing.other ?? null,
    recordDate: candidate.recordDate || existing.recordDate || null,
    exDate: candidate.exDate || existing.exDate || null,
    paymentDate: candidate.paymentDate || existing.paymentDate || null,
    revision: existing.revision || 1,
    supersededUrls: [...superseded],
    fetchedAt: nowIso,
  };
  list[idx] = mergedPartial;
  return { action: "partial_merged", row: mergedPartial };
}

async function ingestIrTables(approvedSymbols, distributions, alerts) {
  const irSymbols = ["INDUSINVIT", "ANANTAM", "PGINVIT", "INDIGRID", "EMBASSY", "NXST", "BAGMANE"];
  let inserted = 0;
  let upgraded = 0;
  let revised = 0;

  for (const sym of irSymbols) {
    if (!approvedSymbols.has(sym)) continue;
    try {
      const mod = await loadParserModule(sym);
      if (!mod.IR_URL) continue;
      await sleep(300);
      const html = await downloadText(mod.IR_URL);
      const list = distributions[sym] || (distributions[sym] = []);

      let rows = [];
      if (typeof mod.parseHtml === "function") {
        rows = await mod.parseHtml(html, { sourceUrl: mod.IR_URL });
      }

      if (rows.length === 0 && typeof mod.discoverIrPdfUrls === "function") {
        const pdfUrls = mod.discoverIrPdfUrls(html, mod.IR_URL);
        for (const pdfUrl of pdfUrls.slice(0, 2)) {
          const buf = await downloadBuffer(pdfUrl, mod.IR_URL);
          const text = await extractPdfText(buf);
          const parsed = await mod.parse(text, { symbol: sym, pdfUrl, desc: "Official IR Distribution Schedule" });
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          for (const p of arr) {
            if (p && p.totalDPU != null) {
              const fin = finalizeParsedRow(sym, p, pdfUrl);
              if (fin.quarter && fin.fy) rows.push(fin);
            }
          }
        }
      }

      for (const row of rows) {
        const res = upsertDistributionRow(sym, list, row);
        if (res.action === "inserted") inserted++;
        else if (res.action === "upgraded_complete") upgraded++;
        else if (res.action === "revised") revised++;
      }
      console.log(`IR   ${sym}: inspected ${rows.length} row(s) from ${mod.IR_URL}`);
    } catch (e) {
      console.warn(`IR   ${sym} skipped: ${e.message}`);
      alerts.push({
        key: `ir-sync-failed::${sym}`,
        type: "ir-sync-failed",
        message: `${sym}: IR table sync failed (${e.message}) — kept existing data.`,
        at: new Date().toISOString(),
      });
    }
  }

  return { inserted, upgraded, revised };
}

async function processPdfForSymbol(symbol, pdfUrl, filingMeta, distributions) {
  const mod = await loadParserModule(symbol);
  const buf = await downloadBuffer(pdfUrl);
  const text = await extractPdfText(buf);
  const parsedRaw = (await mod.parse(text, filingMeta)) || {};
  const items = Array.isArray(parsedRaw) ? parsedRaw : [parsedRaw];

  const list = distributions[symbol] || (distributions[symbol] = []);
  const results = [];
  for (const item of items) {
    if (!item || item.totalDPU == null) continue;
    const fin = finalizeParsedRow(symbol, item, pdfUrl);
    if (!fin.quarter || !fin.fy) continue;
    const outcome = upsertDistributionRow(symbol, list, fin, { isForm64B: Boolean(item.isForm64B) });
    results.push({ outcome: outcome.action, row: outcome.row });
  }
  return results;
}

async function main() {
  const trustsDoc = loadJson("data/trusts.json", { universe: [] });
  const approvedSymbols = new Set(
    (trustsDoc.universe || []).filter((t) => t.isin && !t.needsReview).map((t) => String(t.nseSymbol).toUpperCase())
  );
  const distributions = loadJson("data/distributions.json", {});
  const alerts = [];
  let parsedCount = 0;
  let fallbackCount = 0;

  // Step 1: Reusable HTML IR table parsers
  if (!QUEUE_ONLY) {
    const irStats = await ingestIrTables(approvedSymbols, distributions, alerts);
    console.log(
      `IR sync summary: ${irStats.inserted} inserted, ${irStats.upgraded} upgraded, ${irStats.revised} revised.`
    );
  }

  if (!IR_ONLY) {
    // Step 2: Automatic retry of remaining partial_split entries in distributions.json
    if (!NO_RETRY) {
      for (const sym of Object.keys(distributions)) {
        if (!approvedSymbols.has(sym)) continue;
        const rows = distributions[sym] || [];
        for (const r of [...rows]) {
          if (isRowComplete(r)) continue;
          if (!r.sourceUrl || !/\.pdf(?:$|\?)/i.test(r.sourceUrl)) continue;
          try {
            await sleep(400);
            const res = await processPdfForSymbol(sym, r.sourceUrl, { symbol: sym, pdfUrl: r.sourceUrl, desc: r.note || "" }, distributions);
            if (res.some((x) => x.outcome === "upgraded_complete")) {
              console.log(`RETRY ${sym}: upgraded partial_split ${r.quarter} from ${r.sourceUrl}`);
              parsedCount++;
            }
          } catch (e) {
            console.warn(`RETRY ${sym} (${r.quarter}) failed: ${e.message}`);
          }
        }
      }
    }

    // Step 3: Process filings-queue.json
    const queue = loadJson("data/filings-queue.json", []);
    const remaining = [];

    for (const filing of queue) {
      const symbol = String(filing.symbol || "").trim().toUpperCase();
      const pdfUrl = filing.pdfUrl;
      if (!symbol || !pdfUrl) continue;

      // Drop noise filings (Reg 60, NCD, BM intimations, ads) and unapproved candidates
      const verdict = classifyDistributionFiling({
        desc: filing.desc,
        attchmntFile: pdfUrl,
      });
      if (!verdict.accept) {
        console.log(`DROP ${symbol}: filtered (${verdict.reason}) ${pdfUrl}`);
        continue;
      }
      if (!approvedSymbols.has(symbol)) {
        console.log(`SKIP ${symbol}: not in approved trusts.json universe`);
        continue;
      }

      const existing = distributions[symbol] || [];
      const isForm64B = verdict.docType === "form64b_77" || /\bform\s*(?:no\.?\s*)?(?:64b|77)\b/i.test(`${filing.desc || ""} ${pdfUrl}`);
      const alreadyCompleteFromUrl = existing.some((d) => d.sourceUrl === pdfUrl && isRowComplete(d));
      if (alreadyCompleteFromUrl && !isForm64B) {
        console.log(`SKIP ${symbol}: ${pdfUrl} already recorded as complete`);
        continue;
      }

      try {
        await sleep(500);
        const results = await processPdfForSymbol(symbol, pdfUrl, filing, distributions);

        if (results.length === 0) {
          const attempts = (filing.attempts || 0) + 1;
          if (attempts < 3) {
            remaining.push({ ...filing, attempts });
          } else {
            alerts.push({
              key: `parse-failed::${symbol}::${pdfUrl}`,
              type: "parse-failed",
              message: `${symbol}: dropped after ${attempts} attempts — could not extract valid quarter/totalDPU from ${pdfUrl}`,
              at: new Date().toISOString(),
            });
          }
          console.warn(`FAIL ${symbol}: no valid quarter/totalDPU extracted from ${pdfUrl}`);
          continue;
        }

        for (const res of results) {
          if (res.row.status === "complete") {
            parsedCount++;
            console.log(`OK   ${symbol}: ${res.row.eventKey} ₹${res.row.totalDPU} (${res.outcome})`);
          } else {
            fallbackCount++;
            alerts.push({
              key: `split-missing::${res.row.eventKey}`,
              type: "split-missing",
              message: `${symbol}: ${res.row.quarter} ₹${res.row.totalDPU} saved as partial_split — component split incomplete (${pdfUrl}).`,
              at: new Date().toISOString(),
            });
            console.warn(`PART ${symbol}: ${res.row.eventKey} saved as partial_split`);
          }
        }
      } catch (e) {
        if (e.toolUnavailable) {
          console.warn(`SKIP ${symbol}: ${e.message} — kept in queue without burning attempts.`);
          remaining.push(filing);
        } else {
          console.error(`FAIL ${symbol}: ${e.message}`);
          const attempts = (filing.attempts || 0) + 1;
          if (attempts < 3) remaining.push({ ...filing, attempts });
        }
      }
    }

    writeFileSync(join(root, "data/filings-queue.json"), JSON.stringify(remaining, null, 2) + "\n");
    console.log(`filings-queue.json: ${remaining.length} left in queue.`);
  }

  // Sort each symbol's distribution list deterministically (newest-first)
  for (const sym of Object.keys(distributions)) {
    if (Array.isArray(distributions[sym])) {
      distributions[sym].sort((a, b) => compareDistributionsChronological(b, a));
    }
  }

  writeFileSync(join(root, "data/distributions.json"), JSON.stringify(distributions, null, 2) + "\n");
  addAlerts(root, alerts);
  console.log(`\nDone: ${parsedCount} complete updates, ${fallbackCount} partial splits.`);
}

const isCli =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isCli) {
  main().catch((e) => {
    console.error(`FATAL: ${e.message}`);
    process.exit(1);
  });
}
