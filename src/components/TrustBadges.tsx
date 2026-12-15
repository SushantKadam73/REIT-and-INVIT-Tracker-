import type { NavStatus, RevenueMix, SplitCompleteness, TrustType, TtmStatus } from "@/lib/types";

export function ClassificationBadge({ type }: { type: TrustType }) {
  if (type === "REIT") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 whitespace-nowrap"
        title="SEBI Nov 28, 2025 Circular (eff. 1 Jan 2026): Reclassified REITs as equity-related instruments for Mutual Funds & SIFs; eligible for equity indices from 1 Jul 2026."
      >
        Equity-Related
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border border-teal-200 dark:border-teal-800/70 whitespace-nowrap"
      title="SEBI InvIT Master Circular: InvITs remain Hybrid instruments (not included in the Nov 2025 REIT equity-related reclassification)."
    >
      Hybrid
    </span>
  );
}

export function TtmStatusPill({
  status,
  periodsAvailable,
}: {
  status: TtmStatus;
  periodsAvailable: number;
}) {
  if (status === "complete") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-100 text-green-800 dark:bg-green-950/70 dark:text-green-300 border border-green-200 dark:border-green-800/70 whitespace-nowrap"
        title="4 contiguous trailing quarters ending within 180 days"
      >
        4/4 TTM
      </span>
    );
  }
  if (status === "annualised") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 whitespace-nowrap"
        title={`Only ${periodsAvailable} of 4 contiguous quarters available — scaled ×4/${periodsAvailable}. Not full 4Q TTM.`}
      >
        Annualised {periodsAvailable}/4
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border whitespace-nowrap"
      title="Fewer than 1 recent quarter or missing contiguous distribution history"
    >
      No TTM
    </span>
  );
}

export function SplitCompletenessPill({
  splitCompleteness,
  splitCoverage,
}: {
  splitCompleteness: SplitCompleteness;
  splitCoverage: number;
}) {
  if (splitCompleteness === "complete") return null;
  if (splitCompleteness === "partial") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 whitespace-nowrap"
        title={`Partial component split (${Math.round(splitCoverage * 100)}% of active quarters complete). Unknown components are not coerced to ₹0.`}
      >
        Partial split
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border whitespace-nowrap"
      title="Component split not published — recurring yield suppressed"
    >
      No split
    </span>
  );
}

export function NavStatusPill({
  navStatus,
  navAgeMonths,
  hasNav,
}: {
  navStatus: NavStatus | null;
  navAgeMonths: number | null;
  hasNav: boolean;
}) {
  if (!hasNav) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border whitespace-nowrap">
        No NAV
      </span>
    );
  }
  if (navStatus === "fresh") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-100 text-green-800 dark:bg-green-950/70 dark:text-green-300 border border-green-200 dark:border-green-800/70 whitespace-nowrap"
        title={navAgeMonths != null ? `NAV valuation age: ~${navAgeMonths.toFixed(1)} months (≤6m fresh)` : "Fresh NAV (≤6m)"}
      >
        Fresh ≤6m
      </span>
    );
  }
  if (navStatus === "aging") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 whitespace-nowrap"
        title={navAgeMonths != null ? `NAV valuation age: ~${navAgeMonths.toFixed(1)} months (6–9m aging)` : "Aging NAV (6–9m)"}
      >
        Aging 6–9m
      </span>
    );
  }
  if (navStatus === "stale") {
    return (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300 border border-red-200 dark:border-red-800/70 whitespace-nowrap"
        title={navAgeMonths != null ? `NAV valuation age: ~${navAgeMonths.toFixed(1)} months (>9m stale — P/NAV discount/premium suppressed)` : "Stale NAV (>9m) — P/NAV suppressed"}
      >
        Stale &gt;9m
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300 border border-red-200 dark:border-red-800/70 whitespace-nowrap"
      title="NAV lacks a valid valuation date — P/NAV suppressed"
    >
      Undated NAV
    </span>
  );
}

export function formatRevenueMix(mix: RevenueMix | string | null | undefined): string {
  if (!mix) return "—";
  if (typeof mix === "string") return mix.trim() || "—";
  if (mix.summary && mix.summary.trim()) return mix.summary.trim();

  const parts: string[] = [];
  if (mix.tollPct != null) parts.push(`Toll ${Math.round(mix.tollPct)}%`);
  if (mix.annuityHamPct != null) parts.push(`HAM/Ann ${Math.round(mix.annuityHamPct)}%`);
  if (mix.transmissionPct != null) parts.push(`Trans ${Math.round(mix.transmissionPct)}%`);
  if (mix.officePct != null) parts.push(`Office ${Math.round(mix.officePct)}%`);
  if (mix.retailPct != null) parts.push(`Retail ${Math.round(mix.retailPct)}%`);
  if (mix.solarOtherPct != null) parts.push(`Solar/Other ${Math.round(mix.solarOtherPct)}%`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}
