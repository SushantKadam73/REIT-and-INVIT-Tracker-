#!/usr/bin/env node
/**
 * validate-data.mjs — schema, keying, and integrity validator for data/*.json.
 *
 * Flags:
 *   --strict          Hard publish gate (fails non-zero on needsReview in trusts.json,
 *                     invalid ISIN/dates, null/invalid quarter/fy, non-ISO dates,
 *                     component sum mismatch > ₹0.02, duplicate eventKey, or
 *                     unknown splits silently stored as 0 when marked incomplete).
 *   --data-dir <dir>  Optional path to data directory (defaults to <repo>/data).
 */

import { readFileSync, existsSync } from "fs";
import { join, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { isValidIsoDate, normalizeQuarterFy } from "./lib/dates.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ISIN_RE = /^INE[0-9A-Z]{8}[0-9]$/;
const CANONICAL_QUARTER_RE = /^Q[1-4]\s+FY(?:\d{4}|\d{2})$/;
const CANONICAL_FY_RE = /^FY(?:\d{4}|\d{2})$/;

function parseArgs(argv) {
  let strict = false;
  let dataDir = join(root, "data");
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--strict") strict = true;
    else if (argv[i] === "--data-dir" && argv[i + 1]) {
      dataDir = resolve(argv[++i]);
    }
  }
  return { strict, dataDir };
}

export function validateDataDir(dataDir, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  const load = (rel) => JSON.parse(readFileSync(join(dataDir, rel), "utf8"));

  const trustsDoc = load("trusts.json");
  const prices = load("prices.json");
  const distributions = load("distributions.json");
  const fundamentals = load("fundamentals.json");

  if (!trustsDoc || !Array.isArray(trustsDoc.universe)) {
    errors.push("trusts.json: missing 'universe' array");
    return { errors, warnings, trustCount: 0 };
  }

  const isins = new Set();
  const seenSymbols = new Set();

  // ---- 1. trusts.json validation ----
  for (const t of trustsDoc.universe) {
    const ctx = `trusts.${t?.nseSymbol || "?"}`;
    if (!t || typeof t !== "object") {
      errors.push("trusts.json: invalid trust entry (not an object)");
      continue;
    }

    if (t.needsReview === true) {
      const msg = `${ctx}: needsReview=true is not allowed in trusts.json (route candidates to data/candidates.json)`;
      if (strict) errors.push(msg);
      else warnings.push(msg);
    }

    const required =
      !strict && t.needsReview
        ? ["nseSymbol"]
        : ["isin", "nseSymbol", "bseCode", "name", "type", "sector", "listedDate", "lotSize"];

    for (const field of required) {
      if (t[field] == null || t[field] === "") {
        errors.push(`${ctx}: missing required field '${field}'`);
      }
    }

    if (t.nseSymbol) {
      if (seenSymbols.has(t.nseSymbol)) errors.push(`${ctx}: duplicate nseSymbol '${t.nseSymbol}'`);
      seenSymbols.add(t.nseSymbol);
    }

    if (t.isin != null) {
      if (typeof t.isin !== "string" || !ISIN_RE.test(t.isin)) {
        errors.push(`${ctx}: invalid ISIN '${t.isin}'`);
      } else if (isins.has(t.isin)) {
        errors.push(`${ctx}: duplicate ISIN ${t.isin}`);
      } else {
        isins.add(t.isin);
      }
    } else if (strict || !t.needsReview) {
      errors.push(`${ctx}: missing ISIN`);
    }

    for (const df of ["listedDate", "privateListedDate", "firstSeen"]) {
      if (t[df] != null && !isValidIsoDate(t[df])) {
        errors.push(`${ctx}: ${df} '${t[df]}' is not a valid ISO YYYY-MM-DD date`);
      }
    }

    if (t.type != null && !["REIT", "InvIT"].includes(t.type)) {
      errors.push(`${ctx}: type must be REIT or InvIT`);
    }
    if ((strict || !t.needsReview) && t.lotSize !== 1) {
      errors.push(`${ctx}: lotSize must be 1 (private/25k-lot InvITs belong in candidates.json)`);
    }
  }

  // ---- 2. candidates.json validation (if present) ----
  const candidatesPath = join(dataDir, "candidates.json");
  if (existsSync(candidatesPath)) {
    try {
      const rawCand = JSON.parse(readFileSync(candidatesPath, "utf8"));
      const candList = Array.isArray(rawCand) ? rawCand : rawCand?.candidates;
      if (!Array.isArray(candList)) {
        errors.push("candidates.json: expected array or { candidates: [...] }");
      } else {
        const candSymbols = new Set();
        for (const c of candList) {
          const ctx = `candidates.${c?.nseSymbol || "?"}`;
          if (!c?.nseSymbol) errors.push("candidates.json: entry missing nseSymbol");
          if (c?.nseSymbol) {
            if (candSymbols.has(c.nseSymbol)) warnings.push(`${ctx}: duplicate candidate symbol`);
            candSymbols.add(c.nseSymbol);
          }
          if (c?.isin != null && !ISIN_RE.test(c.isin)) {
            errors.push(`${ctx}: invalid ISIN '${c.isin}'`);
          }
          for (const df of ["firstSeen", "listedDate"]) {
            if (c?.[df] != null && !isValidIsoDate(c[df])) {
              errors.push(`${ctx}: non-ISO ${df} '${c[df]}'`);
            }
          }
          if (
            c?.status != null &&
            !["discovered_raw", "pipeline", "verified_excluded", "rejected"].includes(c.status)
          ) {
            errors.push(`${ctx}: invalid status '${c.status}'`);
          }
        }
      }
    } catch (e) {
      errors.push(`candidates.json: invalid JSON (${e.message})`);
    }
  }

  // ---- 3. Keying checks ----
  const universeSymbols = new Set(trustsDoc.universe.map((t) => t.nseSymbol).filter(Boolean));
  for (const [file, obj] of [
    ["distributions.json", distributions],
    ["fundamentals.json", fundamentals],
  ]) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      errors.push(`${file}: top-level must be an object keyed by NSE symbol`);
      continue;
    }
    for (const key of Object.keys(obj)) {
      if (isins.has(key) || ISIN_RE.test(key)) {
        errors.push(`${file}: key '${key}' looks like an ISIN — must be keyed by NSE symbol`);
      }
    }
  }

  for (const sym of universeSymbols) {
    if (!fundamentals[sym]) warnings.push(`fundamentals: no entry for ${sym}`);
    if (!distributions[sym]) warnings.push(`distributions: no entry for ${sym}`);
  }

  // ---- 4. Per-trust prices, fundamentals, distributions, history ----
  const tol = strict ? 0.02 : 0.05;
  const seenEventKeys = new Set();

  for (const t of trustsDoc.universe) {
    const sym = t.nseSymbol;
    const p = t.isin ? prices[t.isin] : null;
    if (!p) {
      if (!t.needsReview) warnings.push(`prices: no entry for ${sym} (${t.isin})`);
    } else {
      if (p.price != null && (typeof p.price !== "number" || p.price <= 0 || p.price > 100000)) {
        errors.push(`prices.${sym}: price ${p.price} looks wrong`);
      }
      if (p.change1d != null && Math.abs(p.change1d) > 20) {
        warnings.push(`prices.${sym}: 1-day change ${p.change1d}% is unusually large`);
      }
      if (p.asOf != null && !isValidIsoDate(p.asOf)) {
        errors.push(`prices.${sym}: bad asOf date '${p.asOf}'`);
      } else if (strict && p.price != null && !p.asOf) {
        errors.push(`prices.${sym}: missing asOf date`);
      }
    }

    const f = fundamentals[sym];
    if (f) {
      if (f.navPerUnit != null && p?.price != null) {
        const prem = ((p.price - f.navPerUnit) / f.navPerUnit) * 100;
        if (Math.abs(prem) > 80) {
          warnings.push(`fundamentals.${sym}: price is ${prem.toFixed(0)}% vs NAV`);
        }
      }
      if (f.ltv != null && (f.ltv < 0 || f.ltv > 100)) {
        errors.push(`fundamentals.${sym}: LTV ${f.ltv} out of range`);
      }
      if (f.occupancy != null && (f.occupancy < 0 || f.occupancy > 100)) {
        errors.push(`fundamentals.${sym}: occupancy ${f.occupancy} out of range`);
      }
      if (t.type === "InvIT" && f.occupancy != null) {
        warnings.push(`fundamentals.${sym}: InvIT should not have REIT occupancy (${f.occupancy})`);
      }
      if (t.type === "REIT" && f.concessionLifeYears != null) {
        warnings.push(`fundamentals.${sym}: REIT should not have InvIT concessionLifeYears (${f.concessionLifeYears})`);
      }
      for (const nf of ["ndcfReported", "distributionDeclared", "mmAddbackAmount", "exMmCoverage", "waleYears", "concessionLifeYears"]) {
        if (f[nf] != null && (typeof f[nf] !== "number" || !Number.isFinite(f[nf]) || f[nf] < 0)) {
          errors.push(`fundamentals.${sym}: invalid ${nf} '${f[nf]}'`);
        }
      }
      if (f.coverageAdjustedByMm != null && typeof f.coverageAdjustedByMm !== "boolean") {
        errors.push(`fundamentals.${sym}: coverageAdjustedByMm must be boolean`);
      }
      for (const df of ["navDate", "listedDate", "asOf", "marketCapAsOf"]) {
        if (f[df] != null && !isValidIsoDate(f[df])) {
          errors.push(`fundamentals.${sym}: non-ISO ${df} '${f[df]}'`);
        }
      }
    }

    const symDists = distributions[sym];
    if (symDists != null && !Array.isArray(symDists)) {
      errors.push(`distributions.${sym}: must be an array`);
      continue;
    }

    const distList = symDists || [];
    const distsWithTotal = distList.filter((d) => d && d.totalDPU != null);
    if (distsWithTotal.length >= 4 && p?.price) {
      const ttm = distsWithTotal.slice(0, 4).reduce((s, d) => s + d.totalDPU, 0);
      const y = (ttm / p.price) * 100;
      if (y < 0 || y > 40) {
        errors.push(`${sym}: TTM yield ${y.toFixed(1)}% outside 0-40% — data error likely`);
      }
    }

    const seenFallbackKeys = new Set();
    for (let i = 0; i < distList.length; i++) {
      const d = distList[i];
      const dCtx = `${sym}[${i}] (${d?.quarter ?? "null"})`;
      if (!d || typeof d !== "object") {
        errors.push(`${sym}[${i}]: distribution row is not an object`);
        continue;
      }

      // Quarter & FY validation (never allow null/invalid quarter or fy)
      if (!d.quarter || typeof d.quarter !== "string" || !CANONICAL_QUARTER_RE.test(d.quarter.trim())) {
        errors.push(`${dCtx}: null or invalid quarter '${d.quarter}'`);
      }
      if (!d.fy || typeof d.fy !== "string" || !CANONICAL_FY_RE.test(d.fy.trim())) {
        errors.push(`${dCtx}: null or invalid fy '${d.fy}'`);
      }
      if (d.quarter && d.fy) {
        const pq = normalizeQuarterFy(d.quarter);
        const pf = normalizeQuarterFy(`Q1 ${d.fy}`);
        if (pq && pf && pq.fyNum !== pf.fyNum) {
          errors.push(`${dCtx}: quarter '${d.quarter}' disagrees with fy '${d.fy}'`);
        }
      }

      // eventKey duplicate check
      if (d.eventKey != null) {
        if (typeof d.eventKey !== "string" || !d.eventKey.trim()) {
          errors.push(`${dCtx}: empty/invalid eventKey`);
        } else if (seenEventKeys.has(d.eventKey)) {
          errors.push(`${dCtx}: duplicate eventKey '${d.eventKey}'`);
        } else {
          seenEventKeys.add(d.eventKey);
        }
      } else if (strict && d.fy && d.quarter) {
        const fallbackKey = `${sym}::${d.fy}::${d.quarter}${d.recordDate && /tranche/i.test(d.note || "") ? `::${d.recordDate}` : ""}`;
        if (seenFallbackKeys.has(fallbackKey)) {
          errors.push(`${dCtx}: duplicate distribution period '${fallbackKey}' without distinct eventKey`);
        }
        seenFallbackKeys.add(fallbackKey);
      }

      // Date fields validation (strict ISO YYYY-MM-DD)
      for (const df of ["recordDate", "exDate", "paymentDate", "periodStart", "periodEnd", "asOf"]) {
        if (d[df] != null && !isValidIsoDate(d[df])) {
          errors.push(`${dCtx}: non-ISO ${df} '${d[df]}'`);
        }
      }
      if (d.fetchedAt != null) {
        if (typeof d.fetchedAt !== "string" || !isValidIsoDate(d.fetchedAt.slice(0, 10)) || Number.isNaN(Date.parse(d.fetchedAt))) {
          errors.push(`${dCtx}: invalid fetchedAt timestamp '${d.fetchedAt}'`);
        }
      }

      if (d.totalDPU != null && (typeof d.totalDPU !== "number" || !Number.isFinite(d.totalDPU) || d.totalDPU < 0)) {
        errors.push(`${dCtx}: invalid totalDPU '${d.totalDPU}'`);
      }

      // Component split & silent-0 validation
      const compFields = [d.interest, d.dividend, d.returnOfCapital, d.directRent, d.other];
      const coreFields = [d.interest, d.dividend, d.returnOfCapital, d.other];
      for (const val of compFields) {
        if (val != null && (typeof val !== "number" || !Number.isFinite(val) || val < 0)) {
          errors.push(`${dCtx}: negative or non-numeric component '${val}'`);
        }
      }

      const presentParts = compFields.filter((x) => x != null && Number.isFinite(x));
      const sum = presentParts.reduce((a, b) => a + b, 0);
      const markedIncomplete =
        d.status === "partial_split" ||
        d.status === "pending_review" ||
        (typeof d.note === "string" &&
          /split\s+unavailable|incomplete|not\s+recognised|unrecognised|not\s+published/i.test(d.note));

      // Catch unknown splits silently stored as 0 when marked incomplete
      if (markedIncomplete && (d.totalDPU ?? 0) > 0) {
        if (presentParts.length > 0 && presentParts.every((x) => x === 0)) {
          errors.push(`${dCtx}: unknown split silently stored as 0 when marked incomplete (must be null)`);
        } else if (
          d.totalDPU != null &&
          sum < d.totalDPU - tol &&
          coreFields.some((x) => x === 0)
        ) {
          errors.push(`${dCtx}: incomplete split row stores unverified component(s) as 0 instead of null`);
        }
      }

      // Catch impossible all-zero split on a positive distribution
      if (
        (d.totalDPU ?? 0) > 0 &&
        presentParts.length >= 3 &&
        presentParts.every((x) => x === 0)
      ) {
        errors.push(`${dCtx}: all components are 0 while totalDPU is ${d.totalDPU}`);
      }

      if (d.status === "complete") {
        if (d.totalDPU == null) {
          errors.push(`${dCtx}: status is complete but totalDPU is null`);
        } else if (presentParts.length === 0) {
          errors.push(`${dCtx}: status is complete but all components are null`);
        } else if (Math.abs(sum - d.totalDPU) > tol) {
          errors.push(
            `${dCtx}: complete split components sum to ${sum.toFixed(4)} vs totalDPU ${d.totalDPU} (±${tol} allowed)`
          );
        }
      } else if (presentParts.length > 0) {
        if (d.totalDPU == null) {
          errors.push(`${dCtx}: components present but totalDPU is null`);
        } else if (!markedIncomplete) {
          if (Math.abs(sum - d.totalDPU) > tol) {
            errors.push(
              `${dCtx}: components sum to ${sum.toFixed(4)} vs totalDPU ${d.totalDPU} (±${tol} allowed)`
            );
          }
        } else {
          // Marked incomplete: partial components must not exceed totalDPU, and if all 4 core fields are non-null, must match within tol
          if (coreFields.every((x) => x != null) && Math.abs(sum - d.totalDPU) > tol) {
            errors.push(
              `${dCtx}: all core components populated on incomplete row but sum ${sum.toFixed(4)} != ${d.totalDPU}`
            );
          } else if (sum > d.totalDPU + tol) {
            errors.push(`${dCtx}: partial components sum ${sum.toFixed(4)} exceeds totalDPU ${d.totalDPU}`);
          }
        }
      } else if (!d.note) {
        warnings.push(`${dCtx}: null split without an explanatory note`);
      }
    }

    // History file check
    const histPath = t.isin ? join(dataDir, "history", `${t.isin}.json`) : null;
    if (histPath && existsSync(histPath)) {
      try {
        const hist = JSON.parse(readFileSync(histPath, "utf8"));
        if (!Array.isArray(hist)) throw new Error("not an array");
        for (const pt of hist) {
          if (!pt || !isValidIsoDate(pt.d) || typeof pt.c !== "number" || !Number.isFinite(pt.c)) {
            throw new Error(`bad point ${JSON.stringify(pt)}`);
          }
        }
      } catch (e) {
        warnings.push(`history: ${t.isin}.json invalid (${e.message})`);
      }
    } else if (!t.needsReview && t.isin) {
      warnings.push(`history: ${t.isin}.json missing`);
    }
  }

  return { errors, warnings, trustCount: trustsDoc.universe.length };
}

const isCli =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isCli) {
  const { strict, dataDir } = parseArgs(process.argv.slice(2));
  const { errors, warnings, trustCount } = validateDataDir(dataDir, { strict });

  console.log(`Validated ${trustCount} trusts (${strict ? "STRICT" : "standard"} mode).`);
  for (const w of warnings) console.warn(`  WARN  ${w}`);
  if (errors.length > 0) {
    console.error(`\n${errors.length} ERROR(S):`);
    for (const e of errors) console.error(`  ERROR ${e}`);
    process.exit(1);
  }
  console.log(`OK — 0 errors, ${warnings.length} warnings.`);
}
