import { getAllTrustData } from "@/lib/data";
import { computeDerivedMetrics } from "@/lib/metrics";
import { Portfolio, type PortfolioOption } from "@/components/Portfolio";

export const metadata = { title: "Portfolio Cash-Flow Simulator — REIT/InvIT Tracker" };

export default function PortfolioPage() {
  const options: PortfolioOption[] = getAllTrustData().map((d) => {
    const m = computeDerivedMetrics(d);
    return {
      isin: d.trust.isin,
      symbol: d.trust.nseSymbol,
      name: d.trust.name,
      type: d.trust.type,
      sector: d.trust.sector,
      price: d.price?.price ?? null,
      priceDate: d.price?.asOf ?? null,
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
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Hypothetical portfolio cash-flow simulator
        </h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">
          Model projected annual &amp; quarterly distribution cash flows and TY 2026-27 post-tax
          income. Strictly client-side (<code className="text-foreground">localStorage</code>) — no
          broker sync, no P&amp;L return tracking, no server storage.
        </p>
      </div>
      <Portfolio options={options} />
    </div>
  );
}
