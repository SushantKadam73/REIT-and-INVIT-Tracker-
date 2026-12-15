"use client";

import { useMemo, useState } from "react";
import type { TrustData } from "@/lib/types";
import { computeDerivedMetrics } from "@/lib/metrics";
import { formatINR, formatPct, formatPctPlain, formatDate } from "@/lib/format";
import { NavStatusPill, TtmStatusPill } from "./TrustBadges";

export function TrustWhatIfPanel({ data }: { data: TrustData }) {
  const defaultPrice = data.price?.price != null ? data.price.price.toFixed(2) : "";
  const [priceInput, setPriceInput] = useState(defaultPrice);

  const parsedPrice = useMemo(() => {
    const n = parseFloat(priceInput);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [priceInput]);

  const metrics = useMemo(
    () => computeDerivedMetrics(data, { customPrice: parsedPrice }),
    [data, parsedPrice]
  );

  const isCustom =
    parsedPrice != null &&
    (data.price?.price == null || Math.abs(parsedPrice - data.price.price) > 0.005);

  const primaryDpu =
    metrics.ttmStatus === "complete"
      ? metrics.ttmDpu
      : metrics.ttmStatus === "annualised"
      ? metrics.annualisedDpu
      : null;
  const primaryYield =
    metrics.ttmStatus === "complete"
      ? metrics.ttmYield
      : metrics.ttmStatus === "annualised"
      ? metrics.annualisedYield
      : null;
  const recYield =
    metrics.ttmStatus === "complete"
      ? metrics.recurringYield
      : metrics.ttmStatus === "annualised"
      ? metrics.annualisedRecurringYield
      : null;

  return (
    <section
      aria-labelledby="what-if-heading"
      className="rounded-lg border border-border bg-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="what-if-heading" className="text-sm font-semibold">
            What-if price simulator (browser-only)
          </h2>
          <p className="text-xs text-muted-foreground">
            Test any entry or reference price to recompute yield and P/NAV locally.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label htmlFor="what-if-price-input" className="text-xs text-muted-foreground">
            Price (₹/unit):
          </label>
          <input
            id="what-if-price-input"
            type="number"
            step="0.01"
            min="0"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            placeholder="Enter ₹ price"
            className="w-28 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm tnum focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
          />
          {data.price?.price != null && (
            <button
              type="button"
              onClick={() => setPriceInput(data.price!.price!.toFixed(2))}
              className="px-2.5 py-1.5 rounded-md border border-border text-xs text-muted-foreground hover:text-foreground"
            >
              Reset EOD ({formatINR(data.price.price)})
            </button>
          )}
          {data.fundamentals?.navPerUnit != null && (
            <button
              type="button"
              onClick={() => setPriceInput(data.fundamentals!.navPerUnit!.toFixed(2))}
              className="px-2.5 py-1.5 rounded-md border border-border text-xs text-muted-foreground hover:text-foreground"
            >
              At NAV ({formatINR(data.fundamentals.navPerUnit)})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div className="rounded-md bg-muted/40 p-3">
          <div className="text-xs text-muted-foreground flex items-center justify-between gap-1">
            <span>{metrics.ttmStatus === "annualised" ? "Annualised Yield" : "TTM Yield"}</span>
            <TtmStatusPill status={metrics.ttmStatus} periodsAvailable={metrics.periodsAvailable} />
          </div>
          <div className="text-lg font-bold tnum mt-1">{formatPctPlain(primaryYield)}</div>
          <div className="text-[11px] text-muted-foreground">
            {primaryDpu != null ? `${formatINR(primaryDpu)}/u` : "No recent DPU"}
            {isCustom ? " @ custom price" : ""}
          </div>
        </div>

        <div className="rounded-md bg-muted/40 p-3">
          <div className="text-xs text-muted-foreground">Recurring Yield (excl. ROC)</div>
          <div className="text-lg font-bold tnum mt-1">
            {recYield != null
              ? formatPctPlain(recYield)
              : metrics.ttmStatus !== "unavailable" && metrics.splitCompleteness !== "complete"
              ? "Split incomplete"
              : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {metrics.rocSharePct != null
              ? `ROC share: ${metrics.rocSharePct.toFixed(0)}%`
              : "Missing ROC never coerced to ₹0"}
          </div>
        </div>

        <div className="rounded-md bg-muted/40 p-3">
          <div className="text-xs text-muted-foreground flex items-center justify-between gap-1">
            <span>P/NAV vs Published NAV</span>
            <NavStatusPill
              navStatus={metrics.navStatus}
              navAgeMonths={metrics.navAgeMonths}
              hasNav={data.fundamentals?.navPerUnit != null}
            />
          </div>
          <div className="text-lg font-bold tnum mt-1">
            {metrics.navPremiumSuppressed ? "Suppressed" : formatPct(metrics.navPremiumPct)}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {data.fundamentals?.navPerUnit != null
              ? `NAV ${formatINR(data.fundamentals.navPerUnit)} (${formatDate(data.fundamentals.navDate)})`
              : "NAV not published"}
          </div>
        </div>

        <div className="rounded-md bg-muted/40 p-3">
          <div className="text-xs text-muted-foreground">Est. Gross Cash / ₹1L</div>
          <div className="text-lg font-bold tnum mt-1">
            {parsedPrice != null && primaryDpu != null
              ? formatINR((100_000 / parsedPrice) * primaryDpu)
              : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {parsedPrice != null ? `~${Math.floor(100_000 / parsedPrice)} units @ ${formatINR(parsedPrice)}` : "Enter a valid price"}
          </div>
        </div>
      </div>
    </section>
  );
}
