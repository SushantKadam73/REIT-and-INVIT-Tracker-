"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { TrustData, DerivedMetrics, TrustType } from "@/lib/types";
import { computeDerivedMetrics, isRoadInvitTrust } from "@/lib/metrics";
import {
  formatINR,
  formatCr,
  formatPct,
  formatPctPlain,
  formatDate,
  formatCoverage,
} from "@/lib/format";
import {
  ClassificationBadge,
  TtmStatusPill,
  SplitCompletenessPill,
  NavStatusPill,
  formatRevenueMix,
} from "./TrustBadges";

export interface HomeTrustRow {
  data: TrustData;
  metrics: DerivedMetrics;
}

type SortKey =
  | "name"
  | "price"
  | "change1d"
  | "mcap"
  | "yield"
  | "recurringYield"
  | "navPrem"
  | "ltv"
  | "occ"
  | "wale"
  | "concession"
  | "exMmCov";

interface ColumnDef {
  key: SortKey;
  label: string;
  hint?: string;
  sortable?: boolean;
}

const REIT_COLUMNS: ColumnDef[] = [
  { key: "name", label: "REIT Trust", sortable: true },
  { key: "price", label: "Price", hint: "Stored delayed EOD or custom reference price", sortable: true },
  { key: "change1d", label: "1D %", sortable: true },
  { key: "mcap", label: "Mkt Cap", sortable: true },
  { key: "yield", label: "Yield", hint: "4/4 TTM DPU ÷ price, or Annualised (n/4) when <4 quarters", sortable: true },
  { key: "recurringYield", label: "Recurring", hint: "Excludes Return of Capital (suppressed when split is incomplete)", sortable: true },
  { key: "navPrem", label: "vs NAV", hint: "Suppressed when NAV >9 months old or undated", sortable: true },
  { key: "occ", label: "Occ %", hint: "Portfolio committed occupancy", sortable: true },
  { key: "wale", label: "WALE", hint: "Weighted average lease expiry (years)", sortable: true },
  { key: "ltv", label: "LTV", hint: "Net debt / GAV", sortable: true },
];

const INVIT_COLUMNS: ColumnDef[] = [
  { key: "name", label: "InvIT Trust", sortable: true },
  { key: "price", label: "Price", hint: "Stored delayed EOD or custom reference price", sortable: true },
  { key: "change1d", label: "1D %", sortable: true },
  { key: "mcap", label: "Mkt Cap", sortable: true },
  { key: "yield", label: "Yield", hint: "4/4 TTM DPU ÷ price, or Annualised (n/4) when <4 quarters", sortable: true },
  { key: "recurringYield", label: "Recurring", hint: "Excludes Return of Capital (suppressed when split is incomplete)", sortable: true },
  { key: "navPrem", label: "vs NAV", hint: "Suppressed when NAV >9 months old or undated", sortable: true },
  { key: "concession", label: "Life", hint: "Weighted average remaining concession life (years)", sortable: true },
  { key: "name", label: "Revenue Mix", sortable: false },
  { key: "exMmCov", label: "Ex-MM Cov", hint: "Road InvITs compared ex-Major Maintenance debt add-back (SEBI Aug 2026)", sortable: true },
  { key: "ltv", label: "LTV", hint: "Net debt / GAV", sortable: true },
];

function getEffectiveYield(m: DerivedMetrics): number | null {
  return m.ttmStatus === "complete" ? m.ttmYield : m.annualisedYield;
}

function getEffectiveRecurringYield(m: DerivedMetrics): number | null {
  return m.ttmStatus === "complete" ? m.recurringYield : m.annualisedRecurringYield;
}

function getEffectiveCoverage(row: HomeTrustRow): number | null {
  const { data, metrics } = row;
  if (isRoadInvitTrust(data.trust)) return metrics.exMmCoverage;
  return metrics.exMmCoverage ?? metrics.ndcfCoverage;
}

function getEffectivePrice(row: HomeTrustRow, customPrices: Record<string, string>): number | null {
  const raw = customPrices[row.data.trust.nseSymbol];
  if (raw != null && raw.trim() !== "") {
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return row.data.price?.price ?? null;
}

function getSortValue(row: HomeTrustRow, key: SortKey, customPrices: Record<string, string>): number | string | null {
  const { data, metrics } = row;
  switch (key) {
    case "name":
      return data.trust.name;
    case "price":
      return getEffectivePrice(row, customPrices);
    case "change1d":
      return customPrices[data.trust.nseSymbol]?.trim() ? null : data.price?.change1d ?? null;
    case "mcap":
      return data.fundamentals?.marketCapCr ?? null;
    case "yield":
      return getEffectiveYield(metrics);
    case "recurringYield":
      return getEffectiveRecurringYield(metrics);
    case "navPrem":
      return metrics.navPremiumPct;
    case "ltv":
      return data.fundamentals?.ltv ?? null;
    case "occ":
      return data.trust.type === "REIT" ? data.fundamentals?.occupancy ?? null : null;
    case "wale":
      return data.trust.type === "REIT" ? data.fundamentals?.waleYears ?? null : null;
    case "concession":
      return data.trust.type === "InvIT" ? data.fundamentals?.concessionLifeYears ?? null : null;
    case "exMmCov":
      return getEffectiveCoverage(row);
  }
}

function TrustTable({
  rows,
  type,
  customPrices,
  showCustomInputs,
  onCustomPriceChange,
}: {
  rows: HomeTrustRow[];
  type: TrustType;
  customPrices: Record<string, string>;
  showCustomInputs: boolean;
  onCustomPriceChange: (symbol: string, val: string) => void;
}) {
  // Neutral default sort: alphabetical by Name (never raw headline yield desc)
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDesc, setSortDesc] = useState(false);

  // Recompute derived metrics live whenever custom reference prices are set
  const liveRows = useMemo<HomeTrustRow[]>(() => {
    return rows.map((row) => {
      const sym = row.data.trust.nseSymbol;
      const raw = customPrices[sym];
      if (raw != null && raw.trim() !== "") {
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
          return {
            data: row.data,
            metrics: computeDerivedMetrics(row.data, { customPrice: parsed }),
          };
        }
      }
      return row;
    });
  }, [rows, customPrices]);

  const sorted = useMemo(() => {
    const copy = [...liveRows];
    copy.sort((a, b) => {
      const va = getSortValue(a, sortKey, customPrices);
      const vb = getSortValue(b, sortKey, customPrices);
      if (va == null && vb == null) {
        return a.data.trust.name.localeCompare(b.data.trust.name);
      }
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "string" && typeof vb === "string") {
        return sortDesc ? vb.localeCompare(va) : va.localeCompare(vb);
      }
      const diff = sortDesc ? (vb as number) - (va as number) : (va as number) - (vb as number);
      return diff !== 0 ? diff : a.data.trust.name.localeCompare(b.data.trust.name);
    });
    return copy;
  }, [liveRows, sortKey, sortDesc, customPrices]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDesc(!sortDesc);
    } else {
      setSortKey(key);
      setSortDesc(key !== "name");
    }
  };

  const columns = type === "REIT" ? REIT_COLUMNS : INVIT_COLUMNS;

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-muted/60 text-left border-b border-border">
            {columns.map((col, idx) => {
              const isSortable = col.sortable !== false;
              const active = isSortable && sortKey === col.key;
              return (
                <th
                  key={`${col.label}-${idx}`}
                  onClick={isSortable ? () => toggleSort(col.key) : undefined}
                  className={`px-2 py-2 text-[11px] font-medium whitespace-nowrap text-muted-foreground ${
                    isSortable ? "cursor-pointer select-none hover:text-foreground" : ""
                  }`}
                  title={col.hint}
                  aria-sort={
                    active ? (sortDesc ? "descending" : "ascending") : isSortable ? "none" : undefined
                  }
                >
                  {col.label}
                  {active && <span className="ml-1 text-foreground">{sortDesc ? "↓" : "↑"}</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const { data, metrics } = row;
            const t = data.trust;
            const p = data.price;
            const f = data.fundamentals;
            const customVal = customPrices[t.nseSymbol] ?? "";
            const parsedCustom = customVal.trim() !== "" ? parseFloat(customVal) : null;
            const usingCustom = parsedCustom != null && Number.isFinite(parsedCustom) && parsedCustom > 0;
            const displayPrice = usingCustom ? parsedCustom : p?.price ?? null;
            const effYield = getEffectiveYield(metrics);
            const effRecYield = getEffectiveRecurringYield(metrics);
            const effCov = getEffectiveCoverage(row);
            const road = isRoadInvitTrust(t);
            const revMixText = formatRevenueMix(f?.revenueMix);

            return (
              <tr key={t.isin} className="border-t border-border hover:bg-muted/30 transition-colors align-top">
                {/* Trust + Badges */}
                <td className="px-2 py-2 min-w-[148px] max-w-[178px]">
                  <div className="leading-snug">
                    <Link
                      href={`/trust/${t.nseSymbol}/`}
                      className="font-medium hover:underline text-foreground"
                    >
                      {t.name}
                    </Link>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 truncate" title={`${t.nseSymbol} · ${t.sector}`}>
                    {t.nseSymbol} · {t.sector}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    <ClassificationBadge type={t.type} />
                    <TtmStatusPill status={metrics.ttmStatus} periodsAvailable={metrics.periodsAvailable} />
                    <SplitCompletenessPill
                      splitCompleteness={metrics.splitCompleteness}
                      splitCoverage={metrics.splitCoverage}
                    />
                  </div>
                </td>

                {/* Price (EOD or Custom Override) */}
                <td className="px-2 py-2 tnum whitespace-nowrap">
                  <div className="font-medium">
                    {formatINR(displayPrice)}
                    {usingCustom && (
                      <span className="ml-1 text-[10px] px-1 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                        Custom
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">
                    {usingCustom
                      ? `EOD: ${formatINR(p?.price)}`
                      : p?.asOf
                      ? formatDate(p.asOf)
                      : "No EOD quote"}
                  </div>
                  {(showCustomInputs || displayPrice == null) && (
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={customVal}
                      onChange={(e) => onCustomPriceChange(t.nseSymbol, e.target.value)}
                      placeholder="Custom ₹"
                      aria-label={`Custom reference price for ${t.nseSymbol}`}
                      className="mt-1 w-20 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] tnum focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  )}
                </td>

                {/* 1D % */}
                <td
                  className={`px-2 py-2 tnum whitespace-nowrap ${
                    usingCustom
                      ? "text-muted-foreground"
                      : (p?.change1d ?? 0) > 0
                      ? "text-green-600 dark:text-green-400"
                      : (p?.change1d ?? 0) < 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-muted-foreground"
                  }`}
                >
                  {usingCustom ? "—" : formatPct(p?.change1d)}
                </td>

                {/* Market Cap */}
                <td className="px-2 py-2 tnum whitespace-nowrap">
                  {formatCr(f?.marketCapCr)}
                </td>

                {/* TTM / Annualised Yield */}
                <td className="px-2 py-2 tnum whitespace-nowrap">
                  <div className="font-medium">{formatPctPlain(effYield)}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {metrics.ttmStatus === "complete" && metrics.ttmDpu != null
                      ? `TTM ${formatINR(metrics.ttmDpu)}/u`
                      : metrics.ttmStatus === "annualised" && metrics.annualisedDpu != null
                      ? `Ann. ${formatINR(metrics.annualisedDpu)}/u`
                      : "No recent DPU"}
                  </div>
                </td>

                {/* Recurring Yield */}
                <td className="px-2 py-2 tnum whitespace-nowrap">
                  {effRecYield != null ? (
                    <>
                      <div>{formatPctPlain(effRecYield)}</div>
                      {metrics.rocSharePct != null && (
                        <div className="text-[10px] text-muted-foreground">
                          ROC {metrics.rocSharePct.toFixed(0)}%
                        </div>
                      )}
                    </>
                  ) : (
                    <span
                      className="text-muted-foreground text-[11px]"
                      title={
                        metrics.splitCompleteness !== "complete"
                          ? "Component split incomplete — missing ROC is not coerced to ₹0"
                          : "Price or distribution history unavailable"
                      }
                    >
                      {metrics.ttmStatus !== "unavailable" && metrics.splitCompleteness !== "complete"
                        ? "Split inc."
                        : "—"}
                    </span>
                  )}
                </td>

                {/* vs NAV + Freshness Pill */}
                <td className="px-2 py-2 tnum whitespace-nowrap max-w-[132px]">
                  {metrics.navPremiumSuppressed ? (
                    <span
                      className="text-[11px] text-red-600 dark:text-red-400 font-medium"
                      title="NAV is >9 months old or undated — P/NAV discount/premium is suppressed"
                    >
                      Suppressed
                    </span>
                  ) : metrics.navPremiumPct == null ? (
                    "—"
                  ) : (
                    <span
                      className={
                        metrics.navPremiumPct < 0
                          ? "text-green-600 dark:text-green-400 font-medium"
                          : "text-foreground"
                      }
                    >
                      {formatPct(metrics.navPremiumPct)}
                    </span>
                  )}
                  <div className="mt-1 flex items-center gap-1 flex-wrap">
                    <NavStatusPill
                      navStatus={metrics.navStatus}
                      navAgeMonths={metrics.navAgeMonths}
                      hasNav={f?.navPerUnit != null}
                    />
                    {f?.navDate && (
                      <span className="text-[10px] text-muted-foreground">{formatDate(f.navDate)}</span>
                    )}
                  </div>
                  {f?.postValuationEvent && (
                    <div
                      className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5 max-w-[122px] truncate"
                      title={`Post-NAV corporate event: ${f.postValuationEvent}`}
                    >
                      ⚠ {f.postValuationEvent}
                    </div>
                  )}
                </td>

                {/* Asset-Specific Columns */}
                {type === "REIT" ? (
                  <>
                    <td className="px-2 py-2 tnum whitespace-nowrap">
                      {f?.occupancy != null ? `${f.occupancy.toFixed(1)}%` : "—"}
                    </td>
                    <td className="px-2 py-2 tnum whitespace-nowrap">
                      {f?.waleYears != null ? `${f.waleYears.toFixed(1)} yrs` : "—"}
                    </td>
                  </>
                ) : (
                  <>
                    <td className="px-2 py-2 tnum whitespace-nowrap">
                      {f?.concessionLifeYears != null ? `${f.concessionLifeYears.toFixed(1)} yrs` : "—"}
                    </td>
                    <td
                      className="px-2 py-2 text-[11px] text-muted-foreground max-w-[132px]"
                      title={revMixText}
                    >
                      <div className="line-clamp-2 leading-snug">{revMixText}</div>
                    </td>
                    <td className="px-2 py-2 tnum whitespace-nowrap">
                      <div>{formatCoverage(effCov)}</div>
                      {road && metrics.coverageAdjustedByMm && (
                        <div
                          className="text-[10px] text-amber-600 dark:text-amber-400"
                          title={`Reported NDCF coverage ${formatCoverage(metrics.ndcfCoverage)} includes ${formatCr(metrics.mmAddbackAmount)} MM debt add-back (SEBI Aug 2026)`}
                        >
                          ex-MM (rep {formatCoverage(metrics.ndcfCoverage)})
                        </div>
                      )}
                    </td>
                  </>
                )}

                {/* LTV % */}
                <td className="px-2 py-2 tnum whitespace-nowrap">
                  {f?.ltv != null ? `${f.ltv.toFixed(1)}%` : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function HomeTables({ reits, invits }: { reits: HomeTrustRow[]; invits: HomeTrustRow[] }) {
  const [tab, setTab] = useState<"REIT" | "InvIT">("REIT");
  const [showCustomInputs, setShowCustomInputs] = useState(false);
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});

  const hasCustomPrices = Object.values(customPrices).some((v) => v.trim() !== "");

  const handleCustomPriceChange = (symbol: string, val: string) => {
    setCustomPrices((prev) => ({ ...prev, [symbol]: val }));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist" aria-label="Asset class tables">
          {(["REIT", "InvIT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 ${
                tab === t
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {t}s ({t === "REIT" ? reits.length : invits.length})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowCustomInputs((v) => !v)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
              showCustomInputs
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {showCustomInputs ? "Hide custom price inputs" : "What-if / custom price"}
          </button>
          {hasCustomPrices && (
            <button
              type="button"
              onClick={() => setCustomPrices({})}
              className="px-2.5 py-1.5 rounded-md text-xs border border-border text-muted-foreground hover:text-foreground"
            >
              Reset prices
            </button>
          )}
        </div>
      </div>

      {tab === "REIT" ? (
        <TrustTable
          key="REIT"
          rows={reits}
          type="REIT"
          customPrices={customPrices}
          showCustomInputs={showCustomInputs}
          onCustomPriceChange={handleCustomPriceChange}
        />
      ) : (
        <TrustTable
          key="InvIT"
          rows={invits}
          type="InvIT"
          customPrices={customPrices}
          showCustomInputs={showCustomInputs}
          onCustomPriceChange={handleCustomPriceChange}
        />
      )}

      <p className="text-xs text-muted-foreground">
        Default sort is alphabetical by trust name — never ranked by headline yield. &quot;—&quot;
        means data not published or suppressed (e.g. NAV &gt;9m stale, or incomplete component split
        never assumed ₹0). Trailing yields are backward-looking and not a forecast.
      </p>
    </div>
  );
}
