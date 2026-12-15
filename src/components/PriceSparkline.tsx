"use client";

import type { NavStatus, PricePoint } from "@/lib/types";
import { formatINR, formatDate } from "@/lib/format";

/**
 * Lightweight SVG sparkline — no chart library.
 * Shows the EOD close line, plus a dated dashed NAV reference line when available.
 */
export function PriceSparkline({
  data,
  nav,
  navDate,
  navStatus,
}: {
  data: PricePoint[];
  nav: number | null;
  navDate?: string | null;
  navStatus?: NavStatus | null;
}) {
  if (data.length < 2) {
    return (
      <div className="h-40 flex items-center justify-center text-sm text-muted-foreground">
        Not enough EOD price history yet.
      </div>
    );
  }

  const W = 800;
  const H = 172;
  const PAD_X = 10;
  const PAD_TOP = 26;
  const PAD_BOTTOM = 12;

  const prices = data.map((d) => d.c);
  const min = Math.min(...prices, nav ?? Infinity);
  const max = Math.max(...prices, nav ?? -Infinity);
  const range = max - min || 1;

  const x = (i: number) => PAD_X + (i / (data.length - 1)) * (W - 2 * PAD_X);
  const y = (v: number) => H - PAD_BOTTOM - ((v - min) / range) * (H - PAD_TOP - PAD_BOTTOM);

  const path = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.c).toFixed(1)}`).join(" ");

  const first = data[0];
  const last = data[data.length - 1];
  const up = last.c >= first.c;

  const navLabel =
    nav != null
      ? `NAV ${formatINR(nav)}${navDate ? ` (${formatDate(navDate)})` : ""}${
          navStatus === "stale" ? " · Stale >9m" : navStatus === "aging" ? " · Aging 6–9m" : ""
        }`
      : null;

  const navY = nav != null ? y(nav) : 0;
  const navLabelY = navY >= 20 ? navY - 6 : navY + 14;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44" role="img" aria-label="Price chart">
        {nav != null && (
          <>
            <line
              x1={PAD_X}
              x2={W - PAD_X}
              y1={navY}
              y2={navY}
              stroke="currentColor"
              strokeDasharray="4 4"
              className={navStatus === "stale" ? "text-red-500/70" : "text-amber-500"}
              strokeWidth="1"
            />
            <text
              x={W - PAD_X}
              y={navLabelY}
              textAnchor="end"
              fontSize="10.5"
              fontWeight="500"
              strokeWidth="4"
              strokeLinejoin="round"
              style={{ paintOrder: "stroke", stroke: "hsl(var(--card))" }}
              className={navStatus === "stale" ? "fill-red-500" : "fill-amber-600 dark:fill-amber-400"}
            >
              {navLabel}
            </text>
          </>
        )}
        <path
          d={path}
          fill="none"
          strokeWidth="1.75"
          className={up ? "stroke-green-600 dark:stroke-green-400" : "stroke-red-500 dark:stroke-red-400"}
        />
      </svg>
      <div className="flex justify-between text-[11px] text-muted-foreground mt-1 gap-2 flex-wrap">
        <span>{formatDate(first.d)}</span>
        <span className="tnum">
          {formatINR(first.c)} → {formatINR(last.c)}
        </span>
        <span>{formatDate(last.d)}</span>
      </div>
    </div>
  );
}
