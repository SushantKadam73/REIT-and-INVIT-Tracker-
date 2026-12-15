import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

/**
 * Compile src/lib/*.ts into temporary CommonJS modules using the repo's TypeScript
 * compiler so `node tests/engine.test.mjs` runs reliably across Node 20 and Node 24.
 */
function loadLibModules() {
  const tempDir = mkdtempSync(join(tmpdir(), "reit-engine-test-"));
  const libDir = join(repoRoot, "src", "lib");
  const dataDirLiteral = JSON.stringify(join(repoRoot, "data") + "/");
  const files = ["types.ts", "format.ts", "tax.ts", "metrics.ts", "data.ts"];

  for (const file of files) {
    let source = readFileSync(join(libDir, file), "utf8");
    if (file === "data.ts") {
      // Redirect static JSON imports and dynamic history imports to absolute repo data path
      source = source
        .replaceAll('"../../data/', `${dataDirLiteral.slice(0, -1)}`)
        .replace(
          /import\(([^)]+\.json["'`]?)\)/g,
          "Promise.resolve({ default: require($1) })"
        );
    }

    const transpiled = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        resolveJsonModule: true,
      },
    });

    const outName = file.replace(/\.ts$/, ".cjs");
    const rewrittenJs = transpiled.outputText.replace(
      /require\((["'])\.\/([^"']+)\1\)/g,
      (_m, q, mod) => `require(${q}./${mod}.cjs${q})`
    );
    writeFileSync(join(tempDir, outName), rewrittenJs, "utf8");
  }

  const require = createRequire(import.meta.url);
  const format = require(join(tempDir, "format.cjs"));
  const tax = require(join(tempDir, "tax.cjs"));
  const metrics = require(join(tempDir, "metrics.cjs"));
  const data = require(join(tempDir, "data.cjs"));

  return {
    format,
    tax,
    metrics,
    data,
    cleanup: () => rmSync(tempDir, { recursive: true, force: true }),
  };
}

const libs = loadLibModules();
test.after(() => {
  libs.cleanup();
});

const { format, tax, metrics, data } = libs;

function approxEqual(actual, expected, tol = 0.001) {
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= tol,
    `Expected ${actual} to be within ±${tol} of ${expected}`
  );
}

// ============================================================================
// 1. TY 2026-27 TAX REGRESSION FIXTURES (02_end_to_end...md §3.3)
// ============================================================================

test("Tax Fixture 1: Anantam FY27 Q1+Q2 mix (post-Nov-30 0% div TDS & pre-Nov-30 interim TDS)", () => {
  // Post-Nov-30-2026 CBDT Notification 157/2026: 0% TDS on resident SPV dividends
  const postNov30 = tax.computeTax({
    interest: 1759.01,
    dividend: 1695.80,
    returnOfCapital: 1789.40,
    other: 5.79,
    slabRate: 30,
    costBasis: 100_000,
  });

  assert.equal(postNov30.grossIncome, 5250.0);
  assert.equal(postNov30.taxablePassThroughIncome, 1759.01);
  assert.equal(postNov30.dividendTax, 0);
  assert.equal(postNov30.otherTax, 0);
  assert.equal(postNov30.rocTax, 0);
  assert.equal(postNov30.totalTax, 548.81); // 1759.01 * 0.30 * 1.04
  assert.equal(postNov30.tdsInterest, 175.9);
  assert.equal(postNov30.tdsDividend, 0);
  assert.equal(postNov30.totalTdsWithheld, 175.9);
  assert.equal(postNov30.netTaxPayable, 372.91);
  assert.equal(postNov30.remainingCostBasis, 98210.6);

  // Pre-Nov-30 Q1 interim dividend TDS (10% of Q1 ₹1,346.40 = ₹134.64)
  const preNov30 = tax.computeTax({
    interest: 1759.01,
    dividend: 1695.80,
    returnOfCapital: 1789.40,
    other: 5.79,
    slabRate: 30,
    costBasis: 100_000,
    interimPreNov30DividendAmount: 1346.40,
  });

  assert.equal(preNov30.totalTax, 548.81);
  assert.equal(preNov30.tdsInterest, 175.9);
  assert.equal(preNov30.tdsDividend, 134.64);
  assert.equal(preNov30.totalTdsWithheld, 310.54);
  assert.equal(preNov30.netTaxPayable, 238.27);
});

test("Tax Fixture 2: LTCG shared exemption single subtraction + s.72(4) ROC basis cut", () => {
  const cg = tax.computeCapitalGains(100, 140, 1000, 18, 90_000, {
    cumulativeUntaxedRoc: 18_000,
  });

  assert.equal(cg.adjustedCostBasis, 82_000);
  assert.equal(cg.ltcg, 58_000);
  assert.equal(cg.stcg, 0);
  assert.equal(cg.remainingExemption, 35_000);
  assert.equal(cg.taxableGain, 23_000);
  assert.equal(cg.baseTax, 2_875);
  assert.equal(cg.cess, 115);
  assert.equal(cg.tax, 2_990);
  assert.equal(cg.rebate156Applied, 0);

  // Prior LTCG exceeding ₹1.25L must clamp remaining exemption at 0 (never negative)
  const exhausted = tax.computeCapitalGains(100, 140, 1000, 18, 200_000, {
    cumulativeUntaxedRoc: 18_000,
  });
  assert.equal(exhausted.remainingExemption, 0);
  assert.equal(exhausted.taxableGain, 58_000);
  assert.equal(exhausted.tax, 7_540); // 58,000 * 0.125 * 1.04
});

test("Tax Fixture 3: Specified Sum s.92(2)(k) trigger when cumulative ROC exceeds issue price", () => {
  const res = tax.computeTax({
    interest: 0,
    dividend: 0,
    returnOfCapital: 12,
    other: 0,
    slabRate: 30,
    issuePrice: 100,
    priorUntaxedRoc: 95,
    priorSpecifiedSumTaxed: 0,
  });

  assert.equal(res.specifiedSumTaxable, 7.0);
  assert.equal(res.rocTax, 2.18); // 7.00 * 0.30 * 1.04 = 2.184 -> 2.18
  assert.equal(res.totalTax, 2.18);
  assert.equal(res.untaxedRoc, 5.0);
  assert.equal(res.remainingCostBasis, 0.0);
  assert.equal(res.nextCumulativeSpecifiedSumTaxed, 7.0);

  // Subsequent year ROC does not re-tax C_prev = 7
  const nextYear = tax.computeTax({
    interest: 0,
    dividend: 0,
    returnOfCapital: 10,
    other: 0,
    slabRate: 30,
    issuePrice: 100,
    priorUntaxedRoc: 100,
    priorSpecifiedSumTaxed: 7,
  });
  assert.equal(nextYear.specifiedSumTaxable, 10.0);
  assert.equal(nextYear.nextCumulativeSpecifiedSumTaxed, 17.0);
});

test("Tax rules: 25% TY 2026-27 bracket, directRent Sch V Sl.4, s.156 exclusions, NRI TDS caveat", () => {
  assert.ok(tax.SLAB_RATES.includes(25));

  // Direct REIT rental income: taxable at 25% slab + 4% HEC, 10% resident TDS
  const rentRes = tax.computeTax({
    interest: 0,
    dividend: 0,
    directRent: 10_000,
    returnOfCapital: 0,
    other: 0,
    slabRate: 25,
  });
  assert.equal(rentRes.directRentTax, 2_600);
  assert.equal(rentRes.tdsDirectRent, 1_000);
  assert.equal(rentRes.netTaxPayable, 1_600);

  // Progressive New Regime slab check: ₹22L lies in 25% slab, ₹12L gets full ₹60k s.156 rebate
  const slab12L = tax.computeNewRegimeSlabTax(1_200_000);
  assert.equal(slab12L.baseTax, 60_000);
  assert.equal(slab12L.rebate156, 60_000);
  assert.equal(slab12L.taxAfterRebate, 0);

  const slab22L = tax.computeNewRegimeSlabTax(2_200_000);
  assert.equal(slab22L.marginalSlabRate, 25);
  assert.equal(slab22L.baseTax, 250_000); // 4L*0 + 4L*5% + 4L*10% + 4L*15% + 4L*20% + 2L*25%

  // s.156 rebate MUST NOT apply to STCG (s.196, <=12m) or LTCG (s.198, >12m) even when income <= ₹12L
  const stcgLowInc = tax.computeCapitalGains(100, 120, 1000, 12, 0, {
    otherNormalIncome: 600_000,
  });
  assert.equal(stcgLowInc.stcg, 20_000);
  assert.equal(stcgLowInc.rebate156Applied, 0);
  assert.equal(stcgLowInc.tax, 4_160); // 20,000 * 20% * 1.04

  // NRI dividend TDS u/s 393(2) Table Sr. 6(b) caveat
  const nri = tax.computeTax({
    interest: 1_000,
    dividend: 1_000,
    returnOfCapital: 0,
    other: 0,
    slabRate: 30,
    investorType: "nri",
    nriDividendTdsApplies: true,
  });
  assert.equal(nri.tdsInterest, 52); // 5% * 1.04
  assert.equal(nri.tdsDividend, 104); // 10% * 1.04
});

// ============================================================================
// 2. NULL-QUARTER SAFETY, CHRONOLOGICAL SORT & PARTIAL/CONTIGUOUS TTM
// ============================================================================

const makeTrust = (type = "REIT", sector = "Office") => ({
  isin: type === "REIT" ? "INE000000001" : "INE000000002",
  nseSymbol: type === "REIT" ? "TESTREIT" : "TESTINVIT",
  bseCode: "540000",
  name: "Test Trust",
  type,
  sector,
  sponsor: "Test Sponsor",
  listedDate: "2020-01-01",
  lotSize: 1,
});

const qRow = (quarter, totalDPU, split = {}) => ({
  quarter,
  fy: quarter.split(" ")[1] || "FY2027",
  totalDPU,
  interest: split.interest ?? null,
  dividend: split.dividend ?? null,
  returnOfCapital: split.returnOfCapital ?? null,
  other: split.other ?? null,
  recordDate: null,
  exDate: null,
  paymentDate: null,
  sourceUrl: "https://example.com/filing.pdf",
});

test("Null-quarter safety and deterministic chronological sorting", () => {
  const brokenAndScrambled = [
    qRow("Q4 FY2026", 6.5, { interest: 0.5, dividend: 2.0, returnOfCapital: 4.0, other: 0 }),
    { quarter: null, fy: null, totalDPU: 3, interest: null, dividend: null, returnOfCapital: null, other: null, recordDate: null, exDate: null, paymentDate: null, sourceUrl: "bad.pdf" },
    { quarter: "Intimation BM", fy: "", totalDPU: 3, interest: null, dividend: null, returnOfCapital: null, other: null, recordDate: null, exDate: null, paymentDate: null, sourceUrl: "bad2.pdf" },
    qRow("Q2 FY2027", 6.0, { interest: 0.6, dividend: 2.4, returnOfCapital: 3.0, other: 0 }),
    qRow("Q1 FY2027", 6.0, { interest: 0.5, dividend: 2.5, returnOfCapital: 3.0, other: 0 }),
    qRow("Q3 FY2026", 6.5, { interest: 0.5, dividend: 2.0, returnOfCapital: 4.0, other: 0 }),
  ];

  const sortedAsc = metrics.sortDistributionsChronological(brokenAndScrambled, "asc");
  assert.deepEqual(
    sortedAsc.map((d) => d.quarter),
    ["Q3 FY2026", "Q4 FY2026", "Q1 FY2027", "Q2 FY2027"]
  );

  const m = metrics.computeDerivedMetrics(
    {
      trust: makeTrust(),
      price: { symbol: "TESTREIT", name: "Test", type: "REIT", price: 250, prevClose: 250, change1d: 0, asOf: "2026-12-12", source: "Test" },
      fundamentals: null,
      distributions: brokenAndScrambled,
      history: [],
    },
    { referenceDate: "2026-12-13" }
  );

  assert.equal(m.ttmStatus, "complete");
  assert.equal(m.periodsAvailable, 4);
  assert.equal(m.ttmDpu, 25);
  assert.equal(m.ttmYield, 10);
  assert.equal(m.ttmRoc, 14);
  assert.equal(m.recurringDpu, 11);
  approxEqual(m.recurringYield, 4.4);
  assert.equal(m.rocSharePct, 56);
  assert.equal(m.splitCompleteness, "complete");
});

test("Partial / non-contiguous TTM & missing ROC stays strictly null (never coerced to 0)", () => {
  // Partial (2 quarters) newly listed trust
  const partial2 = metrics.computeDerivedMetrics(
    {
      trust: makeTrust(),
      price: { symbol: "TESTREIT", name: "Test", type: "REIT", price: 100, prevClose: 100, change1d: 0, asOf: "2026-12-12", source: "Test" },
      fundamentals: null,
      distributions: [
        qRow("Q1 FY2027", 1.5, { interest: 0.2, dividend: 1.3, returnOfCapital: 0, other: 0 }),
        qRow("Q2 FY2027", 1.55, { interest: 0.25, dividend: 1.3, returnOfCapital: 0, other: 0 }),
      ],
      history: [],
    },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(partial2.ttmStatus, "annualised");
  assert.equal(partial2.periodsAvailable, 2);
  assert.equal(partial2.ttmDpu, null);
  assert.equal(partial2.ttmYield, null);
  assert.equal(partial2.observedDpuSum, 3.05);
  assert.equal(partial2.annualisedDpu, 6.1);
  approxEqual(partial2.annualisedYield, 6.1);
  assert.equal(partial2.splitCompleteness, "complete");
  assert.equal(partial2.annualisedRecurringDpu, 6.1);

  // Gap in quarter sequence: Q1 FY26, Q2 FY26, [missing Q3 FY26], Q4 FY26, Q1 FY27 -> contiguous = 2!
  const gapped = metrics.computeDerivedMetrics(
    {
      trust: makeTrust(),
      price: { symbol: "TESTREIT", name: "Test", type: "REIT", price: 100, prevClose: 100, change1d: 0, asOf: "2026-12-12", source: "Test" },
      fundamentals: null,
      distributions: [
        qRow("Q1 FY2026", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q2 FY2026", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q4 FY2026", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q1 FY2027", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
      ],
      history: [],
    },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(gapped.periodsAvailable, 2);
  assert.equal(gapped.ttmStatus, "annualised");
  assert.equal(gapped.ttmDpu, null);

  // Incomplete split: 1 of 4 quarters has null ROC -> recurringYield & ttmRoc MUST be null!
  const partialSplit = metrics.computeDerivedMetrics(
    {
      trust: makeTrust(),
      price: { symbol: "TESTREIT", name: "Test", type: "REIT", price: 100, prevClose: 100, change1d: 0, asOf: "2026-12-12", source: "Test" },
      fundamentals: null,
      distributions: [
        qRow("Q3 FY2026", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q4 FY2026", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q1 FY2027", 5.0, { interest: 1, dividend: 2, returnOfCapital: 2, other: 0 }),
        qRow("Q2 FY2027", 5.0), // unknown split
      ],
      history: [],
    },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(partialSplit.ttmStatus, "complete");
  assert.equal(partialSplit.ttmDpu, 20);
  assert.equal(partialSplit.splitCompleteness, "partial");
  assert.equal(partialSplit.splitCoverage, 0.75);
  assert.equal(partialSplit.ttmRoc, null);
  assert.equal(partialSplit.recurringDpu, null);
  assert.equal(partialSplit.recurringYield, null);
  assert.equal(partialSplit.rocSharePct, null);
  assert.equal(partialSplit.rocKnownSharePct, 40); // 6 / 15 known = 40%
});

// ============================================================================
// 3. NAV AGE STALENESS SUPPRESSION & AUG 2026 ROAD INVIT MM ADD-BACK
// ============================================================================

test("NAV freshness thresholds (6m/9m) and >9m navPremiumPct suppression", () => {
  const base = {
    trust: makeTrust(),
    price: { symbol: "TESTREIT", name: "Test", type: "REIT", price: 110, prevClose: 110, change1d: 0, asOf: "2026-12-12", source: "Test" },
    distributions: [],
    history: [],
  };

  const fresh = metrics.computeDerivedMetrics(
    { ...base, fundamentals: { navPerUnit: 100, navDate: "2026-09-30", navCr: null, ltv: 30, occupancy: 92, concessionLifeYears: null, gavCr: null, marketCapCr: null, sector: "Office", sponsor: "S", listedDate: "2020-01-01", sourceUrl: null } },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(fresh.navStatus, "fresh");
  assert.equal(fresh.navPremiumSuppressed, false);
  approxEqual(fresh.navPremiumPct, 10);

  const aging = metrics.computeDerivedMetrics(
    { ...base, fundamentals: { navPerUnit: 100, navDate: "2026-03-31", navCr: null, ltv: 30, occupancy: 92, concessionLifeYears: null, gavCr: null, marketCapCr: null, sector: "Office", sponsor: "S", listedDate: "2020-01-01", sourceUrl: null } },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(aging.navStatus, "aging");
  assert.equal(aging.navPremiumSuppressed, false);
  approxEqual(aging.navPremiumPct, 10);

  const stale = metrics.computeDerivedMetrics(
    { ...base, fundamentals: { navPerUnit: 100, navDate: "2025-12-31", navCr: null, ltv: 30, occupancy: 92, concessionLifeYears: null, gavCr: null, marketCapCr: null, sector: "Office", sponsor: "S", listedDate: "2020-01-01", sourceUrl: null } },
    { referenceDate: "2026-12-13" }
  );
  assert.equal(stale.navStatus, "stale");
  assert.equal(stale.navPremiumSuppressed, true);
  assert.equal(stale.navPremiumPct, null);
});

test("Aug 2026 Road InvIT MM add-back & ex-MM NDCF coverage", () => {
  const roadTrust = makeTrust("InvIT", "Toll Roads");
  const m = metrics.computeDerivedMetrics(
    {
      trust: roadTrust,
      price: { symbol: "TESTINVIT", name: "Test", type: "InvIT", price: 100, prevClose: 100, change1d: 0, asOf: "2026-12-12", source: "Test" },
      fundamentals: {
        navPerUnit: 110,
        navDate: "2026-09-30",
        navCr: null,
        ltv: 35,
        occupancy: null,
        concessionLifeYears: 14,
        ndcfReported: 120,
        distributionDeclared: 100,
        mmAddbackAmount: 25,
        gavCr: 5000,
        marketCapCr: 3000,
        sector: "Toll Roads",
        sponsor: "S",
        listedDate: "2020-01-01",
        sourceUrl: null,
      },
      distributions: [],
      history: [],
    },
    { referenceDate: "2026-12-13" }
  );

  assert.equal(m.ndcfCoverage, 1.2);
  assert.equal(m.mmAddbackAmount, 25);
  approxEqual(m.exMmCoverage, 0.95);
  assert.equal(m.coverageAdjustedByMm, true);
});

// ============================================================================
// 4. SCORECARDS ASSET-SPECIFICITY & MISSING INPUT GATING
// ============================================================================

test("Scorecards align with SCORECARD_WEIGHTS and never invent occupancy=80 for InvITs", () => {
  const roadTrust = makeTrust("InvIT", "Toll Roads");
  const roadDataMissingCov = {
    trust: roadTrust,
    price: { symbol: "TESTINVIT", name: "Test", type: "InvIT", price: 100, prevClose: 100, change1d: 0, asOf: "2026-12-12", source: "Test" },
    fundamentals: {
      navPerUnit: 100,
      navDate: "2026-09-30",
      navCr: null,
      ltv: 30,
      occupancy: null,
      concessionLifeYears: 15,
      ndcfReported: 120,
      distributionDeclared: 100,
      mmAddbackAmount: null, // Road InvIT missing MM disclosure -> exMmCoverage unknown!
      gavCr: null,
      marketCapCr: null,
      sector: "Toll Roads",
      sponsor: "S",
      listedDate: "2020-01-01",
      sourceUrl: null,
    },
    distributions: [],
    history: [],
  };

  const sMissing = metrics.computeScorecards(roadDataMissingCov, { referenceDate: "2026-12-13" });
  assert.equal(sMissing.safety, null);
  assert.equal(sMissing.status.safety, "insufficient");
  assert.equal(sMissing.income, null);
  assert.equal(sMissing.growth, null);
  assert.equal(sMissing.status.value, "ready");
  // Value: navDiscountScore = 50 (0% prem), ltvScore = 100 - 30*1.5 = 55 -> 0.6*50 + 0.4*55 = 52
  assert.equal(sMissing.value, 52);

  // Now supply mmAddbackAmount = 0 and 8 contiguous quarters -> full asset-specific InvIT scorecards
  const quarters8 = [
    qRow("Q3 FY2025", 2.5, { interest: 2.0, dividend: 0.5, returnOfCapital: 0, other: 0 }),
    qRow("Q4 FY2025", 2.5, { interest: 2.0, dividend: 0.5, returnOfCapital: 0, other: 0 }),
    qRow("Q1 FY2026", 2.5, { interest: 2.0, dividend: 0.5, returnOfCapital: 0, other: 0 }),
    qRow("Q2 FY2026", 2.5, { interest: 2.0, dividend: 0.5, returnOfCapital: 0, other: 0 }),
    qRow("Q3 FY2026", 2.75, { interest: 2.2, dividend: 0.55, returnOfCapital: 0, other: 0 }),
    qRow("Q4 FY2026", 2.75, { interest: 2.2, dividend: 0.55, returnOfCapital: 0, other: 0 }),
    qRow("Q1 FY2027", 2.75, { interest: 2.2, dividend: 0.55, returnOfCapital: 0, other: 0 }),
    qRow("Q2 FY2027", 2.75, { interest: 2.2, dividend: 0.55, returnOfCapital: 0, other: 0 }),
  ];
  const fullRoad = {
    ...roadDataMissingCov,
    fundamentals: { ...roadDataMissingCov.fundamentals, mmAddbackAmount: 0 },
    distributions: quarters8,
  };
  const sFull = metrics.computeScorecards(fullRoad, { referenceDate: "2026-12-13" });
  assert.equal(sFull.status.income, "ready");
  assert.equal(sFull.status.value, "ready");
  assert.equal(sFull.status.safety, "ready");
  assert.equal(sFull.status.growth, "ready");
  assert.ok(sFull.safety !== null && sFull.safety > 0);
});

// ============================================================================
// 5. CANDIDATE GATING & EXCLUSION (data.ts)
// ============================================================================

test("Candidate gating strictly excludes needsReview / unapproved / large-lot trusts", () => {
  const mixed = [
    makeTrust("REIT"),
    { ...makeTrust("InvIT"), nseSymbol: "VERTIS", isin: null, needsReview: true },
    { ...makeTrust("InvIT"), nseSymbol: "PRIVLOT", isin: "INE999999999", lotSize: 25000 },
    { ...makeTrust("InvIT"), nseSymbol: "EXCLUDED", isin: "INE888888888", status: "excluded" },
  ];

  const approved = data.filterApprovedTrusts(mixed);
  assert.equal(approved.length, 1);
  assert.equal(approved[0].nseSymbol, "TESTREIT");

  assert.equal(data.resolveApprovedTrust(mixed, "VERTIS"), undefined);
  assert.equal(data.resolveApprovedTrust(mixed, "PRIVLOT"), undefined);
  assert.equal(data.resolveApprovedTrust(mixed, "EXCLUDED"), undefined);
  assert.deepEqual(data.buildStaticTrustParams(mixed), [{ symbol: "TESTREIT" }]);

  // Live data checks against repo data/trusts.json
  for (const stubSym of ["VERTIS", "INTERISE", "NDRINVIT", "NHIT", "ROADSTAR", "TVSINVIT"]) {
    assert.equal(data.getTrust(stubSym), undefined, `${stubSym} must never resolve via getTrust`);
    assert.equal(data.getTrustData(stubSym), undefined, `${stubSym} must never resolve via getTrustData`);
  }

  const all = data.getAllTrustData();
  assert.equal(all.length, 15);
  assert.ok(all.every((d) => d.trust.lotSize === 1 && !d.trust.needsReview));
  assert.equal(data.getStaticTrustParams().length, 15);
  assert.equal(data.getTrust("embassy")?.isin, "INE041025011");
  assert.equal(data.getTrust("ine041025011")?.nseSymbol, "EMBASSY");

  // Every live approved trust must compute derived metrics & scorecards without throwing
  for (const d of all) {
    const m = metrics.computeDerivedMetrics(d, { referenceDate: "2026-12-13" });
    const s = metrics.computeScorecards(d, { referenceDate: "2026-12-13" });
    assert.ok(["complete", "annualised", "unavailable"].includes(m.ttmStatus));
    assert.ok(["ready", "insufficient"].includes(s.status.safety));
  }
});

test("NAV exact 6m/9m boundary checks, REIT safety scorecard, and format helpers", () => {
  assert.equal(metrics.computeNavStatus("2026-06-13", "2026-12-13").navStatus, "fresh");
  assert.equal(metrics.computeNavStatus("2026-06-12", "2026-12-13").navStatus, "aging");
  assert.equal(metrics.computeNavStatus("2026-03-13", "2026-12-13").navStatus, "aging");
  assert.equal(metrics.computeNavStatus("2026-03-12", "2026-12-13").navStatus, "stale");
  assert.equal(metrics.computeNavStatus(null, "2026-12-13").navStatus, null);

  // REIT safety uses occupancy + WALE + LTV (never concessionLifeYears)
  const reitMissingWale = {
    trust: makeTrust("REIT", "Office"),
    price: null,
    fundamentals: {
      navPerUnit: 500,
      navDate: "2026-09-30",
      navCr: null,
      ltv: 30,
      occupancy: 90,
      concessionLifeYears: null,
      gavCr: null,
      marketCapCr: null,
      sector: "Office",
      sponsor: "S",
      listedDate: "2020-01-01",
      sourceUrl: null,
    },
    distributions: [],
    history: [],
  };
  const s1 = metrics.computeScorecards(reitMissingWale, { referenceDate: "2026-12-13" });
  assert.equal(s1.safety, null);
  assert.equal(s1.status.safety, "insufficient");

  const reitReady = {
    ...reitMissingWale,
    fundamentals: { ...reitMissingWale.fundamentals, waleYears: 8.0 },
  };
  const s2 = metrics.computeScorecards(reitReady, { referenceDate: "2026-12-13" });
  assert.equal(s2.status.safety, "ready");
  // 0.45*(100 - 30*1.5) + 0.35*90 + 0.20*80 = 24.75 + 31.5 + 16 = 72.25 -> 72.3
  assert.equal(s2.safety, 72.3);

  // Formatting checks
  assert.equal(format.formatINR(1234.5), "₹1,234.50");
  assert.equal(format.formatINR(-500), "−₹500.00");
  assert.equal(format.formatCr(73990), "₹73,990 cr");
  assert.equal(format.formatCoverage(0.95), "0.95x");
  assert.equal(format.formatDate("16-Sep-202"), "16-Sep-202");
  assert.equal(format.parseIsoDate("2026-02-30"), null);
  assert.equal(format.parseINRInput("1.5 lakh"), 150000);
});
