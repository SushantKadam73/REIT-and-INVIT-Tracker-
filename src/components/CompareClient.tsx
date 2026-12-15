"use client";

import { useState } from "react";
import Link from "next/link";
import {
  formatINR,
  formatCr,
  formatPct,
  formatPctPlain,
  formatDate,
  formatCoverage,
} from "@/lib/format";
import type {
  DerivedMetrics,
  Fundamentals,
  ScorecardResult,
  TrustType,
} from "@/lib/types";
import {
  ClassificationBadge,
  NavStatusPill,
  TtmStatusPill,
  formatRevenueMix,
} from "./TrustBadges";

export interface CompareRow {
  isin: string;
  symbol: string;
  name: string;
  type: TrustType;
  sector: string;
  isRoadInvit: boolean;
  price: number | null;
  priceDate: string | null;
  metrics: DerivedMetrics;
  scores: ScorecardResult;
  fundamentals: Fundamentals | null;
  dpuQuarters: number;
}

export function CompareClient({ rows }: { rows: CompareRow[] }) {
  const [type, setType] = useState<TrustType>("REIT");
  const [selected, setSelected] = useState<string[]>([]);

  const pool = rows.filter((r) => r.type === type);
  const chosen = pool.filter((r) => selected.includes(r.isin));

  const toggle = (isin: string) => {
    setSelected((s) =>
      s.includes(isin) ? s.filter((x) => x !== isin) : s.length < 4 ? [...s, isin] : s
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex gap-2 items-center flex-wrap">
        <div className="flex gap-1.5">
          {(["REIT", "InvIT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(t);
                setSelected([]);
              }}
              className={`px-3 py-1.5 rounded-md text-sm font-medium ${
                type === t ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
              }`}
            >
              {t}s
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {pool.map((r) => (
            <button
              key={r.isin}
              type="button"
              onClick={() => toggle(r.isin)}
              className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                selected.includes(r.isin)
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {r.symbol}
            </button>
          ))}
        </div>
      </div>

      {chosen.length >= 2 ? (
        <>
          {/* Metric table */}
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/60 text-left border-b border-border">
                  <th className="px-3 py-2.5 font-medium text-muted-foreground">Metric</th>
                  {chosen.map((r) => (
                    <th key={r.isin} className="px-3 py-2.5 font-medium">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{r.symbol}</span>
                        <ClassificationBadge type={r.type} />
                      </div>
                      <div className="text-[10px] font-normal text-muted-foreground mt-0.5">
                        {r.sector}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <MetricRow
                  label="Price (Delayed EOD)"
                  values={chosen.map((r) =>
                    r.price != null
                      ? `${formatINR(r.price)}${r.priceDate ? ` (${formatDate(r.priceDate)})` : ""}`
                      : "—"
                  )}
                />
                <MetricRow label="Market Cap" values={chosen.map((r) => formatCr(r.fundamentals?.marketCapCr))} />
                <tr>
                  <td className="px-3 py-2.5 text-muted-foreground">TTM Window Status</td>
                  {chosen.map((r) => (
                    <td key={r.isin} className="px-3 py-2.5">
                      <TtmStatusPill
                        status={r.metrics.ttmStatus}
                        periodsAvailable={r.metrics.periodsAvailable}
                      />
                    </td>
                  ))}
                </tr>
                <MetricRow
                  label="TTM / Annualised Yield"
                  values={chosen.map((r) =>
                    formatPctPlain(
                      r.metrics.ttmStatus === "complete"
                        ? r.metrics.ttmYield
                        : r.metrics.annualisedYield
                    )
                  )}
                  best={bestIdx(
                    chosen.map((r) =>
                      r.metrics.ttmStatus === "complete"
                        ? r.metrics.ttmYield
                        : r.metrics.annualisedYield
                    ),
                    true
                  )}
                />
                <MetricRow
                  label="Recurring Yield (excl. ROC)"
                  values={chosen.map((r) => {
                    const v =
                      r.metrics.ttmStatus === "complete"
                        ? r.metrics.recurringYield
                        : r.metrics.annualisedRecurringYield;
                    return v != null
                      ? formatPctPlain(v)
                      : r.metrics.splitCompleteness !== "complete" &&
                        r.metrics.ttmStatus !== "unavailable"
                      ? "Split incomplete"
                      : "—";
                  })}
                  best={bestIdx(
                    chosen.map((r) =>
                      r.metrics.ttmStatus === "complete"
                        ? r.metrics.recurringYield
                        : r.metrics.annualisedRecurringYield
                    ),
                    true
                  )}
                />
                <MetricRow
                  label="TTM / Ann. DPU per unit"
                  values={chosen.map((r) =>
                    formatINR(
                      r.metrics.ttmStatus === "complete"
                        ? r.metrics.ttmDpu
                        : r.metrics.annualisedDpu
                    )
                  )}
                />
                <MetricRow
                  label="Known ROC share"
                  values={chosen.map((r) =>
                    r.metrics.rocKnownSharePct != null
                      ? `${r.metrics.rocKnownSharePct.toFixed(0)}%`
                      : "—"
                  )}
                  best={bestIdx(
                    chosen.map((r) => r.metrics.rocKnownSharePct),
                    false
                  )}
                />
                <MetricRow
                  label="vs NAV"
                  values={chosen.map((r) =>
                    r.metrics.navPremiumSuppressed
                      ? "Suppressed (>9m)"
                      : formatPct(r.metrics.navPremiumPct)
                  )}
                  best={bestIdx(
                    chosen.map((r) => r.metrics.navPremiumPct),
                    false
                  )}
                />
                <tr>
                  <td className="px-3 py-2.5 text-muted-foreground">NAV Freshness</td>
                  {chosen.map((r) => (
                    <td key={r.isin} className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <NavStatusPill
                          navStatus={r.metrics.navStatus}
                          navAgeMonths={r.metrics.navAgeMonths}
                          hasNav={r.fundamentals?.navPerUnit != null}
                        />
                        {r.fundamentals?.navDate && (
                          <span className="text-[11px] text-muted-foreground">
                            {formatDate(r.fundamentals.navDate)}
                          </span>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
                <MetricRow
                  label="LTV"
                  values={chosen.map((r) =>
                    r.fundamentals?.ltv != null ? `${r.fundamentals.ltv.toFixed(1)}%` : "—"
                  )}
                  best={bestIdx(
                    chosen.map((r) => r.fundamentals?.ltv ?? null),
                    false
                  )}
                />

                {type === "REIT" ? (
                  <>
                    <MetricRow
                      label="Committed Occupancy"
                      values={chosen.map((r) =>
                        r.fundamentals?.occupancy != null
                          ? `${r.fundamentals.occupancy.toFixed(1)}%`
                          : "—"
                      )}
                      best={bestIdx(
                        chosen.map((r) => r.fundamentals?.occupancy ?? null),
                        true
                      )}
                    />
                    <MetricRow
                      label="WALE"
                      values={chosen.map((r) =>
                        r.fundamentals?.waleYears != null
                          ? `${r.fundamentals.waleYears.toFixed(1)} yrs`
                          : "—"
                      )}
                      best={bestIdx(
                        chosen.map((r) => r.fundamentals?.waleYears ?? null),
                        true
                      )}
                    />
                    <MetricRow
                      label="In-place rent"
                      values={chosen.map((r) =>
                        r.fundamentals?.inPlaceRentPsf != null
                          ? `${formatINR(r.fundamentals.inPlaceRentPsf, { decimals: 0 })} psf`
                          : "—"
                      )}
                    />
                  </>
                ) : (
                  <>
                    <MetricRow
                      label="Residual Concession Life"
                      values={chosen.map((r) =>
                        r.fundamentals?.concessionLifeYears != null
                          ? `${r.fundamentals.concessionLifeYears.toFixed(1)} yrs`
                          : "—"
                      )}
                      best={bestIdx(
                        chosen.map((r) => r.fundamentals?.concessionLifeYears ?? null),
                        true
                      )}
                    />
                    <MetricRow
                      label="Revenue Mix"
                      values={chosen.map((r) => formatRevenueMix(r.fundamentals?.revenueMix))}
                    />
                    <MetricRow
                      label="Reported NDCF Coverage"
                      values={chosen.map((r) => formatCoverage(r.metrics.ndcfCoverage))}
                    />
                    <MetricRow
                      label="Ex-MM NDCF Coverage"
                      values={chosen.map((r) => {
                        const cov = r.isRoadInvit
                          ? r.metrics.exMmCoverage
                          : r.metrics.exMmCoverage ?? r.metrics.ndcfCoverage;
                        return cov != null
                          ? `${formatCoverage(cov)}${r.metrics.coverageAdjustedByMm ? " (ex-MM)" : ""}`
                          : "—";
                      })}
                      best={bestIdx(
                        chosen.map((r) =>
                          r.isRoadInvit
                            ? r.metrics.exMmCoverage
                            : r.metrics.exMmCoverage ?? r.metrics.ndcfCoverage
                        ),
                        true
                      )}
                    />
                  </>
                )}

                <MetricRow label="Quarters of DPU data" values={chosen.map((r) => String(r.dpuQuarters))} />
              </tbody>
            </table>
          </div>

          {/* Scorecards */}
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/60 text-left border-b border-border">
                  <th className="px-3 py-2.5 font-medium text-muted-foreground">
                    Profile score (0–100)
                  </th>
                  {chosen.map((r) => (
                    <th key={r.isin} className="px-3 py-2.5 font-medium">
                      {r.symbol}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(["income", "value", "safety", "growth"] as const).map((k) => (
                  <tr key={k}>
                    <td className="px-3 py-2.5 capitalize text-muted-foreground">{k}</td>
                    {chosen.map((r) => {
                      const v = r.scores[k];
                      const missing = r.scores.missingInputs[k];
                      const insufficient = r.scores.status[k] === "insufficient" || v == null;
                      return (
                        <td key={r.isin} className="px-3 py-2.5">
                          {insufficient ? (
                            <span
                              className="text-xs text-muted-foreground"
                              title={missing.length ? `Missing: ${missing.join(", ")}` : undefined}
                            >
                              Insufficient data
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    v >= 67 ? "bg-green-500" : v >= 34 ? "bg-amber-500" : "bg-red-500"
                                  }`}
                                  style={{ width: `${Math.round(v)}%` }}
                                />
                              </div>
                              <span className="tnum text-xs">{Math.round(v)}</span>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-muted-foreground leading-relaxed">
            Green cells mark the best value in each row within this selection. Road InvITs are
            compared on Ex-MM NDCF Coverage per SEBI&apos;s 14 Aug 2026 circular. Exact scorecard
            weights &amp; formulas are published on the{" "}
            <Link href="/methodology/" className="underline text-foreground">
              methodology page
            </Link>
            . Relative educational profiles only — not buy/sell advice.
          </p>
        </>
      ) : (
        <div className="rounded-lg border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
          Select at least 2 {type}s above to compare (up to 4).
        </div>
      )}
    </div>
  );
}

function MetricRow({
  label,
  values,
  best,
}: {
  label: string;
  values: string[];
  best?: number | null;
}) {
  return (
    <tr>
      <td className="px-3 py-2.5 text-muted-foreground">{label}</td>
      {values.map((v, i) => (
        <td
          key={i}
          className={`px-3 py-2.5 tnum ${
            best === i ? "text-green-600 dark:text-green-400 font-semibold" : ""
          }`}
        >
          {v}
        </td>
      ))}
    </tr>
  );
}

function bestIdx(values: (number | null)[], higherBetter: boolean): number | null {
  let best: number | null = null;
  let bestV: number | null = null;
  values.forEach((v, i) => {
    if (v == null) return;
    if (bestV == null || (higherBetter ? v > bestV : v < bestV)) {
      bestV = v;
      best = i;
    }
  });
  return best;
}
