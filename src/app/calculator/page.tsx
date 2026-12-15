import { getAllTrustData } from "@/lib/data";
import { computeDerivedMetrics } from "@/lib/metrics";
import { Calculator, type CalculatorOption } from "@/components/Calculator";

export const metadata = { title: "Income Calculator — REIT/InvIT Tracker" };

export default function CalculatorPage() {
  const options: CalculatorOption[] = getAllTrustData().map((d) => {
    const m = computeDerivedMetrics(d);
    return {
      symbol: d.trust.nseSymbol,
      name: d.trust.name,
      type: d.trust.type,
      price: d.price?.price ?? null,
      priceDate: d.price?.asOf ?? null,
      navPerUnit: d.fundamentals?.navPerUnit ?? null,
      ttmStatus: m.ttmStatus,
      periodsAvailable: m.periodsAvailable,
      splitCompleteness: m.splitCompleteness,
      ttmDpu: m.ttmDpu,
      recurringDpu: m.recurringDpu,
      ttmInterest: m.ttmInterest,
      ttmDividend: m.ttmDividend,
      ttmDirectRent: m.ttmDirectRent,
      ttmRoc: m.ttmRoc,
      ttmOther: m.ttmOther,
      annualisedDpu: m.annualisedDpu,
      annualisedRecurringDpu: m.annualisedRecurringDpu,
      annualisedInterest: m.annualisedInterest,
      annualisedDividend: m.annualisedDividend,
      annualisedDirectRent: m.annualisedDirectRent,
      annualisedRoc: m.annualisedRoc,
      annualisedOther: m.annualisedOther,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Income calculator</h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">
          Estimate annual cash distributions and TY 2026-27 post-tax cash (ITA 2025 + TOLA 2026 +
          CBDT Notification 157/2026). Based on trailing distributions — not a forecast.
        </p>
      </div>
      <Calculator options={options} />
    </div>
  );
}
