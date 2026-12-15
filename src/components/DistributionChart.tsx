"use client";

import type { Distribution } from "@/lib/types";
import { formatINR } from "@/lib/format";
import { isQuarterSplitComplete, sortDistributionsChronological } from "@/lib/metrics";

const COLORS = {
  interest: "fill-blue-500",
  dividend: "fill-green-500",
  directRent: "fill-indigo-500",
  roc: "fill-amber-500",
  other: "fill-slate-400",
  unknown: "fill-slate-300 dark:fill-slate-600",
};

/**
 * Stacked-by-component DPU bar chart in pure SVG, strictly sorted chronologically (oldest -> newest).
 * Quarters without a complete published split never guess missing components as ₹0.
 */
export function DistributionChart({ distributions }: { distributions: Distribution[] }) {
  const sorted = sortDistributionsChronological(distributions, "asc").slice(-8);
  if (sorted.length === 0) return null;

  const hasDirectRent = sorted.some((d) => (d.directRent ?? 0) > 0);

  const W = 800;
  const H = 210;
  const PADB = 26;
  const PADT = 18;
  const barW = Math.min(58, (W / sorted.length) * 0.58);
  const maxDpu = Math.max(...sorted.map((d) => d.totalDPU), 0.01);

  const y = (v: number) => H - PADB - (Math.max(0, v) / maxDpu) * (H - PADB - PADT);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 sm:h-52" role="img" aria-label="Quarterly DPU by tax component">
        {sorted.map((d, i) => {
          const cx = (i + 0.5) * (W / sorted.length);
          const x = cx - barW / 2;
          const anyKnown =
            d.interest != null ||
            d.dividend != null ||
            d.directRent != null ||
            d.returnOfCapital != null ||
            d.other != null;
          const complete = isQuarterSplitComplete(d);

          if (!anyKnown) {
            const topY = y(d.totalDPU);
            return (
              <g key={`${d.quarter}-${i}`}>
                <rect
                  x={x}
                  y={topY}
                  width={barW}
                  height={Math.max(1, H - PADB - topY)}
                  className={COLORS.unknown}
                  rx={2}
                >
                  <title>{`${d.quarter}: ${formatINR(d.totalDPU)} (component split not published)`}</title>
                </rect>
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="9.5" className="fill-muted-foreground">
                  {d.quarter}
                </text>
                <text x={cx} y={topY - 4} textAnchor="middle" fontSize="9.5" className="fill-foreground tnum">
                  {d.totalDPU.toFixed(2)}
                </text>
              </g>
            );
          }

          const knownParts = [
            { v: d.interest ?? 0, c: COLORS.interest, label: "Interest" },
            { v: d.dividend ?? 0, c: COLORS.dividend, label: "Dividend" },
            { v: d.directRent ?? 0, c: COLORS.directRent, label: "Direct rent" },
            { v: d.returnOfCapital ?? 0, c: COLORS.roc, label: "Return of capital" },
            { v: d.other ?? 0, c: COLORS.other, label: "Other" },
          ].filter((p) => p.v > 0);

          const knownSum = knownParts.reduce((s, p) => s + p.v, 0);
          const unattributed = !complete && d.totalDPU > knownSum + 0.01 ? d.totalDPU - knownSum : 0;

          const parts =
            unattributed > 0
              ? [
                  ...knownParts,
                  {
                    v: unattributed,
                    c: COLORS.unknown,
                    label: "Unclassified / missing split",
                  },
                ]
              : knownParts;

          let acc = 0;
          const topY = y(Math.max(d.totalDPU, acc));
          return (
            <g key={`${d.quarter}-${i}`}>
              {parts.map((p, j) => {
                const y0 = y(acc + p.v);
                const h = Math.max(0.5, y(acc) - y0);
                acc += p.v;
                return (
                  <rect key={j} x={x} y={y0} width={barW} height={h} className={p.c}>
                    <title>{`${d.quarter} ${p.label}: ${formatINR(p.v)}`}</title>
                  </rect>
                );
              })}
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="9.5" className="fill-muted-foreground">
                {d.quarter}
              </text>
              <text x={cx} y={topY - 4} textAnchor="middle" fontSize="9.5" className="fill-foreground tnum">
                {d.totalDPU.toFixed(2)}
                {!complete ? "*" : ""}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground mt-2">
        <Legend className={COLORS.interest} label="Interest (slab tax)" />
        <Legend className={COLORS.dividend} label="SPV Dividend (exempt TOLA 2026)" />
        {hasDirectRent && <Legend className={COLORS.directRent} label="Direct Rent (slab tax)" />}
        <Legend className={COLORS.roc} label="Return of capital (basis cut)" />
        <Legend className={COLORS.other} label="Other (trust-taxed, exempt)" />
        <Legend className={COLORS.unknown} label="Split missing / partial*" />
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="10" height="10" aria-hidden="true">
        <rect width="10" height="10" rx="2" className={className} />
      </svg>
      {label}
    </span>
  );
}
