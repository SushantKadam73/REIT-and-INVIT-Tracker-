"use client";

import { useMemo, useState } from "react";
import { formatINR, parseINRInput } from "@/lib/format";
import {
  computeTax,
  computeCapitalGains,
  SLAB_RATES,
  type InvestorType,
  type SlabRate,
} from "@/lib/tax";
import type { SplitCompleteness, TrustType, TtmStatus } from "@/lib/types";

export interface TaxTrustOption {
  symbol: string;
  name: string;
  type: TrustType;
  price: number | null;
  ttmStatus: TtmStatus;
  periodsAvailable: number;
  splitCompleteness: SplitCompleteness;
  ttmDpu: number | null;
  ttmInterest: number | null;
  ttmDividend: number | null;
  ttmDirectRent: number | null;
  ttmRoc: number | null;
  ttmOther: number | null;
  annualisedDpu: number | null;
  annualisedInterest: number | null;
  annualisedDividend: number | null;
  annualisedDirectRent: number | null;
  annualisedRoc: number | null;
  annualisedOther: number | null;
}

function getEffectiveMix(opt: TaxTrustOption | undefined) {
  if (!opt || opt.splitCompleteness !== "complete" || opt.ttmStatus === "unavailable") {
    return null;
  }
  const isFullTtm = opt.ttmStatus === "complete";
  return {
    isAnnualised: !isFullTtm,
    periodsAvailable: opt.periodsAvailable,
    dpu: isFullTtm ? opt.ttmDpu ?? 0 : opt.annualisedDpu ?? 0,
    interest: isFullTtm ? opt.ttmInterest ?? 0 : opt.annualisedInterest ?? 0,
    dividend: isFullTtm ? opt.ttmDividend ?? 0 : opt.annualisedDividend ?? 0,
    directRent: isFullTtm ? opt.ttmDirectRent ?? 0 : opt.annualisedDirectRent ?? 0,
    roc: isFullTtm ? opt.ttmRoc ?? 0 : opt.annualisedRoc ?? 0,
    other: isFullTtm ? opt.ttmOther ?? 0 : opt.annualisedOther ?? 0,
  };
}

export function TaxSimulator({ options }: { options: TaxTrustOption[] }) {
  const defaultTrust = useMemo(() => {
    return (
      options.find((o) => getEffectiveMix(o) != null) ?? options[0]
    );
  }, [options]);

  const initialMix = getEffectiveMix(defaultTrust);
  const initialUnits = 1000;

  // Distribution tax inputs
  const [mode, setMode] = useState<"trust" | "custom">(initialMix ? "trust" : "custom");
  const [selectedSymbol, setSelectedSymbol] = useState(defaultTrust?.symbol ?? "");
  const [trustUnits, setTrustUnits] = useState(String(initialUnits));

  const [interest, setInterest] = useState(
    initialMix ? (initialMix.interest * initialUnits).toFixed(2) : "10000"
  );
  const [dividend, setDividend] = useState(
    initialMix ? (initialMix.dividend * initialUnits).toFixed(2) : "8000"
  );
  const [directRent, setDirectRent] = useState(
    initialMix ? (initialMix.directRent * initialUnits).toFixed(2) : "0"
  );
  const [roc, setRoc] = useState(
    initialMix ? (initialMix.roc * initialUnits).toFixed(2) : "6000"
  );
  const [other, setOther] = useState(
    initialMix ? (initialMix.other * initialUnits).toFixed(2) : "0"
  );

  // TY 2026-27 defaults: SPV dividends & trust-taxed other income are EXEMPT
  const [investorType, setInvestorType] = useState<InvestorType>("resident");
  const [slab, setSlab] = useState<SlabRate>(30);
  const [surchargeRate, setSurchargeRate] = useState<number>(0);
  const [otherNormalIncome, setOtherNormalIncome] = useState("");
  const [includeCess, setIncludeCess] = useState(true);
  const [hasValidPan, setHasValidPan] = useState(true);
  const [divTaxable, setDivTaxable] = useState(false);
  const [otherIncomeTaxable, setOtherIncomeTaxable] = useState(false);
  const [preNov30DividendTds, setPreNov30DividendTds] = useState(false);
  const [interimPreNov30DivAmt, setInterimPreNov30DivAmt] = useState("");
  const [nriDividendTdsApplies, setNriDividendTdsApplies] = useState(true);

  // s.72(4) & s.92(2)(k) cost basis / specified-sum inputs
  const [costBasisRaw, setCostBasisRaw] = useState("");
  const [issuePriceRaw, setIssuePriceRaw] = useState("");
  const [priorUntaxedRocRaw, setPriorUntaxedRocRaw] = useState("");

  // Capital gains inputs
  const [cgSymbol, setCgSymbol] = useState(options[0]?.symbol ?? "");
  const [buyPrice, setBuyPrice] = useState("100");
  const [sellPrice, setSellPrice] = useState("140");
  const [units, setUnits] = useState("1000");
  const [months, setMonths] = useState("18");
  const [cumRocTotal, setCumRocTotal] = useState("0");
  const [otherLtcg, setOtherLtcg] = useState("0");
  const [cgSurcharge, setCgSurcharge] = useState("0");
  const [cgIncludeCess, setCgIncludeCess] = useState(true);
  const [sttPaid, setSttPaid] = useState(true);

  const selectedTrust = options.find((o) => o.symbol === selectedSymbol);
  const selectedMix = getEffectiveMix(selectedTrust);

  const applyTrustMix = (sym: string, unitsStr: string) => {
    const opt = options.find((o) => o.symbol === sym);
    const mix = getEffectiveMix(opt);
    const u = parseFloat(unitsStr) || 0;
    if (!mix) {
      setInterest("0");
      setDividend("0");
      setDirectRent("0");
      setRoc("0");
      setOther("0");
      return;
    }
    setInterest((mix.interest * u).toFixed(2));
    setDividend((mix.dividend * u).toFixed(2));
    setDirectRent((mix.directRent * u).toFixed(2));
    setRoc((mix.roc * u).toFixed(2));
    setOther((mix.other * u).toFixed(2));
  };

  const handleTrustChange = (sym: string) => {
    setSelectedSymbol(sym);
    applyTrustMix(sym, trustUnits);
  };

  const handleTrustUnitsChange = (val: string) => {
    setTrustUnits(val);
    if (mode === "trust") {
      applyTrustMix(selectedSymbol, val);
    }
  };

  const resetDistributionForm = () => {
    setInvestorType("resident");
    setSlab(30);
    setSurchargeRate(0);
    setOtherNormalIncome("");
    setIncludeCess(true);
    setHasValidPan(true);
    setDivTaxable(false);
    setOtherIncomeTaxable(false);
    setPreNov30DividendTds(false);
    setInterimPreNov30DivAmt("");
    setNriDividendTdsApplies(true);
    setCostBasisRaw("");
    setIssuePriceRaw("");
    setPriorUntaxedRocRaw("");
    if (mode === "trust" && selectedMix) {
      applyTrustMix(selectedSymbol, trustUnits);
    } else {
      setInterest("10000");
      setDividend("8000");
      setDirectRent("0");
      setRoc("6000");
      setOther("0");
    }
  };

  const distTax = useMemo(() => {
    const otherNorm = otherNormalIncome.trim() !== "" ? parseINRInput(otherNormalIncome) ?? undefined : undefined;
    const interimAmt =
      interimPreNov30DivAmt.trim() !== "" ? parseINRInput(interimPreNov30DivAmt) ?? undefined : undefined;
    const costBasis = costBasisRaw.trim() !== "" ? parseINRInput(costBasisRaw) ?? undefined : undefined;
    const issuePrice = issuePriceRaw.trim() !== "" ? parseINRInput(issuePriceRaw) ?? undefined : undefined;
    const priorUntaxedRoc =
      priorUntaxedRocRaw.trim() !== "" ? parseINRInput(priorUntaxedRocRaw) ?? undefined : undefined;

    return computeTax({
      interest: parseINRInput(interest) || 0,
      dividend: parseINRInput(dividend) || 0,
      directRent: parseINRInput(directRent) || 0,
      returnOfCapital: parseINRInput(roc) || 0,
      other: parseINRInput(other) || 0,
      slabRate: slab,
      otherNormalIncome: otherNorm,
      surchargeRate: otherNorm == null ? surchargeRate : undefined,
      includeCess,
      dividendTaxable: divTaxable,
      otherIncomeTaxable,
      investorType,
      preNov30DividendTds,
      interimPreNov30DividendAmount: interimAmt,
      nriDividendTdsApplies,
      hasValidPan,
      costBasis,
      issuePrice,
      priorUntaxedRoc,
    });
  }, [
    interest,
    dividend,
    directRent,
    roc,
    other,
    slab,
    otherNormalIncome,
    surchargeRate,
    includeCess,
    divTaxable,
    otherIncomeTaxable,
    investorType,
    preNov30DividendTds,
    interimPreNov30DivAmt,
    nriDividendTdsApplies,
    hasValidPan,
    costBasisRaw,
    issuePriceRaw,
    priorUntaxedRocRaw,
  ]);

  const cg = useMemo(
    () =>
      computeCapitalGains(
        parseFloat(buyPrice) || 0,
        parseFloat(sellPrice) || 0,
        parseFloat(units) || 0,
        parseFloat(months) || 0,
        parseINRInput(otherLtcg) || 0,
        {
          cumulativeUntaxedRoc: parseINRInput(cumRocTotal) || 0,
          surchargeRate: parseFloat(cgSurcharge) || 0,
          includeCess: cgIncludeCess,
          sttPaid,
        }
      ),
    [buyPrice, sellPrice, units, months, otherLtcg, cumRocTotal, cgSurcharge, cgIncludeCess, sttPaid]
  );

  const inputCls =
    "w-full rounded-md border border-border bg-background px-3 py-2 text-sm tnum focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40";

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      {/* Distribution tax */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-semibold text-base">Tax on distributions (TY 2026-27)</h2>
          <button
            type="button"
            onClick={resetDistributionForm}
            className="text-xs px-2.5 py-1 rounded border border-border text-muted-foreground hover:text-foreground"
          >
            Reset
          </button>
        </div>

        <div className="flex gap-2 text-sm">
          {(["trust", "custom"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                if (m === "trust") applyTrustMix(selectedSymbol, trustUnits);
              }}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                mode === m
                  ? "bg-foreground text-background font-medium"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {m === "trust" ? "From a trust's mix" : "Custom amounts"}
            </button>
          ))}
        </div>

        {/* Wired "From a trust's mix" selector */}
        {mode === "trust" && (
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2.5">
            <div className="grid sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label htmlFor="tax-trust-select" className="text-xs text-muted-foreground block mb-1">
                  Select approved trust
                </label>
                <select
                  id="tax-trust-select"
                  value={selectedSymbol}
                  onChange={(e) => handleTrustChange(e.target.value)}
                  className={inputCls}
                >
                  {options.map((o) => {
                    const mix = getEffectiveMix(o);
                    const tag =
                      mix == null
                        ? "split incomplete"
                        : mix.isAnnualised
                        ? `ann. ${mix.periodsAvailable}/4`
                        : "4/4 TTM";
                    return (
                      <option key={o.symbol} value={o.symbol}>
                        {o.symbol} — {o.name} ({tag})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label htmlFor="tax-trust-units" className="text-xs text-muted-foreground block mb-1">
                  Units held
                </label>
                <input
                  id="tax-trust-units"
                  value={trustUnits}
                  onChange={(e) => handleTrustUnitsChange(e.target.value)}
                  inputMode="decimal"
                  className={inputCls}
                />
              </div>
            </div>

            {selectedMix ? (
              <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
                <span className="font-medium text-foreground">
                  {selectedMix.isAnnualised
                    ? `Annualised (${selectedMix.periodsAvailable}/4 qtrs)`
                    : "4/4 TTM"}{" "}
                  per unit ({formatINR(selectedMix.dpu)}):
                </span>
                <span>Int {formatINR(selectedMix.interest)}</span>
                <span>Div {formatINR(selectedMix.dividend)}</span>
                {selectedMix.directRent > 0 && <span>Rent {formatINR(selectedMix.directRent)}</span>}
                <span>ROC {formatINR(selectedMix.roc)}</span>
                <span>Other {formatINR(selectedMix.other)}</span>
              </div>
            ) : (
              <div className="text-xs text-amber-600 dark:text-amber-400">
                {selectedTrust?.name || selectedSymbol} does not have a complete trailing component
                split ({selectedTrust?.splitCompleteness ?? "missing"}). Enter components below or
                pick another trust.
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="SPV Interest (₹)" value={interest} onChange={setInterest} cls={inputCls} />
          <Field label="SPV Dividend (₹)" value={dividend} onChange={setDividend} cls={inputCls} />
          <Field label="Direct REIT Rent (₹)" value={directRent} onChange={setDirectRent} cls={inputCls} />
          <Field label="Return of Capital (₹)" value={roc} onChange={setRoc} cls={inputCls} />
          <Field label="Other (trust-taxed, ₹)" value={other} onChange={setOther} cls={inputCls} />
        </div>

        {/* Investor type + slab */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium block mb-1.5">Investor status</label>
            <div className="flex gap-1.5">
              {(
                [
                  { id: "resident", label: "Resident" },
                  { id: "nri", label: "Non-Resident (NRI)" },
                ] as const
              ).map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setInvestorType(inv.id)}
                  className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    investorType === inv.id
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {inv.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-medium block mb-1.5">
              New Regime slab rate (TY 2026-27)
            </label>
            <div className="flex gap-1 flex-wrap">
              {SLAB_RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setSlab(r)}
                  className={`px-2.5 py-1.5 rounded-md text-xs transition-colors ${
                    slab === r
                      ? "bg-foreground text-background font-medium"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {r}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* NRI statutory mismatch warning */}
        {investorType === "nri" && (
          <div className="rounded-md border border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/25 p-3 text-xs space-y-1">
            <div className="font-semibold text-red-700 dark:text-red-300">
              NRI s.393(2) Statutory Mismatch Alert
            </div>
            <p className="text-muted-foreground leading-relaxed">
              CBDT Notification 157/2026 (30 Nov 2026) reduced TDS to 0% under{" "}
              <strong className="text-foreground">s.393(1) for residents only</strong>.{" "}
              <strong className="text-foreground">s.393(2) Table Sr. 6(b)</strong> (10% + surcharge
              + 4% cess on s.200 SPV dividends for NRIs) was not amended. Interest TDS for NRIs is
              5% + surcharge + cess u/s 393(2) Table Sr. 6(a).
            </p>
            <label className="flex items-center gap-2 pt-1 text-foreground">
              <input
                type="checkbox"
                checked={nriDividendTdsApplies}
                onChange={(e) => setNriDividendTdsApplies(e.target.checked)}
                className="rounded"
              />
              Model 10% + surcharge/cess NRI TDS on s.200 SPV dividend
            </label>
          </div>
        )}

        {/* TDS, Cess, Surcharge & Apr-Nov interim toggle */}
        <div className="space-y-2 text-xs">
          <div className="grid sm:grid-cols-2 gap-2.5">
            <Field
              label="Other normal income (₹, optional for s.156)"
              value={otherNormalIncome}
              onChange={setOtherNormalIncome}
              cls={inputCls}
              placeholder="e.g. 3000000"
            />
            <div>
              <label htmlFor="tax-surcharge-select" className="text-xs text-muted-foreground block mb-1">
                Surcharge % {otherNormalIncome.trim() ? "(auto from income)" : "(manual)"}
              </label>
              <select
                id="tax-surcharge-select"
                disabled={otherNormalIncome.trim() !== ""}
                value={surchargeRate}
                onChange={(e) => setSurchargeRate(Number(e.target.value))}
                className={inputCls}
              >
                <option value={0}>0% (≤ ₹50L)</option>
                <option value={10}>10% (₹50L–1 Cr)</option>
                <option value={15}>15% (₹1 Cr–2 Cr)</option>
                <option value={25}>25% (&gt; ₹2 Cr New Regime)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeCess}
                onChange={(e) => setIncludeCess(e.target.checked)}
                className="rounded"
              />
              Include 4% Health &amp; Education Cess (HEC)
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={hasValidPan}
                onChange={(e) => setHasValidPan(e.target.checked)}
                className="rounded"
              />
              Valid PAN (uncheck for 20% u/s 397(2))
            </label>
          </div>

          {investorType === "resident" && (
            <div className="rounded-md bg-muted/40 p-2.5 space-y-1.5">
              <label className="flex items-center gap-1.5 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={preNov30DividendTds}
                  onChange={(e) => setPreNov30DividendTds(e.target.checked)}
                  className="rounded"
                />
                Apr–Nov 2026 interim 10% TDS deducted on s.200 dividends (pre-Notification 157/2026)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Or exact pre-Nov 30 dividend ₹:</span>
                <input
                  value={interimPreNov30DivAmt}
                  onChange={(e) => setInterimPreNov30DivAmt(e.target.value)}
                  placeholder="0"
                  inputMode="decimal"
                  className="w-28 rounded border border-border bg-background px-2 py-1 text-xs tnum"
                />
              </div>
            </div>
          )}

          <details className="pt-1">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              s.72(4) ROC Cost Basis &amp; s.92(2)(k) Specified Sum + Advanced Overrides
            </summary>
            <div className="mt-2 space-y-2.5 rounded-md border border-border p-3 bg-muted/20">
              <div className="grid grid-cols-3 gap-2">
                <Field
                  label="Your Cost Basis (₹)"
                  value={costBasisRaw}
                  onChange={setCostBasisRaw}
                  cls={inputCls}
                  placeholder="e.g. 100000"
                />
                <Field
                  label="Trust Issue Price B (₹)"
                  value={issuePriceRaw}
                  onChange={setIssuePriceRaw}
                  cls={inputCls}
                  placeholder="e.g. 100000"
                />
                <Field
                  label="Prior Untaxed ROC (₹)"
                  value={priorUntaxedRocRaw}
                  onChange={setPriorUntaxedRocRaw}
                  cls={inputCls}
                  placeholder="0"
                />
              </div>
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Warning for secondary-market buyers: s.92(2)(k) specified-sum threshold (B) uses
                the trust&apos;s original issue price, NOT your secondary purchase price.
              </p>
              <div className="flex flex-wrap gap-4 pt-1 border-t border-border">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={divTaxable}
                    onChange={(e) => setDivTaxable(e.target.checked)}
                    className="rounded"
                  />
                  Override: Treat SPV dividend as taxable (default: Exempt u/s 11 + TOLA 2026)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={otherIncomeTaxable}
                    onChange={(e) => setOtherIncomeTaxable(e.target.checked)}
                    className="rounded"
                  />
                  Override: Tax &quot;Other&quot; at slab (default: Exempt u/s 223(2))
                </label>
              </div>
            </div>
          </details>
        </div>

        {/* Step-by-step output: Taxable Income -> Gross Tax+Cess -> Less TDS -> Net Payable/Refundable */}
        <div className="rounded-lg bg-muted/60 p-4 space-y-1.5 text-sm">
          <Line label="Gross distribution cash" value={formatINR(distTax.grossIncome)} />
          <Line label="Exempt (SPV div / trust-taxed other / untaxed ROC)" value={formatINR(distTax.exemptIncome)} />
          <Line
            label="Taxable pass-through income"
            value={formatINR(distTax.taxablePassThroughIncome)}
            bold
          />
          <div className="border-t border-border/60 my-1" />
          <Line label={`Base slab tax (@ ${slab}% / progressive)`} value={formatINR(distTax.baseTax)} />
          {distTax.rebate156Applied > 0 && (
            <Line label="Less: s.156 rebate" value={`−${formatINR(distTax.rebate156Applied)}`} />
          )}
          {distTax.surcharge > 0 && <Line label="Surcharge" value={formatINR(distTax.surcharge)} />}
          <Line label={`Health & Education Cess (${includeCess ? "4%" : "0%"})`} value={formatINR(distTax.cess)} />
          <Line label="Total tax liability" value={formatINR(distTax.totalTax)} red bold />
          <div className="border-t border-border/60 my-1" />
          <Line
            label="Less: TDS withheld (Int / Rent / Div)"
            value={`−${formatINR(distTax.totalTdsWithheld)}`}
          />
          <div className="text-[11px] text-muted-foreground pl-2">
            Int TDS: {formatINR(distTax.tdsInterest)} · Rent TDS: {formatINR(distTax.tdsDirectRent)} ·
            Div TDS: {formatINR(distTax.tdsDividend)} · ROC/Other TDS: ₹0.00
          </div>

          <div className="border-t border-border pt-2 flex justify-between font-semibold">
            <span>
              {distTax.netRefundDue > 0 ? "Net TDS Refund Due" : "Net Tax Payable"}
            </span>
            <span
              className={`tnum ${
                distTax.netRefundDue > 0
                  ? "text-green-600 dark:text-green-400"
                  : distTax.netTaxPayable > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : ""
              }`}
            >
              {distTax.netRefundDue > 0
                ? formatINR(distTax.netRefundDue)
                : formatINR(distTax.netTaxPayable)}
            </span>
          </div>

          <div className="flex justify-between font-semibold pt-1">
            <span>Post-tax economic cash</span>
            <span className="tnum text-green-600 dark:text-green-400">
              {formatINR(distTax.postTaxIncome)}
            </span>
          </div>
          <div className="text-xs text-muted-foreground">
            Effective tax on gross cash: {distTax.effectiveRate.toFixed(2)}%
          </div>

          {(distTax.untaxedRoc > 0 || distTax.specifiedSumTaxable > 0 || distTax.remainingCostBasis != null) && (
            <div className="border-t border-border pt-2 mt-2 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">s.72(4) Untaxed ROC (reduces cost basis)</span>
                <span className="tnum">{formatINR(distTax.untaxedRoc)}</span>
              </div>
              {distTax.remainingCostBasis != null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Adjusted remaining cost basis</span>
                  <span className="tnum font-medium">{formatINR(distTax.remainingCostBasis)}</span>
                </div>
              )}
              {distTax.specifiedSumTaxable > 0 && (
                <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium">
                  <span>s.92(2)(k) Specified Sum taxable as IFoS</span>
                  <span className="tnum">{formatINR(distTax.specifiedSumTaxable)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compliance & Forms Box */}
        <div className="text-xs text-muted-foreground space-y-1 pt-2 border-t border-border leading-relaxed">
          <div className="font-medium text-foreground">Compliance &amp; TDS Forms (ITA 2025)</div>
          <p>
            • No minimum TDS threshold u/s 393. <strong>Form 121</strong> (ex-15G/15H) is{" "}
            <strong>not accepted</strong> by business trusts (s.393(6)); lower/nil TDS certificates
            u/s 395 are accepted.
          </p>
          <p>
            • Trust files <strong>Form 76</strong> (ex-64A) by <strong>15 June</strong>, issues{" "}
            <strong>Form 77</strong> (ex-64B) by <strong>30 June</strong>, and issues quarterly{" "}
            <strong>Form 131</strong> TDS certificates (15 Aug / 15 Nov / 15 Feb / 15 Jun).
          </p>
        </div>
      </section>

      {/* Capital gains */}
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4">
        <h2 className="font-semibold text-base">Tax on capital gains (when you sell)</h2>

        <div>
          <label htmlFor="cg-trust-select" className="text-xs text-muted-foreground block mb-1">
            Trust (for reference EOD price)
          </label>
          <select
            id="cg-trust-select"
            value={cgSymbol}
            onChange={(e) => {
              setCgSymbol(e.target.value);
              const p = options.find((o) => o.symbol === e.target.value)?.price;
              if (p) {
                setSellPrice(p.toFixed(2));
                setBuyPrice((p * 0.9).toFixed(2));
              }
            }}
            className={inputCls}
          >
            {options.map((o) => (
              <option key={o.symbol} value={o.symbol}>
                {o.symbol} — {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Buy price /unit (₹)" value={buyPrice} onChange={setBuyPrice} cls={inputCls} />
          <Field label="Sell price /unit (₹)" value={sellPrice} onChange={setSellPrice} cls={inputCls} />
          <Field label="Units" value={units} onChange={setUnits} cls={inputCls} />
          <Field label="Holding period (months)" value={months} onChange={setMonths} cls={inputCls} />
          <Field
            label="Cumulative untaxed ROC (₹ total)"
            value={cumRocTotal}
            onChange={setCumRocTotal}
            cls={inputCls}
          />
          <Field
            label="Other LTCG already realized this FY (₹)"
            value={otherLtcg}
            onChange={setOtherLtcg}
            cls={inputCls}
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-3 items-center text-xs">
          <div>
            <label htmlFor="cg-surcharge" className="text-xs text-muted-foreground block mb-1">
              Surcharge % (capped 15% on s.196/198)
            </label>
            <select
              id="cg-surcharge"
              value={cgSurcharge}
              onChange={(e) => setCgSurcharge(e.target.value)}
              className={inputCls}
            >
              <option value="0">0%</option>
              <option value="10">10%</option>
              <option value="15">15% (max cap)</option>
            </select>
          </div>
          <div className="space-y-1.5 pt-2 sm:pt-4">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={cgIncludeCess}
                onChange={(e) => setCgIncludeCess(e.target.checked)}
                className="rounded"
              />
              Include 4% HEC
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={sttPaid}
                onChange={(e) => setSttPaid(e.target.checked)}
                className="rounded"
              />
              Exchange STT paid
            </label>
          </div>
        </div>

        <div className="rounded-lg bg-muted/60 p-4 space-y-1.5 text-sm">
          <Line label="Gross purchase cost" value={formatINR(cg.grossBuyCost)} />
          <Line label="Less: s.72(4) ROC basis cut" value={`−${formatINR(cg.rocBasisReduction)}`} />
          <Line label="Adjusted cost basis" value={formatINR(cg.adjustedCostBasis)} bold />
          <div className="border-t border-border/60 my-1" />
          <Line
            label={cg.stcg > 0 ? "STCG (≤12m, u/s 196(1))" : "LTCG (>12m, u/s 198(2)(a))"}
            value={formatINR(cg.stcg + cg.ltcg)}
          />
          {cg.ltcg > 0 && (
            <Line
              label="Remaining ₹1.25L shared exemption"
              value={`−${formatINR(cg.remainingExemption)}`}
            />
          )}
          <Line label="Taxable capital gain" value={formatINR(cg.taxableGain)} />
          <Line
            label={`Base tax (${cg.stcg > 0 ? (sttPaid ? "20%" : "30%") : "12.5%"})`}
            value={formatINR(cg.baseTax)}
          />
          {cg.surcharge > 0 && <Line label="Surcharge (≤15%)" value={formatINR(cg.surcharge)} />}
          <Line label={`4% HEC`} value={formatINR(cg.cess)} />
          <Line label="Total CG tax (s.156 rebate: ₹0)" value={`−${formatINR(cg.tax)}`} red bold />

          <div className="border-t border-border pt-2 flex justify-between font-semibold">
            <span>Post-tax gain</span>
            <span className="tnum text-green-600 dark:text-green-400">
              {formatINR(cg.stcg + cg.ltcg - cg.tax)}
            </span>
          </div>
          <div className="text-xs text-muted-foreground">{cg.note}</div>
        </div>

        <div className="text-xs text-muted-foreground space-y-1.5 pt-2 border-t border-border leading-relaxed">
          <p>
            <strong>s.72(4) Cost-basis rule:</strong> Untaxed ROC distributions reduce your
            acquisition cost. If you bought 1,000 units at ₹100 (₹1,00,000) and received ₹18,000 in
            ROC, your adjusted basis is ₹82,000 when you sell.
          </p>
          <p>
            <strong>s.92(2)(k) Specified-sum rule:</strong> If cumulative ROC exceeds the
            trust&apos;s original issue price (B), the excess is taxed immediately as Income from
            Other Sources at slab rate — and B is the trust&apos;s issue price, not your secondary
            purchase price.
          </p>
        </div>
      </section>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  cls,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  cls: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="text-xs text-muted-foreground block mb-1">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cls}
        inputMode="decimal"
      />
    </div>
  );
}

function Line({
  label,
  value,
  red,
  bold,
}: {
  label: string;
  value: string;
  red?: boolean;
  bold?: boolean;
}) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "font-medium" : ""}`}>
      <span className="text-muted-foreground">{label}</span>
      <span className={`tnum ${red ? "text-red-600 dark:text-red-400" : ""}`}>{value}</span>
    </div>
  );
}
