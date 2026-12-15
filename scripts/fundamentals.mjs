#!/usr/bin/env node
/**
 * fundamentals.mjs — cross-check / refresh Upstox marketCapCr & corporate actions.
 *
 * Rules:
 *  - Respects PRICE_FEED_ENABLED=false licensing guard.
 *  - Missing token calls addAlert() (deduplicated) before exiting 0 (auxiliary check).
 *  - Uses AbortSignal timeout + Retry-After / bounded exponential backoff.
 *  - Does NOT swallow 401 errors inside Promise.all catches.
 *  - CRITICAL: NEVER refreshes `asOf` or `navDate` when underlying NAV/LTV didn't actually update
 *    (updating `marketCapCr` alone never bumps `asOf`!).
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { fetchWithRetry, sleep } from "./lib/http.mjs";
import { compareDistributionsChronological } from "./lib/dates.mjs";
import { addAlert } from "./lib/alerts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.UPSTOX_ANALYTICS_TOKEN || process.env.UPSTOX_API_KEY;
const FEED_FLAG = String(process.env.PRICE_FEED_ENABLED ?? "true").trim().toLowerCase();
const FEED_DISABLED = ["false", "0", "no", "off", "disabled"].includes(FEED_FLAG);

if (FEED_DISABLED) {
  console.log(
    "PRICE_FEED_ENABLED=false — skipping Upstox fundamentals cross-check (public licensing guard)."
  );
  process.exit(0);
}

const loadJson = (rel, fallback) => {
  try {
    if (existsSync(join(root, rel))) return JSON.parse(readFileSync(join(root, rel), "utf8"));
  } catch {
    /* fall through */
  }
  return fallback;
};

if (!TOKEN) {
  const msg =
    "UPSTOX_ANALYTICS_TOKEN / UPSTOX_API_KEY is not set — skipping fundamentals cross-check.";
  console.warn(msg);
  addAlert(root, "missing-token-fundamentals", msg, "missing-token");
  process.exit(0);
}

async function upstox(path) {
  await sleep(300);
  const res = await fetchWithRetry(
    `https://api.upstox.com${path}`,
    {
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" },
    },
    { timeoutMs: 15000, maxRetries: 3, baseDelayMs: 600 }
  );
  if (res.status === 401) {
    const err = new Error(
      "Analytics token expired — regenerate at account.upstox.com/developer/apps → Analytics"
    );
    err.status = 401;
    throw err;
  }
  if (res.status === 404 || res.status === 422) return null;
  if (!res.ok) throw new Error(`Upstox ${path} -> HTTP ${res.status}`);
  return res.json();
}

const posNum = (v) => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
};

async function main() {
  const trusts = loadJson("data/trusts.json", { universe: [] }).universe;
  const fundamentals = loadJson("data/fundamentals.json", {});
  const distributions = loadJson("data/distributions.json", {});
  let updated = 0;

  for (const t of trusts) {
    if (!t.isin || t.needsReview) {
      console.warn(`SKIP ${t.nseSymbol}: no ISIN or awaiting review`);
      continue;
    }
    const sym = t.nseSymbol;
    const f = { ...(fundamentals[sym] || {}) };
    try {
      // Allow 401/network errors to propagate; 404/422 already resolve to null inside upstox()
      const [profile, ratios, corpActions] = await Promise.all([
        upstox(`/historical-data/v1/user/get-company-profile?isin=${t.isin}`),
        upstox(`/historical-data/v1/user/get-key-ratios?isin=${t.isin}`),
        upstox(`/historical-data/v1/user/get-corporate-actions?isin=${t.isin}`),
      ]);

      const p = profile?.data || profile || {};
      const r = ratios?.data || ratios || {};
      let marketCapTouched = false;
      let navOrLtvUpdated = false;

      const marketCapCr =
        posNum(r.marketCapCr) ??
        posNum(r.market_cap_cr) ??
        (posNum(p.marketCap) ? posNum(p.marketCap) / 1e7 : null);
      if (marketCapCr && Math.round(marketCapCr) !== f.marketCapCr) {
        f.marketCapCr = Math.round(marketCapCr);
        marketCapTouched = true;
      }

      // Guard: only update asOf if underlying NAV/LTV actually updated (Upstox does not
      // supply audited NAV/LTV, so asOf / navDate stay strictly at primary filing dates).
      if (navOrLtvUpdated) {
        f.asOf = new Date().toISOString().slice(0, 10);
      }

      // Cross-check corporate actions against chronologically latest distribution row
      const actions = corpActions?.data || corpActions;
      if (Array.isArray(actions) && actions.length > 0) {
        const latest = actions[0];
        const amt = posNum(latest.dividend ?? latest.amount ?? latest.value);
        const dists = [...(distributions[sym] || [])].sort(compareDistributionsChronological);
        const lastDPU = dists.length ? dists[dists.length - 1].totalDPU : null;
        if (amt && lastDPU != null && lastDPU > 0 && Math.abs(amt - lastDPU) / lastDPU > 0.1) {
          console.warn(`XCHK ${sym}: Upstox corp-action ₹${amt} vs recorded totalDPU ₹${lastDPU} — review`);
          addAlert(
            root,
            "fundamentals-divergence",
            `${sym}: Upstox corporate action (₹${amt}/unit) diverges >10% from latest recorded totalDPU (₹${lastDPU}).`,
            `fundamentals-divergence::${sym}::${amt}::${lastDPU}`
          );
        }
      }

      if (marketCapTouched || navOrLtvUpdated) {
        fundamentals[sym] = f;
        updated++;
        console.log(`OK   ${sym}: marketCapCr refreshed (NAV/LTV asOf preserved)`);
      } else {
        console.log(`--   ${sym}: nothing new from Upstox fundamentals`);
      }
    } catch (e) {
      console.error(`FAIL ${sym}: ${e.message}`);
      if (e.status === 401) {
        addAlert(root, "token-401", `${e.message} (detected during fundamentals cross-check)`, "token-401");
        break;
      }
    }
  }

  writeFileSync(join(root, "data/fundamentals.json"), JSON.stringify(fundamentals, null, 2) + "\n");
  console.log(`\nfundamentals.json: ${updated}/${trusts.length} trusts updated (NAV/LTV dates preserved).`);
}

main().catch((e) => {
  console.error(`FATAL: ${e.message}`);
  process.exit(1);
});
