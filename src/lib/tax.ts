// Indian tax rules for REIT/InvIT distributions & capital gains (Tax Year 2026-27).
// Authority: Income-tax Act, 2025 (30 of 2025, eff. 1 Apr 2026), Taxation and Other Laws
// (Amendment) Act, 2026 (Act 21 of 2026, retro eff. 1 Apr 2026), CBDT Notification No. 157/2026
// (30 Nov 2026, S.O. 6485(E)).
// Educational simulator only — not tax advice. Always consult a Chartered Accountant.

export const SLAB_RATES = [0, 5, 10, 15, 20, 25, 30] as const;
export type SlabRate = (typeof SLAB_RATES)[number];
export type InvestorType = "resident" | "nri";

export const NEW_REGIME_SLABS_TY2026_27 = [
  { upto: 400_000, rate: 0 },
  { upto: 800_000, rate: 5 },
  { upto: 1_200_000, rate: 10 },
  { upto: 1_600_000, rate: 15 },
  { upto: 2_000_000, rate: 20 },
  { upto: 2_400_000, rate: 25 },
  { upto: Infinity, rate: 30 },
] as const;

export const REBATE_156_INCOME_LIMIT = 1_200_000;
export const REBATE_156_MAX = 60_000;
export const LTCG_SHARED_EXEMPTION = 125_000;
export const HEC_RATE = 0.04;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function clampNonNeg(n: number | undefined | null): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Determine New Regime surcharge rate (%) from total taxable income.
 * Note: Under the New Regime, surcharge on s.196(1) / s.198(2)(a) capital gains is capped at 15%.
 */
export function getNewRegimeSurchargeRate(
  totalIncome: number,
  isSpecialCapitalGains = false
): number {
  if (!Number.isFinite(totalIncome) || totalIncome <= 5_000_000) return 0;
  if (totalIncome <= 10_000_000) return 10;
  if (totalIncome <= 20_000_000) return 15;
  return isSpecialCapitalGains ? 15 : 25;
}

/**
 * Compute progressive New Regime slab tax + s.156 (ex-87A) rebate + marginal relief
 * on normal-slab taxable income (EXCLUDING special-rate s.196/s.198 capital gains).
 */
export function computeNewRegimeSlabTax(normalTaxableIncome: number): {
  baseTax: number;
  rebate156: number;
  marginalRelief: number;
  taxAfterRebate: number;
  marginalSlabRate: SlabRate;
} {
  const income = clampNonNeg(normalTaxableIncome);
  let prev = 0;
  let baseTax = 0;
  let marginalSlabRate: SlabRate = 0;

  for (const slab of NEW_REGIME_SLABS_TY2026_27) {
    if (income <= prev) break;
    const taxableInSlab = Math.min(income, slab.upto) - prev;
    baseTax += taxableInSlab * (slab.rate / 100);
    marginalSlabRate = slab.rate;
    prev = slab.upto;
  }

  let rebate156 = 0;
  let marginalRelief = 0;
  let taxAfterRebate = baseTax;

  if (income <= REBATE_156_INCOME_LIMIT) {
    rebate156 = Math.min(baseTax, REBATE_156_MAX);
    taxAfterRebate = Math.max(0, baseTax - rebate156);
  } else {
    const excessOverLimit = income - REBATE_156_INCOME_LIMIT;
    if (baseTax > excessOverLimit) {
      marginalRelief = baseTax - excessOverLimit;
      taxAfterRebate = excessOverLimit;
    }
  }

  return {
    baseTax: round2(baseTax),
    rebate156: round2(rebate156),
    marginalRelief: round2(marginalRelief),
    taxAfterRebate: round2(taxAfterRebate),
    marginalSlabRate,
  };
}

export interface TaxInput {
  interest: number;
  dividend: number;
  directRent?: number; // ITA 2025 s.223 + Sch V [Table Sl. 4]
  returnOfCapital: number;
  other: number; // ITA 2025 s.223(2) + Sch V [Table Sl. 5] — trust-taxed, exempt to unitholders
  slabRate: number; // marginal slab %: 0, 5, 10, 15, 20, 25, 30
  otherNormalIncome?: number; // optional non-trust taxable income for exact progressive slab + s.156 rebate
  surchargeRate?: number; // explicit surcharge % (0, 10, 15, 25) when otherNormalIncome omitted
  includeCess?: boolean; // default true (4% Health & Education Cess)
  dividendTaxable?: boolean; // default FALSE per TOLA 2026 (s.11 + Sch V Sl. 5)
  otherIncomeTaxable?: boolean; // default FALSE per ITA 2025 s.223(2)
  investorType?: InvestorType; // default "resident"
  /**
   * Optional pre-30 Nov 2026 interim resident TDS modeling (CBDT Notification 157/2026 took effect 30 Nov 2026).
   * Pass either `interimPreNov30DividendAmount` (₹ of Q1/Q2 s.200 dividend subject to 10% TDS) or
   * `preNov30DividendTds: true` (treats entire dividend as subject to 10% interim TDS).
   */
  preNov30DividendTds?: boolean;
  interimPreNov30DividendAmount?: number;
  nriDividendTdsApplies?: boolean; // s.393(2) Table Sr. 6(b) 10% on s.200 SPV dividends for NRIs
  nriDirectRentTdsRate?: number; // default 30% for NRI direct rent unless DTAA Form 41 rate provided
  hasValidPan?: boolean; // default true; false -> 20% u/s 397(2) on TDS-attracting streams
  // Cost-basis (s.72(4)) & Specified Sum (s.92(2)(k))
  costBasis?: number; // initial acquisition cost (₹ total); if omitted and issuePrice given, defaults to issuePrice
  costBasisBefore?: number; // optional explicit remaining cost basis right before this period
  issuePrice?: number; // B: trust original issue price (₹ total for held units)
  priorUntaxedRoc?: number; // cumulative prior untaxed ROC on these units (₹ total)
  priorSpecifiedSumTaxed?: number; // C_prev: cumulative excess already taxed u/s 92(2)(k) / 56(2)(xii)
}

export interface TaxBreakdown {
  grossIncome: number;
  taxablePassThroughIncome: number;
  exemptIncome: number;
  interestTax: number;
  directRentTax: number;
  dividendTax: number;
  rocTax: number;
  otherTax: number;
  baseTax: number;
  rebate156Applied: number;
  surcharge: number;
  cess: number;
  totalTax: number;
  tdsInterest: number;
  tdsDirectRent: number;
  tdsDividend: number;
  tdsOther: number;
  tdsRoc: number;
  totalTdsWithheld: number;
  netTaxPayable: number; // positive = balance tax due; negative = refund due
  netRefundDue: number;
  postTaxIncome: number;
  cashInHandBeforeSettlement: number;
  effectiveRate: number;
  specifiedSumTaxable: number;
  untaxedRoc: number;
  remainingCostBasis: number | null;
  nextCumulativeSpecifiedSumTaxed: number;
  complianceNotes: string[];
}

/**
 * Compute Tax Year 2026-27 (ITA 2025 + TOLA 2026 + CBDT Notification 157/2026)
 * tax liability, TDS withholding, net payable/refundable, s.72(4) cost-basis reduction,
 * and s.92(2)(k) specified-sum IFoS taxation.
 */
export function computeTax(input: TaxInput): TaxBreakdown {
  const interest = clampNonNeg(input.interest);
  const dividend = clampNonNeg(input.dividend);
  const directRent = clampNonNeg(input.directRent);
  const roc = clampNonNeg(input.returnOfCapital);
  const other = clampNonNeg(input.other);

  const investorType: InvestorType = input.investorType ?? "resident";
  const includeCess = input.includeCess ?? true;
  const dividendTaxable = input.dividendTaxable ?? false; // TOLA 2026: SPV dividends exempt u/s 11 + Sch V Sl. 5
  const otherIncomeTaxable = input.otherIncomeTaxable ?? false; // s.223(2): trust-taxed other income exempt
  const hasValidPan = input.hasValidPan ?? true;

  // s.92(2)(k) Specified Sum = max(0, A - B - C_prev)
  // A = priorUntaxedRoc + priorSpecifiedSumTaxed + current ROC
  // B = trust issue price (never secondary purchase price!)
  const priorUntaxedRoc = clampNonNeg(input.priorUntaxedRoc);
  const priorSpecifiedSumTaxed = clampNonNeg(input.priorSpecifiedSumTaxed);

  let specifiedSumTaxable = 0;
  if (input.issuePrice != null && Number.isFinite(input.issuePrice) && input.issuePrice >= 0) {
    const cumulativeA = priorUntaxedRoc + priorSpecifiedSumTaxed + roc;
    specifiedSumTaxable = round2(
      Math.max(0, cumulativeA - input.issuePrice - priorSpecifiedSumTaxed)
    );
    specifiedSumTaxable = Math.min(roc, specifiedSumTaxable);
  }

  const untaxedRoc = round2(Math.max(0, roc - specifiedSumTaxable));
  const nextCumulativeSpecifiedSumTaxed = round2(priorSpecifiedSumTaxed + specifiedSumTaxable);

  // s.72(4) Cost-basis reduction
  let remainingCostBasis: number | null = null;
  if (input.costBasisBefore != null && Number.isFinite(input.costBasisBefore)) {
    remainingCostBasis = round2(Math.max(0, input.costBasisBefore - untaxedRoc));
  } else if (input.costBasis != null && Number.isFinite(input.costBasis)) {
    const basisBefore = Math.max(0, input.costBasis - priorUntaxedRoc);
    remainingCostBasis = round2(Math.max(0, basisBefore - untaxedRoc));
  } else if (input.issuePrice != null && Number.isFinite(input.issuePrice)) {
    const basisBefore = Math.max(0, input.issuePrice - priorUntaxedRoc);
    remainingCostBasis = round2(Math.max(0, basisBefore - untaxedRoc));
  }

  // Taxable vs exempt streams
  const taxableDividend = dividendTaxable ? dividend : 0;
  const taxableOther = otherIncomeTaxable ? other : 0;
  const taxablePassThroughIncome = round2(
    interest + directRent + taxableDividend + taxableOther + specifiedSumTaxable
  );
  const grossIncome = round2(interest + dividend + directRent + roc + other);
  const exemptIncome = round2(Math.max(0, grossIncome - taxablePassThroughIncome));

  // Tax computation: progressive incremental if otherNormalIncome provided, else marginal slabRate
  let rawBaseTax = 0;
  let rebate156Applied = 0;
  let rawSurcharge = 0;

  if (input.otherNormalIncome != null && Number.isFinite(input.otherNormalIncome)) {
    const baseOnly = computeNewRegimeSlabTax(input.otherNormalIncome);
    const withTrust = computeNewRegimeSlabTax(input.otherNormalIncome + taxablePassThroughIncome);
    rawBaseTax = Math.max(0, withTrust.taxAfterRebate - baseOnly.taxAfterRebate);
    rebate156Applied = Math.max(0, withTrust.rebate156 - baseOnly.rebate156);

    const surRate =
      input.surchargeRate ??
      getNewRegimeSurchargeRate(input.otherNormalIncome + taxablePassThroughIncome, false);
    rawSurcharge = rawBaseTax * (surRate / 100);
  } else {
    const slabFraction = clampNonNeg(input.slabRate) / 100;
    const surFraction = clampNonNeg(input.surchargeRate) / 100;
    rawBaseTax = taxablePassThroughIncome * slabFraction;
    rawSurcharge = rawBaseTax * surFraction;
  }

  const rawCess = includeCess ? (rawBaseTax + rawSurcharge) * HEC_RATE : 0;
  const totalTax = round2(rawBaseTax + rawSurcharge + rawCess);
  const baseTax = round2(rawBaseTax);
  const surcharge = round2(rawSurcharge);
  const cess = round2(Math.max(0, totalTax - baseTax - surcharge));

  // Allocate totalTax across taxable components proportionally (exact penny reconciliation)
  const share = (part: number): number =>
    taxablePassThroughIncome > 0 && part > 0
      ? round2(totalTax * (part / taxablePassThroughIncome))
      : 0;

  const interestTax = share(interest);
  const directRentTax = share(directRent);
  const dividendTax = share(taxableDividend);
  const otherTax = share(taxableOther);
  const rocTax = share(specifiedSumTaxable);

  // TDS computation (s.393(1) for residents, s.393(2) for NRIs, s.397(2) 20% if no PAN)
  let tdsInterest = 0;
  let tdsDirectRent = 0;
  let tdsDividend = 0;
  const tdsOther = 0; // NIL u/s 223(2)
  const tdsRoc = 0; // NIL on ROC u/s 393

  if (investorType === "resident") {
    const resRate = hasValidPan ? 0.10 : 0.20;
    tdsInterest = round2(interest * resRate);
    tdsDirectRent = round2(directRent * resRate);

    if (input.interimPreNov30DividendAmount != null && input.interimPreNov30DividendAmount > 0) {
      const preNovDiv = Math.min(dividend, clampNonNeg(input.interimPreNov30DividendAmount));
      tdsDividend = round2(preNovDiv * resRate);
    } else if (input.preNov30DividendTds) {
      tdsDividend = round2(dividend * resRate);
    } else {
      tdsDividend = 0; // 0% post CBDT Notification 157/2026 (30 Nov 2026)
    }
  } else {
    const nriSur = clampNonNeg(input.surchargeRate) / 100;
    const nriMultiplier = (1 + nriSur) * (includeCess ? 1 + HEC_RATE : 1);
    const intRate = hasValidPan ? 0.05 * nriMultiplier : 0.20;
    const rentRate = hasValidPan
      ? (clampNonNeg(input.nriDirectRentTdsRate ?? 30) / 100) * nriMultiplier
      : 0.20;
    tdsInterest = round2(interest * intRate);
    tdsDirectRent = round2(directRent * rentRate);

    if (input.nriDividendTdsApplies) {
      const divRate = hasValidPan ? 0.10 * nriMultiplier : 0.20;
      tdsDividend = round2(dividend * divRate);
    }
  }

  const totalTdsWithheld = round2(tdsInterest + tdsDirectRent + tdsDividend + tdsOther + tdsRoc);
  const netTaxPayable = round2(totalTax - totalTdsWithheld);
  const netRefundDue = round2(Math.max(0, -netTaxPayable));
  const postTaxIncome = round2(grossIncome - totalTax);
  const cashInHandBeforeSettlement = round2(grossIncome - totalTdsWithheld);
  const effectiveRate = grossIncome > 0 ? round2((totalTax / grossIncome) * 100) : 0;

  const complianceNotes: string[] = [
    "TY 2026-27 (ITA 2025): SPV dividends are exempt u/s 11 + Sch V Sl. 5 (TOLA 2026); trust-taxed 'other' income is exempt u/s 223(2).",
    "Resident TDS on s.200 SPV dividends reduced to 0% w.e.f. 30 Nov 2026 (CBDT Notification 157/2026 u/s 393(1)). Form 121 (ex-15G/15H) is not accepted by business trusts (s.393(6)).",
  ];
  if (!hasValidPan) {
    complianceNotes.push("No valid PAN: 20% TDS u/s 397(2) applied on TDS-attracting streams.");
  }
  if (investorType === "nri") {
    complianceNotes.push(
      "NRI statutory mismatch alert: Notification 157/2026 amended s.393(1) for residents, not s.393(2) Table Sr. 6(b) (10% + surcharge/cess on s.200 SPV dividends)."
    );
  }
  if (specifiedSumTaxable > 0) {
    complianceNotes.push(
      "s.92(2)(k) Specified Sum triggered: cumulative ROC exceeded trust issue price (B); excess is taxable as IFoS at slab rate."
    );
  }
  if (
    input.costBasis != null &&
    input.issuePrice != null &&
    Math.abs(input.costBasis - input.issuePrice) > 0.01
  ) {
    complianceNotes.push(
      "Secondary-market buyer note: s.92(2)(k) threshold 'B' uses the trust's original issue price, not your secondary-market purchase price."
    );
  }

  return {
    grossIncome,
    taxablePassThroughIncome,
    exemptIncome,
    interestTax,
    directRentTax,
    dividendTax,
    rocTax,
    otherTax,
    baseTax,
    rebate156Applied,
    surcharge,
    cess,
    totalTax,
    tdsInterest,
    tdsDirectRent,
    tdsDividend,
    tdsOther,
    tdsRoc,
    totalTdsWithheld,
    netTaxPayable,
    netRefundDue,
    postTaxIncome,
    cashInHandBeforeSettlement,
    effectiveRate,
    specifiedSumTaxable,
    untaxedRoc,
    remainingCostBasis,
    nextCumulativeSpecifiedSumTaxed,
    complianceNotes,
  };
}

export interface CapitalGainsOptions {
  cumulativeUntaxedRoc?: number; // total ₹ untaxed ROC across all units (s.72(4) basis cut)
  cumulativeUntaxedRocPerUnit?: number; // per-unit alternative
  otherNormalIncome?: number; // for surcharge tier & verifying s.156 rebate exclusion
  surchargeRate?: number; // explicit surcharge % (capped at 15% for s.196/s.198!)
  includeCess?: boolean; // default true (4% HEC)
  sttPaid?: boolean; // default true
}

export interface CapitalGainsResult {
  stcg: number;
  ltcg: number;
  grossBuyCost: number;
  rocBasisReduction: number;
  adjustedCostBasis: number;
  remainingExemption: number;
  taxableGain: number;
  baseTax: number;
  surcharge: number;
  cess: number;
  rebate156Applied: number; // strictly 0 on s.196(1) / s.198(2)(a) special-rate gains
  tax: number;
  note: string;
}

/**
 * Capital gains tax on listed STT-paid REIT/InvIT units (ITA 2025):
 * - STCG (holdingMonths <= 12): 20% u/s 196(1) (ex-111A)
 * - LTCG (holdingMonths > 12): 12.5% u/s 198(2)(a) (ex-112A) above shared ₹1,25,000 annual exemption
 * - Untaxed ROC reduces cost of acquisition u/s 72(4)
 * - s.156 (ex-87A) rebate is strictly NOT available against s.196/s.198 special-rate gains
 * - Surcharge on s.196/s.198 gains is capped at 15%, plus 4% HEC
 */
export function computeCapitalGains(
  buyPrice: number,
  sellPrice: number,
  units: number,
  holdingMonths: number,
  otherLtcgThisYear: number = 0,
  opts: CapitalGainsOptions = {}
): CapitalGainsResult {
  const safeUnits = clampNonNeg(units);
  const grossBuyCost = round2(clampNonNeg(buyPrice) * safeUnits);
  const saleValue = round2(clampNonNeg(sellPrice) * safeUnits);

  const rocTotalInput =
    opts.cumulativeUntaxedRoc != null
      ? clampNonNeg(opts.cumulativeUntaxedRoc)
      : opts.cumulativeUntaxedRocPerUnit != null
      ? clampNonNeg(opts.cumulativeUntaxedRocPerUnit) * safeUnits
      : 0;

  const rocBasisReduction = round2(Math.min(grossBuyCost, rocTotalInput));
  const adjustedCostBasis = round2(Math.max(0, grossBuyCost - rocBasisReduction));
  const gain = round2(saleValue - adjustedCostBasis);
  const includeCess = opts.includeCess ?? true;
  const sttPaid = opts.sttPaid ?? true;

  const priorLtcg = clampNonNeg(otherLtcgThisYear);
  const remainingExemption =
    holdingMonths > 12 ? round2(Math.max(0, LTCG_SHARED_EXEMPTION - priorLtcg)) : 0;

  if (gain <= 0) {
    return {
      stcg: 0,
      ltcg: 0,
      grossBuyCost,
      rocBasisReduction,
      adjustedCostBasis,
      remainingExemption,
      taxableGain: 0,
      baseTax: 0,
      surcharge: 0,
      cess: 0,
      rebate156Applied: 0,
      tax: 0,
      note: "No capital gain after s.72(4) ROC cost-basis adjustment — no capital gains tax.",
    };
  }

  const rawSurRate =
    opts.surchargeRate != null
      ? clampNonNeg(opts.surchargeRate)
      : opts.otherNormalIncome != null
      ? getNewRegimeSurchargeRate(opts.otherNormalIncome + gain, true)
      : 0;
  const cappedSurRate = Math.min(15, rawSurRate);

  if (holdingMonths <= 12) {
    const rate = sttPaid ? 0.20 : 0.30;
    const rawBase = gain * rate;
    const rawSur = rawBase * (cappedSurRate / 100);
    const rawCess = includeCess ? (rawBase + rawSur) * HEC_RATE : 0;
    const tax = round2(rawBase + rawSur + rawCess);
    const baseTax = round2(rawBase);
    const surcharge = round2(rawSur);
    const cess = round2(Math.max(0, tax - baseTax - surcharge));

    return {
      stcg: gain,
      ltcg: 0,
      grossBuyCost,
      rocBasisReduction,
      adjustedCostBasis,
      remainingExemption: 0,
      taxableGain: gain,
      baseTax,
      surcharge,
      cess,
      rebate156Applied: 0,
      tax,
      note:
        "STCG at 20% u/s 196(1) (STT paid) + 4% HEC" +
        (cappedSurRate > 0 ? ` + ${cappedSurRate}% surcharge` : "") +
        ". s.156 rebate does not apply to s.196 gains.",
    };
  }

  const taxableGain = round2(Math.max(0, gain - remainingExemption));
  const rawBase = taxableGain * 0.125;
  const rawSur = rawBase * (cappedSurRate / 100);
  const rawCess = includeCess ? (rawBase + rawSur) * HEC_RATE : 0;
  const tax = round2(rawBase + rawSur + rawCess);
  const baseTax = round2(rawBase);
  const surcharge = round2(rawSur);
  const cess = round2(Math.max(0, tax - baseTax - surcharge));

  return {
    stcg: 0,
    ltcg: gain,
    grossBuyCost,
    rocBasisReduction,
    adjustedCostBasis,
    remainingExemption,
    taxableGain,
    baseTax,
    surcharge,
    cess,
    rebate156Applied: 0,
    tax,
    note:
      "LTCG at 12.5% u/s 198(2)(a) above remaining ₹1.25L shared exemption + 4% HEC" +
      (cappedSurRate > 0 ? ` + ${cappedSurRate}% surcharge` : "") +
      ". s.156 rebate does not apply to s.198 gains.",
  };
}
