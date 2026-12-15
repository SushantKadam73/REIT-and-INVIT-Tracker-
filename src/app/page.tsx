import Link from "next/link";
import {
  getAllTrustData,
  getCandidates,
  getTrustClassification,
} from "@/lib/data";
import { HomeTables } from "@/components/HomeTables";
import { computeDerivedMetrics } from "@/lib/metrics";
import { formatCr, formatDate } from "@/lib/format";

export default function HomePage() {
  const all = getAllTrustData();

  const rows = all.map((d) => ({
    data: d,
    metrics: computeDerivedMetrics(d),
  }));

  const reits = rows.filter((r) => r.data.trust.type === "REIT");
  const invits = rows.filter((r) => r.data.trust.type === "InvIT");

  const reitMeta = getTrustClassification("REIT");
  const invitMeta = getTrustClassification("InvIT");

  const pipelineCandidates = getCandidates("pipeline");
  const excludedCandidates = getCandidates("verified_excluded");

  // Data freshness & actual provenance from prices.json
  const asOfDates = all.map((d) => d.price?.asOf).filter(Boolean) as string[];
  const latestAsOf = asOfDates.sort().pop() || null;
  const priceSources = Array.from(
    new Set(all.map((d) => d.price?.source).filter(Boolean) as string[])
  );

  // Highlight NDRINVIT Dec 2026 IPO first in pipeline list
  const sortedPipeline = [...pipelineCandidates].sort((a, b) => {
    if (a.nseSymbol === "NDRINVIT") return -1;
    if (b.nseSymbol === "NDRINVIT") return 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Indian Public REITs &amp; InvITs
        </h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">
          Lot-1 retail-eligible trusts with component-level DPU splits, dated NAVs, and asset-class
          metrics.
        </p>
      </div>

      {/* Delayed-EOD price & regulatory disclosure banner */}
      <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 text-xs space-y-1.5">
        <div className="font-medium text-foreground">
          Delayed End-of-Day (EOD) Reference Snapshot ·{" "}
          {latestAsOf ? `Latest stored close: ${formatDate(latestAsOf)}` : "No stored EOD quotes"}
          {priceSources.length > 0 ? ` (${priceSources.join(", ")})` : ""}
        </div>
        <p className="text-muted-foreground leading-relaxed">
          No live or intraday exchange prices are displayed. Public redistribution of exchange quotes
          is restricted under Upstox API terms and NSE/BSE market-data tariffs; click{" "}
          <strong className="text-foreground">What-if / custom price</strong> below to test any
          reference price directly in your browser.
        </p>
      </div>

      {/* Plain-English retail callouts (REIT-11) */}
      <div className="grid sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-border bg-card p-3 space-y-1">
          <div className="font-semibold text-foreground">DPU ≠ corporate dividend</div>
          <p className="text-muted-foreground leading-relaxed">
            Distribution Per Unit splits into SPV interest, SPV dividend, return of capital (ROC),
            and trust-taxed income — each taxed differently. Check the{" "}
            <Link href="/tax/" className="underline text-foreground">
              Tax Simulator
            </Link>
            .
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3 space-y-1">
          <div className="font-semibold text-foreground">Dated NAV ≠ execution price</div>
          <p className="text-muted-foreground leading-relaxed">
            Published NAV is a periodic appraisal (SEBI Reg 21), not a daily redemption price.
            P/NAV discounts/premiums are suppressed when NAV is &gt;9 months old or undated.
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3 space-y-1">
          <div className="font-semibold text-foreground">Non-advisory &amp; asset separation</div>
          <p className="text-muted-foreground leading-relaxed">
            {reitMeta.shortLabel} REITs ({reitMeta.circularRef.split("/").pop()}) and{" "}
            {invitMeta.shortLabel} InvITs are separate asset classes. No trust is ranked &quot;#1
            overall&quot;.
          </p>
        </div>
      </div>

      <HomeTables reits={reits} invits={invits} />

      {/* Watchlist / IPO Pipeline (from candidates.json — never mixed into approved tables) */}
      {(sortedPipeline.length > 0 || excludedCandidates.length > 0) && (
        <section
          aria-labelledby="watchlist-heading"
          className="rounded-lg border border-border bg-card p-4 space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 id="watchlist-heading" className="text-base font-semibold">
                Watchlist &amp; IPO Pipeline
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Tracked separately from approved retail tables until NSE/BSE listing circulars
                confirm lot size 1 and public series (<code className="text-foreground">RR</code> /{" "}
                <code className="text-foreground">IV</code>).
              </p>
            </div>
            {excludedCandidates.length > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {excludedCandidates.length} large-lot private InvITs excluded from retail view
              </span>
            )}
          </div>

          {sortedPipeline.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {sortedPipeline.map((c) => {
                const isNdr = c.nseSymbol === "NDRINVIT";
                return (
                  <div
                    key={c.nseSymbol}
                    className={`rounded-md border p-3 text-xs space-y-1 ${
                      isNdr
                        ? "border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20"
                        : "border-border bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-foreground">
                        {c.name}{" "}
                        <span className="font-normal text-muted-foreground">({c.nseSymbol})</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          isNdr
                            ? "bg-blue-100 text-blue-800 dark:bg-blue-900/70 dark:text-blue-200"
                            : "bg-muted text-muted-foreground border border-border"
                        }`}
                      >
                        {isNdr ? "Active Public IPO · Dec 18–22, 2026" : "Pipeline"}
                      </span>
                    </div>
                    <div className="text-muted-foreground">
                      {c.type || "InvIT"}
                      {c.sector ? ` · ${c.sector}` : ""}
                      {c.issueSizeCr ? ` · Issue ${formatCr(c.issueSizeCr)}` : ""}
                      {c.ipoWindow ? ` · Window: ${c.ipoWindow}` : ""}
                    </div>
                    {(c.note || c.reason) && (
                      <p className="text-muted-foreground leading-relaxed">
                        {c.note || c.reason}
                      </p>
                    )}
                    {c.sourceUrl && (
                      <div>
                        <a
                          href={c.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 dark:text-blue-400 underline"
                        >
                          Source filing / notice
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {excludedCandidates.length > 0 && (
            <details className="text-xs text-muted-foreground pt-1">
              <summary className="cursor-pointer hover:text-foreground font-medium">
                View {excludedCandidates.length} excluded private / large-lot InvITs (₹25L+ min lot)
              </summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {excludedCandidates.map((c) => (
                  <span
                    key={c.nseSymbol}
                    className="px-2 py-0.5 rounded border border-border bg-muted/40 text-foreground/80"
                    title={c.note || c.reason || "Private large-lot InvIT"}
                  >
                    {c.nseSymbol}
                    {c.bseCode ? ` (${c.bseCode})` : ""}
                  </span>
                ))}
              </div>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
