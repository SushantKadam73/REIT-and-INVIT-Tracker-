import type {
  Distribution,
  DerivedMetrics,
  Fundamentals,
  NavStatus,
  ScorecardResult,
  ScorecardStatus,
  SplitCompleteness,
  Trust,
  TrustData,
  TtmStatus,
} from "./types";

export interface ParsedQuarterPeriod {
  fy: number;
  quarter: 1 | 2 | 3 | 4;
  label: string; // canonical e.g. "Q2 FY2027"
  periodIndex: number; // fy * 4 + (quarter - 1)
  periodEnd: string; // ISO YYYY-MM-DD
}

export interface DerivedMetricsOptions {
  referenceDate?: string | Date;
  customPrice?: number | null;
}

const QUARTER_END_MD: Record<1 | 2 | 3 | 4, { yearOffset: number; md: string }> = {
  1: { yearOffset: -1, md: "06-30" },
  2: { yearOffset: -1, md: "09-30" },
  3: { yearOffset: -1, md: "12-31" },
  4: { yearOffset: 0, md: "03-31" },
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp0100(n: number): number {
  return Math.max(0, Math.min(100, n));
}

function normalizeFy(rawFy: string, rangeEnd?: string): number | null {
  if (rangeEnd && /^\d{2}$/.test(rangeEnd)) {
    return 2000 + parseInt(rangeEnd, 10);
  }
  const n = parseInt(rawFy, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (rawFy.length === 2) return 2000 + n;
  if (n >= 2000 && n <= 2100) return n;
  return null;
}

function parseIsoUtcMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? null : parsed.getTime();
  }
  const [y, m, d] = trimmed.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return utc;
}

function resolveRefIso(referenceDate?: string | Date): string {
  const d =
    referenceDate instanceof Date
      ? referenceDate
      : typeof referenceDate === "string"
      ? new Date(ISO_DATE_RE.test(referenceDate.trim()) ? `${referenceDate.trim()}T00:00:00Z` : referenceDate)
      : new Date();
  if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  // Format in IST when default wall-clock Date, or UTC ISO date when explicit Date
  if (referenceDate === undefined) {
    const ist = new Date(d.getTime() + 330 * 60000);
    return ist.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const targetZeroMonth = m - 1 + months;
  const targetYear = y + Math.floor(targetZeroMonth / 12);
  const targetMonth = ((targetZeroMonth % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

/**
 * Safely parse a distribution row's fiscal quarter and FY.
 * Returns null for null, missing, or malformed quarters (e.g. board-meeting intimations).
 */
export function parseQuarterPeriod(
  d: Pick<Partial<Distribution>, "quarter" | "fy" | "periodEnd"> | null | undefined
): ParsedQuarterPeriod | null {
  if (!d || typeof d !== "object") return null;
  const qRaw = typeof d.quarter === "string" ? d.quarter.trim() : "";
  const fyRaw = typeof d.fy === "string" ? d.fy.trim() : "";
  if (!qRaw) return null;

  let quarter: 1 | 2 | 3 | 4 | null = null;
  let fy: number | null = null;

  // Pattern 1: "Q4 FY2026", "Q2 FY27", "Q3 FY2025-26", "Q1-FY26"
  let m = qRaw.match(/^Q([1-4])\s*[-/]?\s*FY\s*(\d{2,4})(?:\s*[-/]\s*(\d{2}))?$/i);
  if (m) {
    quarter = Number(m[1]) as 1 | 2 | 3 | 4;
    fy = normalizeFy(m[2], m[3]);
  }

  // Pattern 2: "FY2026 Q4", "FY25-26 Q3"
  if (!quarter || !fy) {
    m = qRaw.match(/^FY\s*(\d{2,4})(?:\s*[-/]\s*(\d{2}))?\s*[-/]?\s*Q([1-4])$/i);
    if (m) {
      quarter = Number(m[3]) as 1 | 2 | 3 | 4;
      fy = normalizeFy(m[1], m[2]);
    }
  }

  // Pattern 3: separate quarter ("Q2") + fy ("FY2027" / "FY27")
  if ((!quarter || !fy) && fyRaw) {
    const qOnly = qRaw.match(/^Q([1-4])$/i);
    const fyOnly = fyRaw.match(/^FY\s*(\d{2,4})(?:\s*[-/]\s*(\d{2}))?$/i);
    if (qOnly && fyOnly) {
      quarter = Number(qOnly[1]) as 1 | 2 | 3 | 4;
      fy = normalizeFy(fyOnly[1], fyOnly[2]);
    }
  }

  if (!quarter || !fy) return null;

  const meta = QUARTER_END_MD[quarter];
  const defaultPeriodEnd = `${fy + meta.yearOffset}-${meta.md}`;
  const periodEnd =
    typeof d.periodEnd === "string" && parseIsoUtcMs(d.periodEnd) != null
      ? d.periodEnd.trim()
      : defaultPeriodEnd;

  return {
    fy,
    quarter,
    label: `Q${quarter} FY${fy}`,
    periodIndex: fy * 4 + (quarter - 1),
    periodEnd,
  };
}

/**
 * Check whether a quarter has a verified complete component split.
 * Never treats null returnOfCapital or partial sub-components as complete.
 */
export function isQuarterSplitComplete(d: Distribution | null | undefined): boolean {
  if (!d || typeof d.totalDPU !== "number" || !Number.isFinite(d.totalDPU)) return false;
  if (d.status === "partial_split" || d.status === "pending_review") return false;
  if (d.returnOfCapital == null) return false;
  const parts = [d.interest, d.dividend, d.directRent, d.returnOfCapital, d.other];
  if (parts.every((x) => x == null)) return false;
  const sum =
    (d.interest ?? 0) +
    (d.dividend ?? 0) +
    (d.directRent ?? 0) +
    (d.returnOfCapital ?? 0) +
    (d.other ?? 0);
  return Math.abs(sum - d.totalDPU) <= 0.05;
}

export function compareDistributionPeriods(a: Distribution, b: Distribution): number {
  const pa = parseQuarterPeriod(a);
  const pb = parseQuarterPeriod(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  return pa.periodIndex - pb.periodIndex;
}

/**
 * Deterministically sort valid distributions chronologically by (fy, quarter)
 * and deduplicate duplicate period rows (preferring higher revision / complete split).
 */
export function sortDistributionsChronological(
  distributions: readonly Distribution[],
  order: "asc" | "desc" = "asc"
): Distribution[] {
  const byPeriod = new Map<number, { row: Distribution; period: ParsedQuarterPeriod }>();

  for (const row of distributions || []) {
    if (!row || typeof row.totalDPU !== "number" || !Number.isFinite(row.totalDPU)) continue;
    const period = parseQuarterPeriod(row);
    if (!period) continue;

    const prev = byPeriod.get(period.periodIndex);
    if (!prev) {
      byPeriod.set(period.periodIndex, { row, period });
      continue;
    }

    const revNew = row.revision ?? 1;
    const revPrev = prev.row.revision ?? 1;
    const compNew = isQuarterSplitComplete(row) ? 1 : 0;
    const compPrev = isQuarterSplitComplete(prev.row) ? 1 : 0;
    if (revNew > revPrev || (revNew === revPrev && compNew >= compPrev)) {
      byPeriod.set(period.periodIndex, { row, period });
    }
  }

  const sorted = Array.from(byPeriod.values())
    .sort((a, b) =>
      order === "asc"
        ? a.period.periodIndex - b.period.periodIndex
        : b.period.periodIndex - a.period.periodIndex
    )
    .map((x) => x.row);

  return sorted;
}

/**
 * Classify NAV freshness strictly from fundamentals.navDate (valuation date):
 * - <= 6 months: "fresh"
 * - > 6 and <= 9 months: "aging"
 * - > 9 months: "stale"
 * - missing/invalid navDate: null
 */
export function computeNavStatus(
  navDate: string | null | undefined,
  referenceDate?: string | Date
): { navStatus: NavStatus | null; navAgeMonths: number | null } {
  const navMs = parseIsoUtcMs(navDate);
  if (navMs == null || !navDate || !ISO_DATE_RE.test(navDate.trim())) {
    return { navStatus: null, navAgeMonths: null };
  }
  const cleanNavDate = navDate.trim();
  const refIso = resolveRefIso(referenceDate);
  const refMs = parseIsoUtcMs(refIso);
  if (refMs == null) return { navStatus: null, navAgeMonths: null };

  const m6Iso = addMonthsIso(cleanNavDate, 6);
  const m9Iso = addMonthsIso(cleanNavDate, 9);

  let navStatus: NavStatus;
  if (refIso <= m6Iso) navStatus = "fresh";
  else if (refIso <= m9Iso) navStatus = "aging";
  else navStatus = "stale";

  const rawMonths = Math.max(0, (refMs - navMs) / (86400000 * 30.4375));
  let navAgeMonths = round1(rawMonths);
  if (navStatus === "fresh" && navAgeMonths > 6.0) navAgeMonths = 6.0;
  if (navStatus === "aging" && navAgeMonths <= 6.0) navAgeMonths = 6.1;
  if (navStatus === "aging" && navAgeMonths > 9.0) navAgeMonths = 9.0;
  if (navStatus === "stale" && navAgeMonths <= 9.0) navAgeMonths = 9.1;

  return { navStatus, navAgeMonths };
}

export function isRoadInvitTrust(trust: Trust | null | undefined): boolean {
  if (!trust || trust.type !== "InvIT") return false;
  if (trust.isRoadInvit === true) return true;
  const text = `${trust.sector || ""} ${trust.subSector || ""}`.toLowerCase();
  return /road|highway|toll|ham\b/.test(text);
}

/**
 * Compute TTM, partial/annualised TTM, split completeness, NAV staleness,
 * and Aug 2026 road InvIT ex-MM NDCF coverage.
 */
export function computeDerivedMetrics(
  data: TrustData,
  opts: DerivedMetricsOptions = {}
): DerivedMetrics {
  const { distributions, price, fundamentals } = data;
  const refIso = resolveRefIso(opts.referenceDate);
  const refMs = parseIsoUtcMs(refIso) ?? Date.now();

  const sorted = sortDistributionsChronological(distributions, "asc");
  const totalQuarters = sorted.length;

  // Build trailing contiguous window (up to 4 consecutive quarters ending at latest valid quarter)
  const window: Distribution[] = [];
  if (sorted.length > 0) {
    let currIdx = parseQuarterPeriod(sorted[sorted.length - 1])!.periodIndex;
    window.unshift(sorted[sorted.length - 1]);
    for (let i = sorted.length - 2; i >= 0 && window.length < 4; i--) {
      const prevIdx = parseQuarterPeriod(sorted[i])!.periodIndex;
      if (prevIdx === currIdx - 1) {
        window.unshift(sorted[i]);
        currIdx = prevIdx;
      } else {
        break;
      }
    }
  }

  const periodsAvailable = window.length;
  const latestParsed = periodsAvailable > 0 ? parseQuarterPeriod(window[periodsAvailable - 1]) : null;
  const latestQuarter = latestParsed ? latestParsed.label : null;
  const latestEndMs = latestParsed ? parseIsoUtcMs(latestParsed.periodEnd) : null;
  const latestQuarterAgeDays =
    latestEndMs != null ? Math.floor((refMs - latestEndMs) / 86400000) : null;

  const isRecentEnough = latestQuarterAgeDays != null && latestQuarterAgeDays <= 180;

  let ttmStatus: TtmStatus = "unavailable";
  if (periodsAvailable === 4 && isRecentEnough) {
    ttmStatus = "complete";
  } else if (periodsAvailable >= 1 && periodsAvailable < 4 && isRecentEnough) {
    ttmStatus = "annualised";
  }

  const observedDpuSum =
    periodsAvailable > 0
      ? round4(window.reduce((s, d) => s + d.totalDPU, 0))
      : null;

  const rawPrice = opts.customPrice !== undefined ? opts.customPrice : price?.price ?? null;
  const currentPrice = rawPrice != null && Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;

  // Split completeness across the trailing contiguous window
  const completeCount = window.filter(isQuarterSplitComplete).length;
  const anyComponentCount = window.filter(
    (d) =>
      d.interest != null ||
      d.dividend != null ||
      d.directRent != null ||
      d.returnOfCapital != null ||
      d.other != null
  ).length;

  let splitCompleteness: SplitCompleteness = "missing";
  if (periodsAvailable > 0 && completeCount === periodsAvailable) {
    splitCompleteness = "complete";
  } else if (anyComponentCount > 0) {
    splitCompleteness = "partial";
  }

  const splitCoverage = periodsAvailable > 0 ? completeCount / periodsAvailable : 0;

  // Honest ROC share over quarters where ROC is actually known (null stays null!)
  const rocKnownQuarters = window.filter((d) => d.returnOfCapital != null);
  let rocKnownSharePct: number | null = null;
  if (rocKnownQuarters.length > 0) {
    const knownDpuSum = rocKnownQuarters.reduce((s, d) => s + d.totalDPU, 0);
    const knownRocSum = rocKnownQuarters.reduce((s, d) => s + (d.returnOfCapital as number), 0);
    if (knownDpuSum > 0) {
      rocKnownSharePct = round4((knownRocSum / knownDpuSum) * 100);
    } else if (knownRocSum === 0) {
      rocKnownSharePct = 0;
    }
  }

  let ttmDpu: number | null = null;
  let ttmYield: number | null = null;
  let annualisedDpu: number | null = null;
  let annualisedYield: number | null = null;

  if (ttmStatus === "complete" && observedDpuSum != null) {
    ttmDpu = observedDpuSum;
    annualisedDpu = observedDpuSum;
    ttmYield = currentPrice ? round4((ttmDpu / currentPrice) * 100) : null;
    annualisedYield = ttmYield;
  } else if (ttmStatus === "annualised" && observedDpuSum != null) {
    annualisedDpu = round4(observedDpuSum * (4 / periodsAvailable));
    annualisedYield = currentPrice ? round4((annualisedDpu / currentPrice) * 100) : null;
  }

  let recurringDpu: number | null = null;
  let recurringYield: number | null = null;
  let rocSharePct: number | null = null;
  let ttmInterest: number | null = null;
  let ttmDividend: number | null = null;
  let ttmDirectRent: number | null = null;
  let ttmRoc: number | null = null;
  let ttmOther: number | null = null;

  let annualisedRecurringDpu: number | null = null;
  let annualisedRecurringYield: number | null = null;
  let annualisedInterest: number | null = null;
  let annualisedDividend: number | null = null;
  let annualisedDirectRent: number | null = null;
  let annualisedRoc: number | null = null;
  let annualisedOther: number | null = null;

  if (ttmStatus !== "unavailable" && splitCompleteness === "complete" && observedDpuSum != null) {
    const obsInt = round4(window.reduce((s, d) => s + (d.interest ?? 0), 0));
    const obsDiv = round4(window.reduce((s, d) => s + (d.dividend ?? 0), 0));
    const obsRent = round4(window.reduce((s, d) => s + (d.directRent ?? 0), 0));
    const obsRoc = round4(window.reduce((s, d) => s + (d.returnOfCapital ?? 0), 0));
    const obsOther = round4(window.reduce((s, d) => s + (d.other ?? 0), 0));
    const obsRec = round4(observedDpuSum - obsRoc);

    const scale = 4 / periodsAvailable;
    annualisedInterest = round4(obsInt * scale);
    annualisedDividend = round4(obsDiv * scale);
    annualisedDirectRent = round4(obsRent * scale);
    annualisedRoc = round4(obsRoc * scale);
    annualisedOther = round4(obsOther * scale);
    annualisedRecurringDpu = round4(obsRec * scale);
    annualisedRecurringYield = currentPrice ? round4((annualisedRecurringDpu / currentPrice) * 100) : null;

    if (ttmStatus === "complete") {
      ttmInterest = obsInt;
      ttmDividend = obsDiv;
      ttmDirectRent = obsRent;
      ttmRoc = obsRoc;
      ttmOther = obsOther;
      recurringDpu = obsRec;
      recurringYield = currentPrice ? round4((recurringDpu / currentPrice) * 100) : null;
      rocSharePct = ttmDpu != null && ttmDpu > 0 ? round4((ttmRoc / ttmDpu) * 100) : ttmRoc === 0 ? 0 : null;
    }
  }

  // YoY DPU growth requires 8 contiguous quarters ending at latest recent quarter
  let yoyDpuGrowthPct: number | null = null;
  if (sorted.length >= 8 && isRecentEnough) {
    const last8 = sorted.slice(-8);
    let contiguous8 = true;
    for (let i = 1; i < last8.length; i++) {
      const prevIdx = parseQuarterPeriod(last8[i - 1])!.periodIndex;
      const curIdx = parseQuarterPeriod(last8[i])!.periodIndex;
      if (curIdx !== prevIdx + 1) {
        contiguous8 = false;
        break;
      }
    }
    if (contiguous8) {
      const prev4Sum = last8.slice(0, 4).reduce((s, d) => s + d.totalDPU, 0);
      const last4Sum = last8.slice(4).reduce((s, d) => s + d.totalDPU, 0);
      if (prev4Sum > 0) {
        yoyDpuGrowthPct = round4(((last4Sum - prev4Sum) / prev4Sum) * 100);
      }
    }
  }

  // NAV freshness & staleness suppression (>9m suppresses navPremiumPct)
  const nav = fundamentals?.navPerUnit ?? null;
  const { navStatus, navAgeMonths } =
    nav != null ? computeNavStatus(fundamentals?.navDate, refIso) : { navStatus: null, navAgeMonths: null };

  const navStaleOrUndated = nav != null && (navStatus == null || navStatus === "stale");
  const navPremiumSuppressed = navStaleOrUndated;
  const navPremiumPct =
    currentPrice != null && nav != null && nav > 0 && navStatus != null && navStatus !== "stale"
      ? round4(((currentPrice - nav) / nav) * 100)
      : null;

  // Aug 2026 road InvIT Major Maintenance (MM) NDCF add-back
  const ndcfReported = fundamentals?.ndcfReported ?? null;
  const distributionDeclared = fundamentals?.distributionDeclared ?? null;
  const mmAddbackAmount = fundamentals?.mmAddbackAmount ?? null;

  const ndcfCoverage =
    ndcfReported != null && distributionDeclared != null && distributionDeclared > 0
      ? round4(ndcfReported / distributionDeclared)
      : null;

  let exMmCoverage: number | null = null;
  if (
    ndcfReported != null &&
    distributionDeclared != null &&
    distributionDeclared > 0 &&
    mmAddbackAmount != null
  ) {
    exMmCoverage = round4((ndcfReported - mmAddbackAmount) / distributionDeclared);
  } else if (fundamentals?.exMmCoverage != null && Number.isFinite(fundamentals.exMmCoverage)) {
    exMmCoverage = round4(fundamentals.exMmCoverage);
  }

  const coverageAdjustedByMm =
    (mmAddbackAmount != null && mmAddbackAmount > 0) ||
    Boolean(fundamentals?.coverageAdjustedByMm);

  return {
    ttmDpu,
    ttmYield,
    recurringDpu,
    recurringYield,
    navPremiumPct,
    rocSharePct,
    ttmInterest,
    ttmDividend,
    ttmDirectRent,
    ttmRoc,
    ttmOther,
    splitCoverage,
    periodsAvailable,
    totalQuarters,
    ttmStatus,
    latestQuarter,
    latestQuarterAgeDays,
    annualisedDpu,
    annualisedYield,
    annualisedRecurringDpu,
    annualisedRecurringYield,
    annualisedInterest,
    annualisedDividend,
    annualisedDirectRent,
    annualisedRoc,
    annualisedOther,
    observedDpuSum,
    splitCompleteness,
    rocKnownSharePct,
    yoyDpuGrowthPct,
    navStatus,
    navAgeMonths,
    navPremiumSuppressed,
    ndcfCoverage,
    mmAddbackAmount,
    exMmCoverage,
    coverageAdjustedByMm,
  };
}

/**
 * Scorecard weights — published on the methodology page.
 * Safety and growth use asset-class-specific inputs (REIT vs InvIT) with zero invented defaults.
 */
export const SCORECARD_WEIGHTS = {
  income: {
    recurringYield: 0.40,
    ndcfCoverage: 0.30,
    dpuGrowth: 0.20,
    rocDiscipline: 0.10,
  },
  value: {
    navDiscount: 0.60,
    ltv: 0.40,
  },
  safety: {
    REIT: {
      ltv: 0.45,
      occupancy: 0.35,
      waleYears: 0.20,
    },
    InvIT: {
      ltv: 0.40,
      exMmNdcfCoverage: 0.35,
      concessionLifeYears: 0.25,
    },
  },
  growth: {
    REIT: {
      dpuGrowth: 0.50,
      occupancy: 0.30,
      waleYears: 0.20,
    },
    InvIT: {
      dpuGrowth: 0.50,
      concessionLifeYears: 0.30,
      ndcfCoverage: 0.20,
    },
  },
} as const;

function getEffectiveNdcfCoverage(trust: Trust, metrics: DerivedMetrics): number | null {
  if (isRoadInvitTrust(trust)) {
    return metrics.exMmCoverage;
  }
  return metrics.exMmCoverage ?? metrics.ndcfCoverage;
}

function resolveLtv(f: Fundamentals | null): number | null {
  if (!f) return null;
  const raw = f.ltv ?? (f as Fundamentals & { ltvPct?: number | null }).ltvPct ?? null;
  return raw != null && Number.isFinite(raw) ? raw : null;
}

function resolveOccupancy(trust: Trust, f: Fundamentals | null): number | null {
  if (trust.type !== "REIT" || !f) return null;
  const raw = f.occupancy ?? (f as Fundamentals & { occupancyPct?: number | null }).occupancyPct ?? null;
  return raw != null && Number.isFinite(raw) ? raw : null;
}

/**
 * Compute transparent 0-100 profile scores strictly aligned to SCORECARD_WEIGHTS.
 * Returns null and status="insufficient" whenever any core asset-specific input is missing
 * (never invents defaults like occupancy=80 for InvITs).
 */
export function computeScorecards(
  data: TrustData,
  opts: DerivedMetricsOptions = {}
): ScorecardResult {
  const metrics = computeDerivedMetrics(data, opts);
  const { trust, fundamentals } = data;
  const ltv = resolveLtv(fundamentals);
  const effectiveCoverage = getEffectiveNdcfCoverage(trust, metrics);

  const missingInputs: ScorecardResult["missingInputs"] = {
    income: [],
    value: [],
    safety: [],
    growth: [],
  };

  // 1. Income scorecard (40% recurringYield + 30% ndcfCoverage + 20% dpuGrowth + 10% rocDiscipline)
  if (metrics.recurringYield == null) missingInputs.income.push("recurringYield (complete 4Q TTM & split)");
  if (effectiveCoverage == null) {
    missingInputs.income.push(isRoadInvitTrust(trust) ? "exMmCoverage" : "ndcfCoverage");
  }
  if (metrics.yoyDpuGrowthPct == null) missingInputs.income.push("yoyDpuGrowthPct (8 contiguous qtrs)");
  if (metrics.rocSharePct == null) missingInputs.income.push("rocSharePct");

  let income: number | null = null;
  if (missingInputs.income.length === 0) {
    const yieldScore = clamp0100((metrics.recurringYield! / 10) * 100);
    const covScore = clamp0100(((effectiveCoverage! - 0.8) / 0.6) * 100);
    const growthScore = clamp0100(50 + metrics.yoyDpuGrowthPct! * 5);
    const rocDisciplineScore = clamp0100(100 - metrics.rocSharePct! * 2);

    const w = SCORECARD_WEIGHTS.income;
    income = round1(
      w.recurringYield * yieldScore +
        w.ndcfCoverage * covScore +
        w.dpuGrowth * growthScore +
        w.rocDiscipline * rocDisciplineScore
    );
  }

  // 2. Value scorecard (60% navDiscount + 40% ltv)
  if (metrics.navPremiumPct == null) {
    missingInputs.value.push(
      metrics.navPremiumSuppressed ? "fresh/aging NAV (suppressed >9m stale)" : "navPremiumPct"
    );
  }
  if (ltv == null) missingInputs.value.push("ltv");

  let value: number | null = null;
  if (missingInputs.value.length === 0) {
    const navDiscountScore = clamp0100(50 - metrics.navPremiumPct! * 2.5);
    const ltvScore = clamp0100(100 - ltv! * 1.5);
    const w = SCORECARD_WEIGHTS.value;
    value = round1(w.navDiscount * navDiscountScore + w.ltv * ltvScore);
  }

  // 3. Safety scorecard (asset-specific: REIT vs InvIT)
  let safety: number | null = null;
  if (trust.type === "REIT") {
    const occ = resolveOccupancy(trust, fundamentals);
    const wale = fundamentals?.waleYears ?? null;
    if (ltv == null) missingInputs.safety.push("ltv");
    if (occ == null) missingInputs.safety.push("occupancy");
    if (wale == null) missingInputs.safety.push("waleYears");

    if (missingInputs.safety.length === 0) {
      const ltvScore = clamp0100(100 - ltv! * 1.5);
      const occScore = clamp0100(occ!);
      const waleScore = clamp0100((wale! / 10) * 100);
      const w = SCORECARD_WEIGHTS.safety.REIT;
      safety = round1(w.ltv * ltvScore + w.occupancy * occScore + w.waleYears * waleScore);
    }
  } else {
    const life = fundamentals?.concessionLifeYears ?? null;
    if (ltv == null) missingInputs.safety.push("ltv");
    if (effectiveCoverage == null) {
      missingInputs.safety.push(isRoadInvitTrust(trust) ? "exMmCoverage" : "ndcfCoverage");
    }
    if (life == null) missingInputs.safety.push("concessionLifeYears");

    if (missingInputs.safety.length === 0) {
      const ltvScore = clamp0100(100 - ltv! * 1.4);
      const covScore = clamp0100(((effectiveCoverage! - 0.8) / 0.6) * 100);
      const lifeScore = clamp0100((life! / 20) * 100);
      const w = SCORECARD_WEIGHTS.safety.InvIT;
      safety = round1(
        w.ltv * ltvScore + w.exMmNdcfCoverage * covScore + w.concessionLifeYears * lifeScore
      );
    }
  }

  // 4. Growth scorecard (asset-specific: REIT vs InvIT)
  let growth: number | null = null;
  if (trust.type === "REIT") {
    const occ = resolveOccupancy(trust, fundamentals);
    const wale = fundamentals?.waleYears ?? null;
    if (metrics.yoyDpuGrowthPct == null) missingInputs.growth.push("yoyDpuGrowthPct (8 contiguous qtrs)");
    if (occ == null) missingInputs.growth.push("occupancy");
    if (wale == null) missingInputs.growth.push("waleYears");

    if (missingInputs.growth.length === 0) {
      const growthScore = clamp0100(50 + metrics.yoyDpuGrowthPct! * 5);
      const occScore = clamp0100(occ!);
      const waleScore = clamp0100((wale! / 10) * 100);
      const w = SCORECARD_WEIGHTS.growth.REIT;
      growth = round1(w.dpuGrowth * growthScore + w.occupancy * occScore + w.waleYears * waleScore);
    }
  } else {
    const life = fundamentals?.concessionLifeYears ?? null;
    if (metrics.yoyDpuGrowthPct == null) missingInputs.growth.push("yoyDpuGrowthPct (8 contiguous qtrs)");
    if (life == null) missingInputs.growth.push("concessionLifeYears");
    if (effectiveCoverage == null) {
      missingInputs.growth.push(isRoadInvitTrust(trust) ? "exMmCoverage" : "ndcfCoverage");
    }

    if (missingInputs.growth.length === 0) {
      const growthScore = clamp0100(50 + metrics.yoyDpuGrowthPct! * 5);
      const lifeScore = clamp0100((life! / 20) * 100);
      const covScore = clamp0100(((effectiveCoverage! - 0.8) / 0.6) * 100);
      const w = SCORECARD_WEIGHTS.growth.InvIT;
      growth = round1(
        w.dpuGrowth * growthScore + w.concessionLifeYears * lifeScore + w.ndcfCoverage * covScore
      );
    }
  }

  const status: Record<"income" | "value" | "safety" | "growth", ScorecardStatus> = {
    income: income != null ? "ready" : "insufficient",
    value: value != null ? "ready" : "insufficient",
    safety: safety != null ? "ready" : "insufficient",
    growth: growth != null ? "ready" : "insufficient",
  };

  return {
    income,
    value,
    safety,
    growth,
    status,
    missingInputs,
  };
}
