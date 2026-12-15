"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatINR, formatNum, formatDate, parseINRInput } from "@/lib/format";
import { computeTax, SLAB_RATES, type SlabRate } from "@/lib/tax";
import type { SplitCompleteness, TrustType, TtmStatus } from "@/lib/types";
import { SplitCompletenessPill, TtmStatusPill } from "./TrustBadges";

export interface CalculatorOption {
  symbol: string;
  name: string;
  type: TrustType;
  price: number | null;
  priceDate: string | null;
  navPerUnit: number | null;
  ttmStatus: TtmStatus;
  periodsAvailable: number;
  splitCompleteness: SplitCompleteness;
  ttmDpu: number | null;
  recurringDpu: number | null;
  ttmInterest: number | null;
  ttmDividend: number | null;
  ttmDirectRent: number | null;
  ttmRoc: number | null;
  ttmOther: number | null;
  annualisedDpu: number | null;
  annualisedRecurringDpu: number | null;
  annualisedInterest: number | null;
  annualisedDividend: number | null;
  annualisedDirectRent: number | null;
  annualisedRoc: number | null;
  annualisedOther: number | null;
}

type Scenario = "bear" | "base" | "bull";
const SCENARIO_MULT: Record<Scenario, number> = { bear: 0.85, base: 1.0, bull: 1.1 };

export function Calculator({ options }: { options: CalculatorOption[] }) {
  const defaultOpt =
    options.find((o) => o.ttmStatus === "complete" && o.splitCompleteness === "complete") ??
    options[0];

  const [symbol, setSymbol] = useState(defaultOpt?.symbol ?? "");
  const [mode, setMode] = useState<"units" | "amount">("amount");
  const [unitsRaw, setUnitsRaw] = useState("1000");
  const [amountRaw, setAmountRaw] = useState("100000");
  const [customPriceRaw, setCustomPriceRaw] = useState("");
  const [slab, setSlab] = useState<SlabRate>(30);
  const [scenario, setScenario] = useState<Scenario>("base");

  const opt = options.find((o) => o.symbol === symbol);

  const effectivePrice = useMemo(() => {
    const custom = parseFloat(customPriceRaw);
    if (customPriceRaw.trim() !== "" && Number.isFinite(custom) && custom > 0) return custom;
    return opt?.price ?? null;
  }, [customPriceRaw, opt]);

  const result = useMemo(() => {
    if (!opt || effectivePrice == null || effectivePrice <= 0) return null;

    const baseDpu =
      opt.ttmStatus === "complete"
        ? opt.ttmDpu
        : opt.ttmStatus === "annualised"
        ? opt.annualisedDpu
        : null;
    if (baseDpu == null) return null;

    let units: number;
    let invested: number;
    if (mode === "units") {
      units = parseFloat(unitsRaw) || 0;
      invested = units * effectivePrice;
    } else {
      invested = parseINRInput(amountRaw) || 0;
      units = effectivePrice > 0 ? invested / effectivePrice : 0;
    }
    if (units <= 0) return null;

    const mult = SCENARIO_MULT[scenario];
    const grossAnnual = baseDpu * units * mult;
    const isAnnualised = opt.ttmStatus === "annualised";
    const hasCompleteSplit = opt.splitCompleteness === "complete";

    if (!hasCompleteSplit) {
      return {
        units,
        invested,
        grossAnnual,
        isAnnualised,
        hasCompleteSplit: false as const,
      };
    }

    const perInt = isAnnualised ? opt.annualisedInterest ?? 0 : opt.ttmInterest ?? 0;
    const perDiv = isAnnualised ? opt.annualisedDividend ?? 0 : opt.ttmDividend ?? 0;
    const perRent = isAnnualised ? opt.annualisedDirectRent ?? 0 : opt.ttmDirectRent ?? 0;
    const perRoc = isAnnualised ? opt.annualisedRoc ?? 0 : opt.ttmRoc ?? 0;
    const perOther = isAnnualised ? opt.annualisedOther ?? 0 : opt.ttmOther ?? 0;

    const interest = perInt * units * mult;
    const dividend = perDiv * units * mult;
    const directRent = perRent * units * mult;
    const roc = perRoc * units * mult;
    const other = perOther * units * mult;

    // Explicitly pass TY 2026-27 defaults (TOLA 2026 exempt dividends & s.223(2) other, + 4% HEC)
    const tax = computeTax({
      interest,
      dividend,
      directRent,
      returnOfCapital: roc,
      other,
      slabRate: slab,
      dividendTaxable: false,
      otherIncomeTaxable: false,
      includeCess: true,
    });

    return {
      units,
      invested,
      grossAnnual,
      isAnnualised,
      hasCompleteSplit: true as const,
      interest,
      dividend,
      directRent,
      roc,
      other,
      tax,
    };
  }, [opt, effectivePrice, mode, unitsRaw, amountRaw, slab, scenario]);

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      {/* Inputs */}
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4">
        <div>
          <label htmlFor="calc-trust-select" className="text-sm font-medium block mb-1.5">
            Trust
          </label>
          <select
            id="calc-trust-select"
            value={symbol}
            onChange={(e) => {
              setSymbol(e.target.value);
              setCustomPriceRaw("");
            }}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          >
            {options.map((o) => (
              <option key={o.symbol} value={o.symbol}>
                {o.symbol} — {o.name} ({o.type})
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2">
          {(["amount", "units"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                mode === m ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
              }`}
            >
              {m === "amount" ? "₹ Amount" : "Units"}
            </button>
          ))}
        </div>

        {mode === "amount" ? (
          <div>
            <label htmlFor="calc-amount-input" className="text-sm font-medium block mb-1.5">
              Investment amount (₹)
            </label>
            <input
              id="calc-amount-input"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              placeholder="e.g. 100000 or 1 lakh"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm tnum"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Accepts &quot;1 lakh&quot;, &quot;2.5 cr&quot;, or plain numbers.
            </p>
          </div>
        ) : (
          <div>
            <label htmlFor="calc-units-input" className="text-sm font-medium block mb-1.5">
              Number of units
            </label>
            <input
              id="calc-units-input"
              value={unitsRaw}
              onChange={(e) => setUnitsRaw(e.target.value)}
              inputMode="numeric"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm tnum"
            />
          </div>
        )}

        <div>
          <label htmlFor="calc-custom-price" className="text-sm font-medium block mb-1.5">
            Reference price override (₹/unit, optional)
          </label>
          <input
            id="calc-custom-price"
            type="number"
            step="0.01"
            min="0"
            value={customPriceRaw}
            onChange={(e) => setCustomPriceRaw(e.target.value)}
            placeholder={opt?.price != null ? `Stored EOD: ${opt.price.toFixed(2)}` : "Enter ₹ price"}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm tnum"
          />
        </div>

        <div>
          <label className="text-sm font-medium block mb-1.5">Your income tax slab (TY 2026-27)</label>
          <div className="flex gap-1.5 flex-wrap">
            {SLAB_RATES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setSlab(r)}
                className={`px-3 py-1.5 rounded-md text-sm transition-colors ${
                  slab === r ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                }`}
              >
                {r}%
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-sm font-medium block mb-1.5">Scenario (distribution varies)</label>
          <div className="flex gap-1.5">
            {(["bear", "base", "bull"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScenario(s)}
                className={`flex-1 px-3 py-1.5 rounded-md text-sm capitalize transition-colors ${
                  scenario === s ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                }`}
              >
                {s} {s === "bear" ? "(−15%)" : s === "bull" ? "(+10%)" : ""}
              </button>
            ))}
          </div>
        </div>

        {opt && (
          <div className="text-xs text-muted-foreground pt-2 border-t border-border space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <TtmStatusPill status={opt.ttmStatus} periodsAvailable={opt.periodsAvailable} />
              <SplitCompletenessPill splitCompleteness={opt.splitCompleteness} splitCoverage={opt.splitCompleteness === "complete" ? 1 : 0} />
            </div>
            <div>
              Price used: {formatINR(effectivePrice)}{" "}
              {customPriceRaw.trim()
                ? "(custom)"
                : opt.priceDate
                ? `(Delayed EOD ${formatDate(opt.priceDate)})`
                : ""}
            </div>
            <div>
              {opt.ttmStatus === "annualised" ? "Annualised DPU" : "TTM DPU"}:{" "}
              {formatINR(opt.ttmStatus === "annualised" ? opt.annualisedDpu : opt.ttmDpu)} /unit
            </div>
            <div>
              Recurring DPU (excl. ROC):{" "}
              {opt.splitCompleteness === "complete"
                ? `${formatINR(opt.ttmStatus === "annualised" ? opt.annualisedRecurringDpu : opt.recurringDpu)} /unit`
                : "Split incomplete"}
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
        {result ? (
          <div className="space-y-4">
            {result.isAnnualised && (
              <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                Annualised from {opt?.periodsAvailable}/4 quarters — not a full 4-quarter TTM
                record.
              </div>
            )}

            <div>
              <div className="text-sm text-muted-foreground">Estimated annual distribution (gross)</div>
              <div className="text-3xl font-bold tnum mt-1">{formatINR(result.grossAnnual)}</div>
              <div className="text-xs text-muted-foreground mt-1">
                {formatNum(result.units, 2)} units · {formatINR(result.invested)} invested ·{" "}
                {result.invested > 0 ? ((result.grossAnnual / result.invested) * 100).toFixed(2) : "—"}%
                gross yield
              </div>
            </div>

            {result.hasCompleteSplit ? (
              <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground border-b border-border">
                      <th className="py-1.5 font-medium">Component</th>
                      <th className="py-1.5 font-medium text-right">Cash</th>
                      <th className="py-1.5 font-medium text-right">Tax + 4% HEC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <Row label="SPV Interest (slab)" value={result.interest} tax={result.tax.interestTax} />
                    <Row label="SPV Dividend (exempt TOLA 2026)" value={result.dividend} tax={result.tax.dividendTax} />
                    {result.directRent > 0 && (
                      <Row label="Direct REIT Rent (slab)" value={result.directRent} tax={result.tax.directRentTax} />
                    )}
                    <Row label="Return of capital (basis cut u/s 72(4))" value={result.roc} tax={0} />
                    <Row label="Other (exempt u/s 223(2))" value={result.other} tax={result.tax.otherTax} />
                  </tbody>
                </table>

                <div className="rounded-lg bg-muted/60 p-4 space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total tax (slab + 4% HEC)</span>
                    <span className="tnum font-medium text-red-600 dark:text-red-400">
                      −{formatINR(result.tax.totalTax)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Resident TDS withheld (10% Int/Rent, 0% Div)</span>
                    <span className="tnum">−{formatINR(result.tax.totalTdsWithheld)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">
                      {result.tax.netRefundDue > 0 ? "Net TDS refund due" : "Net tax payable at filing"}
                    </span>
                    <span className="tnum">
                      {result.tax.netRefundDue > 0
                        ? formatINR(result.tax.netRefundDue)
                        : formatINR(result.tax.netTaxPayable)}
                    </span>
                  </div>
                  <div className="border-t border-border pt-2 flex justify-between items-baseline">
                    <span className="font-medium">Post-tax annual cash</span>
                    <span className="text-xl font-bold tnum text-green-600 dark:text-green-400">
                      {formatINR(result.tax.postTaxIncome)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Effective tax: {result.tax.effectiveRate.toFixed(1)}% · Post-tax yield:{" "}
                    {result.invested > 0
                      ? ((result.tax.postTaxIncome / result.invested) * 100).toFixed(2)
                      : "—"}
                    %
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-4 text-xs space-y-1.5 leading-relaxed">
                <div className="font-semibold text-foreground">
                  Component split incomplete — post-tax split omitted
                </div>
                <p className="text-muted-foreground">
                  This trust lacks a verified full component split across its trailing quarters.
                  Because missing Return of Capital or Interest is never coerced to ₹0, model a
                  manual mix in the{" "}
                  <Link href="/tax/" className="underline text-foreground">
                    Tax Simulator
                  </Link>
                  .
                </p>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Under TY 2026-27 (ITA 2025 + TOLA 2026 + CBDT Notification 157/2026), resident TDS is
              10% u/s 393(1) on interest and direct rent, and 0% on SPV dividends. Return of capital
              reduces cost basis u/s 72(4). Educational estimate only.
            </p>
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground py-12 text-center">
            {opt?.ttmStatus === "unavailable"
              ? "This trust hasn't published a recent distribution history yet — pick another trust."
              : effectivePrice == null
              ? "Enter a reference price above to calculate distributions."
              : "Enter an amount or number of units to see the estimate."}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, tax }: { label: string; value: number; tax: number }) {
  return (
    <tr>
      <td className="py-2 pr-2 text-muted-foreground">{label}</td>
      <td className="py-2 tnum text-right">{formatINR(value)}</td>
      <td className="py-2 tnum text-right text-muted-foreground w-24">
        {tax > 0 ? `−${formatINR(tax)}` : "₹0.00"}
      </td>
    </tr>
  );
}
