#!/usr/bin/env node
/**
 * refresh-prices.mjs — nightly EOD price + history refresh.
 *
 * Features & safety policy:
 *  - Public licensing guard: if PRICE_FEED_ENABLED is explicitly false/0/disabled,
 *    logs licensing notice and exits 0 cleanly leaving data/prices.json untouched.
 *  - Missing token calls addAlert() (deduplicated, <=25) before exiting 1.
 *  - Per-request AbortSignal timeout + Retry-After / bounded exponential backoff.
 *  - Never writes partial data/history/<ISIN>.json until the >=50% price gate passes.
 *  - Skips needsReview / missing-ISIN rows cleanly.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { fetchWithRetry, sleep } from "./lib/http.mjs";
import { isValidIsoDate } from "./lib/dates.mjs";
import { addAlert } from "./lib/alerts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.UPSTOX_ANALYTICS_TOKEN || process.env.UPSTOX_API_KEY;
const FEED_FLAG = String(process.env.PRICE_FEED_ENABLED ?? "true").trim().toLowerCase();
const FEED_DISABLED = ["false", "0", "no", "off", "disabled"].includes(FEED_FLAG);

if (FEED_DISABLED) {
  console.log(
    "PRICE_FEED_ENABLED=false — skipping automated Upstox EOD price sync (public redistribution licensing guard). Keeping existing data/prices.json."
  );
  process.exit(0);
}

if (!TOKEN) {
  const msg =
    "UPSTOX_ANALYTICS_TOKEN / UPSTOX_API_KEY is not set — EOD price refresh skipped. Add the 1-year Analytics token in GitHub Secrets or set PRICE_FEED_ENABLED=false.";
  console.error(`ERROR: ${msg}`);
  addAlert(root, "missing-token", msg, "missing-token");
  process.exit(1);
}

const trustsDoc = JSON.parse(readFileSync(join(root, "data/trusts.json"), "utf8"));
const trusts = Array.isArray(trustsDoc.universe) ? trustsDoc.universe : [];
const instrumentKey = (isin) => `NSE_EQ|${isin}`;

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
  const body = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    /* leave null */
  }
  const candleCount = parsed?.data?.candles?.length ?? null;
  console.log(`  [upstox] HTTP ${res.status} candles=${candleCount} bytes=${body.length}`);
  if (!res.ok) throw new Error(`Upstox ${path} -> HTTP ${res.status}: ${body.slice(0, 200)}`);
  return parsed;
}

function istToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

async function main() {
  const today = istToday();
  const from = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);

  const prices = {};
  const pendingHistories = {};
  let failures = 0;
  let tokenDead = false;

  const priceable = trusts.filter((t) => t.isin && !t.needsReview);
  const skipped = trusts.length - priceable.length;
  if (skipped > 0) console.log(`Skipping ${skipped} non-priceable/unapproved trust(s).`);

  for (const t of priceable) {
    if (tokenDead) {
      console.warn(`SKIP ${t.nseSymbol}: token unauthorized — not attempting further calls`);
      failures++;
      continue;
    }
    const key = encodeURIComponent(instrumentKey(t.isin));
    try {
      const j = await upstox(`/v2/historical-candle/${key}/day/${today}/${from}`);
      const candles = Array.isArray(j?.data?.candles) ? j.data.candles : [];
      const history = candles
        .filter((c) => Array.isArray(c) && typeof c[0] === "string" && isValidIsoDate(c[0].slice(0, 10)) && Number.isFinite(c[4]) && c[4] > 0)
        .map((c) => ({ d: c[0].slice(0, 10), c: c[4] }))
        .sort((a, b) => a.d.localeCompare(b.d));

      if (history.length === 0) {
        console.warn(`WARN ${t.nseSymbol}: no valid candles returned — keeping old data`);
        failures++;
        addAlert(
          root,
          "no-candles",
          `${t.nseSymbol}: Upstox returned 0 valid candles (possible instrument/holiday/feed gap).`,
          `no-candles::${t.nseSymbol}`
        );
        continue;
      }

      const last = history[history.length - 1];
      const prev = history.length > 1 ? history[history.length - 2] : null;
      const change1d = prev ? Math.round(((last.c - prev.c) / prev.c) * 10000) / 100 : null;

      const ageDays = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last.d}T00:00:00Z`)) / 86400000);
      if (ageDays > 7) {
        console.warn(`WARN ${t.nseSymbol}: latest candle ${last.d} is ${ageDays}d old`);
      }

      prices[t.isin] = {
        symbol: t.nseSymbol,
        name: t.name,
        type: t.type,
        price: last.c,
        prevClose: prev?.c ?? null,
        change1d,
        asOf: last.d,
        source: "Upstox v2 API (EOD)",
      };

      pendingHistories[t.isin] = history;
      console.log(`OK   ${t.nseSymbol}: ₹${last.c} on ${last.d} (${history.length} days)`);
    } catch (e) {
      console.error(`FAIL ${t.nseSymbol}: ${e.message}`);
      failures++;
      if (e.status === 401) {
        tokenDead = true;
        addAlert(
          root,
          "token-401",
          `${e.message} (detected during price refresh for ${t.nseSymbol})`,
          "token-401"
        );
      }
    }
  }

  const okCount = Object.keys(prices).length;
  if (priceable.length > 0 && okCount >= Math.ceil(priceable.length / 2)) {
    for (const [isin, history] of Object.entries(pendingHistories)) {
      writeFileSync(join(root, "data/history", `${isin}.json`), JSON.stringify(history, null, 2) + "\n");
    }
    const pricesPath = join(root, "data/prices.json");
    const old = existsSync(pricesPath) ? JSON.parse(readFileSync(pricesPath, "utf8")) : {};
    const merged = { ...old, ...prices };
    writeFileSync(pricesPath, JSON.stringify(merged, null, 2) + "\n");
    console.log(`\nprices.json & histories updated for ${okCount}/${priceable.length} priceable trusts.`);
  } else {
    console.error(`\nOnly ${okCount}/${priceable.length} priceable trusts updated — refusing to overwrite prices.json or histories.`);
    if (tokenDead) {
      console.error("Cause: UPSTOX_ANALYTICS_TOKEN is unauthorized. Regenerate it and update the GitHub secret.");
    }
    process.exit(1);
  }

  if (failures > 0) {
    console.warn(`${failures} trust(s) failed; old data preserved for those.`);
  }
}

main().catch((e) => {
  console.error(`FATAL: ${e.message}`);
  process.exit(1);
});
