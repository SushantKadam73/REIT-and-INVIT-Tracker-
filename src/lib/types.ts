// Core types for the REIT/InvIT tracker.
// All money values are in INR (₹). Dates are ISO strings (YYYY-MM-DD) in IST.

export type TrustType = "REIT" | "InvIT";

export type TrustApprovalStatus = "approved" | "needs_review" | "excluded";

export interface Trust {
  isin: string;
  nseSymbol: string;
  bseCode: string;
  name: string;
  type: TrustType;
  sector: string;
  sponsor: string;
  listedDate: string; // ISO YYYY-MM-DD (public listing / public OFS date for retail)
  lotSize: number;
  privateListedDate?: string | null; // e.g. original private listing date prior to public OFS
  sebiRegNo?: string | null;
  subSector?: string | null;
  isRoadInvit?: boolean;
  needsReview?: boolean;
  status?: TrustApprovalStatus;
  note?: string | null;
}

export interface Universe {
  version: string;
  asOf: string;
  source: string;
  universe: Trust[];
}

export type CandidateStatus =
  | "discovered_raw"
  | "pipeline"
  | "verified_excluded"
  | "rejected";

export interface CandidateTrust {
  nseSymbol: string;
  bseCode?: string | null;
  isin?: string | null;
  name: string;
  type?: TrustType | null;
  sector?: string | null;
  sponsor?: string | null;
  lotSize?: number | null;
  status: CandidateStatus;
  reason?: string | null;
  firstSeen?: string | null; // ISO YYYY-MM-DD
  ipoWindow?: string | null;
  issueSizeCr?: number | null;
  sourceUrl?: string | null;
  note?: string | null;
}

export interface CandidatesFile {
  version?: string;
  asOf?: string;
  source?: string;
  candidates: CandidateTrust[];
}

export interface PricePoint {
  d: string; // ISO date
  c: number; // close price
}

export interface PriceInfo {
  symbol: string;
  name: string;
  type: TrustType;
  price: number | null;
  prevClose: number | null;
  change1d: number | null; // percent, e.g. 0.06 means +0.06%
  asOf: string | null;
  source: string;
  delayedNote?: string | null;
}

export type DistributionStatus = "complete" | "partial_split" | "pending_review";

export interface Distribution {
  eventKey?: string; // "${symbol}::${fy}::${quarter}"
  quarter: string; // e.g. "Q4 FY2026"
  fy: string; // e.g. "FY2026"
  periodStart?: string | null;
  periodEnd?: string | null;
  totalDPU: number;
  interest: number | null;
  dividend: number | null;
  directRent?: number | null; // ITA 2025 s.223 + Sch V [Table Sl. 4]
  returnOfCapital: number | null;
  other: number | null;
  status?: DistributionStatus;
  revision?: number;
  supersededUrls?: string[];
  note?: string | null;
  recordDate: string | null;
  exDate: string | null;
  paymentDate: string | null;
  sourceUrl: string | null;
  asOf?: string | null;
  fetchedAt?: string | null;
}

export interface RevenueMix {
  tollPct?: number | null;
  annuityHamPct?: number | null;
  transmissionPct?: number | null;
  officePct?: number | null;
  retailPct?: number | null;
  solarOtherPct?: number | null;
  summary?: string | null;
}

export interface Fundamentals {
  navPerUnit: number | null;
  navDate: string | null;
  navCr: number | null;
  ltv: number | null; // percent (Net Debt / GAV)
  ltvDefinition?: string | null;
  interestCoverage?: number | null;
  occupancy: number | null; // percent — REITs ONLY; strictly null for InvITs
  occupancyDefinition?: string | null;
  waleYears?: number | null; // REITs ONLY
  inPlaceRentPsf?: number | null; // REITs ONLY
  portfolioSizeSummary?: string | null;
  concessionLifeYears: number | null; // InvITs ONLY; strictly null for REITs
  revenueMix?: RevenueMix | string | null;
  ndcfReported?: number | null; // ₹ Cr for ndcfPeriod
  distributionDeclared?: number | null; // ₹ Cr matching ndcfPeriod
  ndcfPeriod?: string | null;
  mmAddbackAmount?: number | null; // ₹ Cr external-debt-funded Major Maintenance add-back (Aug 2026 circular)
  exMmCoverage?: number | null;
  coverageAdjustedByMm?: boolean;
  guidanceFY27?: string | number | null;
  postValuationEvent?: string | null;
  gavCr: number | null;
  marketCapCr: number | null;
  sector: string;
  sponsor: string;
  listedDate: string;
  sourceUrl: string | null;
  asOf?: string | null;
  notes?: string | null;
}

export interface TrustData {
  trust: Trust;
  price: PriceInfo | null;
  fundamentals: Fundamentals | null;
  distributions: Distribution[];
  history: PricePoint[];
}

export type TtmStatus = "complete" | "annualised" | "unavailable";
export type SplitCompleteness = "complete" | "partial" | "missing";
export type NavStatus = "fresh" | "aging" | "stale";

// Derived metrics computed from raw data
export interface DerivedMetrics {
  ttmDpu: number | null; // sum of 4 contiguous quarters ending <= 180d ago; null if partial/unavailable
  ttmYield: number | null; // ttmDpu / price * 100
  recurringDpu: number | null; // ttmDpu minus ttmRoc (null if ttmStatus !== 'complete' or split incomplete)
  recurringYield: number | null; // recurringDpu / price * 100 (null if split incomplete)
  navPremiumPct: number | null; // (price - nav) / nav * 100 (suppressed to null if NAV > 9m stale or undated)
  rocSharePct: number | null; // return-of-capital share of TTM DPU (null if split incomplete or partial TTM)
  ttmInterest: number | null; // null when TTM incomplete or split incomplete
  ttmDividend: number | null;
  ttmDirectRent: number | null;
  ttmRoc: number | null;
  ttmOther: number | null;
  splitCoverage: number; // 0-1: fraction of quarters in active window with known split
  periodsAvailable: number; // 0-4 contiguous quarters in active trailing window
  totalQuarters: number; // total valid quarters in history
  ttmStatus: TtmStatus;
  latestQuarter: string | null;
  latestQuarterAgeDays: number | null;
  annualisedDpu: number | null; // ttmDpu when complete, or sumDpu * (4 / n) when annualised
  annualisedYield: number | null;
  annualisedRecurringDpu: number | null;
  annualisedRecurringYield: number | null;
  annualisedInterest: number | null;
  annualisedDividend: number | null;
  annualisedDirectRent: number | null;
  annualisedRoc: number | null;
  annualisedOther: number | null;
  observedDpuSum: number | null; // raw unannualised sum across periodsAvailable
  splitCompleteness: SplitCompleteness;
  rocKnownSharePct: number | null; // ROC share across quarters where returnOfCapital != null
  yoyDpuGrowthPct: number | null; // requires 8 contiguous quarters
  navStatus: NavStatus | null; // 'fresh' <=6m, 'aging' 6-9m, 'stale' >9m, null if undated/missing
  navAgeMonths: number | null;
  navPremiumSuppressed: boolean;
  ndcfCoverage: number | null;
  mmAddbackAmount: number | null;
  exMmCoverage: number | null;
  coverageAdjustedByMm: boolean;
}

export type ScorecardStatus = "ready" | "insufficient";

export interface ScorecardResult {
  income: number | null;
  value: number | null;
  safety: number | null;
  growth: number | null;
  status: {
    income: ScorecardStatus;
    value: ScorecardStatus;
    safety: ScorecardStatus;
    growth: ScorecardStatus;
  };
  missingInputs: {
    income: string[];
    value: string[];
    safety: string[];
    growth: string[];
  };
}
