import { getAllTrustData } from "@/lib/data";
import { computeDerivedMetrics, sortDistributionsChronological } from "@/lib/metrics";
import { TaxSimulator, type TaxTrustOption } from "@/components/TaxSimulator";

export const metadata = { title: "Tax Simulator (TY 2026-27) — REIT/InvIT Tracker" };

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

export default function TaxPage() {
  const options: TaxTrustOption[] = getAllTrustData().map((d) => {
    const m = computeDerivedMetrics(d);

    // Preserve exact 6-dp component sums from the active contiguous window so
    // units * perUnit avoids 4-dp rounding drift (e.g., ANANTAM 1,000u = ₹10,250.00 exact).
    let exact = null as null | {
      dpu: number;
      interest: number;
      dividend: number;
      directRent: number;
      roc: number;
      other: number;
    };
    if (m.ttmStatus !== "unavailable" && m.splitCompleteness === "complete" && m.periodsAvailable > 0) {
      const sorted = sortDistributionsChronological(d.distributions, "asc");
      const win = sorted.slice(-m.periodsAvailable);
      const scale = m.ttmStatus === "annualised" ? 4 / m.periodsAvailable : 1;
      exact = {
        dpu: round6(win.reduce((s, r) => s + r.totalDPU, 0) * scale),
        interest: round6(win.reduce((s, r) => s + (r.interest ?? 0), 0) * scale),
        dividend: round6(win.reduce((s, r) => s + (r.dividend ?? 0), 0) * scale),
        directRent: round6(win.reduce((s, r) => s + (r.directRent ?? 0), 0) * scale),
        roc: round6(win.reduce((s, r) => s + (r.returnOfCapital ?? 0), 0) * scale),
        other: round6(win.reduce((s, r) => s + (r.other ?? 0), 0) * scale),
      };
    }

    return {
      symbol: d.trust.nseSymbol,
      name: d.trust.name,
      type: d.trust.type,
      price: d.price?.price ?? null,
      ttmStatus: m.ttmStatus,
      periodsAvailable: m.periodsAvailable,
      splitCompleteness: m.splitCompleteness,
      ttmDpu: m.ttmStatus === "complete" && exact ? exact.dpu : m.ttmDpu,
      ttmInterest: m.ttmStatus === "complete" && exact ? exact.interest : m.ttmInterest,
      ttmDividend: m.ttmStatus === "complete" && exact ? exact.dividend : m.ttmDividend,
      ttmDirectRent: m.ttmStatus === "complete" && exact ? exact.directRent : m.ttmDirectRent,
      ttmRoc: m.ttmStatus === "complete" && exact ? exact.roc : m.ttmRoc,
      ttmOther: m.ttmStatus === "complete" && exact ? exact.other : m.ttmOther,
      annualisedDpu: m.ttmStatus === "annualised" && exact ? exact.dpu : m.annualisedDpu,
      annualisedInterest: m.ttmStatus === "annualised" && exact ? exact.interest : m.annualisedInterest,
      annualisedDividend: m.ttmStatus === "annualised" && exact ? exact.dividend : m.annualisedDividend,
      annualisedDirectRent: m.ttmStatus === "annualised" && exact ? exact.directRent : m.annualisedDirectRent,
      annualisedRoc: m.ttmStatus === "annualised" && exact ? exact.roc : m.annualisedRoc,
      annualisedOther: m.ttmStatus === "annualised" && exact ? exact.other : m.annualisedOther,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Tax simulator (TY 2026-27)
        </h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">
          Distribution &amp; capital-gains rules under the Income-tax Act, 2025, TOLA 2026, and
          CBDT Notification No. 157/2026 (30 Nov 2026). Educational only — not tax advice.
        </p>
      </div>

      <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/30 p-4 text-xs sm:text-sm space-y-1.5 leading-relaxed">
        <div>
          <strong>TY 2026-27 Plain-English Summary:</strong>{" "}
          <strong>Interest</strong> and <strong>Direct REIT Rent</strong> (Sch V Sl. 3 &amp; 4) are
          taxed at your income-tax slab (10% resident TDS u/s 393(1)). Under{" "}
          <strong>TOLA 2026</strong> and <strong>CBDT Notification 157/2026</strong> (eff. 30 Nov
          2026), <strong>SPV dividends</strong> are <strong>tax-exempt</strong> (s.11 + Sch V Sl.
          5) with <strong>0% resident TDS</strong> (irrespective of SPV s.200 election), and
          trust-taxed <strong>Other</strong> income is <strong>exempt</strong> u/s 223(2).
        </div>
        <div className="text-muted-foreground">
          <strong>Return of Capital (ROC)</strong> is not taxed on receipt — it reduces your cost of
          acquisition u/s 72(4) (increasing realized gain on sale; cumulative ROC above original trust
          issue price is taxable u/s 92(2)(k)). Listed units held &gt;12 months attract 12.5% LTCG
          u/s 198(2)(a) above a shared ₹1.25 lakh exemption; ≤12 months attract 20% STCG u/s 196(1)
          (+ surcharge &amp; 4% HEC; s.156 rebate does not apply).
        </div>
      </div>

      <TaxSimulator options={options} />
    </div>
  );
}
