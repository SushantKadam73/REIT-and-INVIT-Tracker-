"use client";

import { useEffect, useMemo, useState } from "react";
import { formatINR, formatNum, parseINRInput } from "@/lib/format";
import { computeTax, SLAB_RATES, type SlabRate } from "@/lib/tax";
import type { SplitCompleteness, TrustType, TtmStatus } from "@/lib/types";
import { TtmStatusPill } from "./TrustBadges";

export interface PortfolioOption {
  isin: string;
  symbol: string;
  name: string;
  type: TrustType;
  sector: string;
  price: number | null;
  priceDate: string | null;
  ttmStatus: TtmStatus;
  periodsAvailable: number;
  splitCompleteness: SplitCompleteness;
  ttmDpu: number | null;
  recurringDpu: number | null;
  ttmInterest: number | null;
  ttmDividend: number | null;
  ttmDirectRent: number | null;
  ttmRoc: number | null;
  ttmOther: number | null;
  annualisedDpu: number | null;
  annualisedInterest: number | null;
  annualisedDividend: number | null;
  annualisedDirectRent: number | null;
  annualisedRoc: number | null;
  annualisedOther: number | null;
}

interface Holding {
  isin: string;
  units: number;
  refPrice?: number | null;
}

const STORAGE_KEY = "reit_invit_portfolio_v1";
const LEGACY_KEY = "reit-invit-portfolio-v1";

function csvEscape(v: string | number): string {
  const s = String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function Portfolio({ options }: { options: PortfolioOption[] }) {
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [symbol, setSymbol] = useState(options[0]?.symbol ?? "");
  const [entryMode, setEntryMode] = useState<"units" | "amount">("units");
  const [unitsRaw, setUnitsRaw] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [customPriceRaw, setCustomPriceRaw] = useState("");
  const [slab, setSlab] = useState<SlabRate>(30);
  const [loaded, setLoaded] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // Load once from localStorage (migrating legacy key if present)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setHoldings(
            parsed
              .filter((x) => x && typeof x.isin === "string" && Number(x.units) > 0)
              .map((x) => ({
                isin: x.isin,
                units: Number(x.units),
                refPrice: x.refPrice != null ? Number(x.refPrice) : x.avgBuy != null ? Number(x.avgBuy) : null,
              }))
          );
        }
      } else {
        const legacy = localStorage.getItem(LEGACY_KEY);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          if (Array.isArray(parsed)) {
            const migrated: Holding[] = parsed
              .filter((x) => x && typeof x.isin === "string" && Number(x.units) > 0)
              .map((x) => ({
                isin: x.isin,
                units: Number(x.units),
                refPrice: x.avgBuy != null ? Number(x.avgBuy) : null,
              }));
            setHoldings(migrated);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          }
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
    setLoaded(true);
  }, []);

  // Persist on change
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(holdings));
    } catch {
      /* ignore storage quota errors */
    }
  }, [holdings, loaded]);

  const selectedOpt = options.find((o) => o.symbol === symbol);

  const addHolding = () => {
    const opt = selectedOpt;
    if (!opt) return;

    const customP = parseFloat(customPriceRaw);
    const refPrice =
      customPriceRaw.trim() !== "" && Number.isFinite(customP) && customP > 0
        ? customP
        : opt.price;

    let addedUnits = 0;
    if (entryMode === "units") {
      addedUnits = parseFloat(unitsRaw) || 0;
    } else {
      const amt = parseINRInput(amountRaw) || 0;
      if (refPrice != null && refPrice > 0) {
        addedUnits = amt / refPrice;
      }
    }
    if (!Number.isFinite(addedUnits) || addedUnits <= 0) return;

    setHoldings((prev) => {
      const existing = prev.find((x) => x.isin === opt.isin);
      if (existing) {
        return prev.map((x) =>
          x.isin === opt.isin
            ? {
                isin: opt.isin,
                units: Math.round((x.units + addedUnits) * 10000) / 10000,
                refPrice: refPrice ?? x.refPrice ?? null,
              }
            : x
        );
      }
      return [...prev, { isin: opt.isin, units: Math.round(addedUnits * 10000) / 10000, refPrice }];
    });
    setUnitsRaw("");
    setAmountRaw("");
    setCustomPriceRaw("");
    setConfirmClear(false);
  };

  const removeHolding = (isin: string) => {
    setHoldings((h) => h.filter((x) => x.isin !== isin));
  };

  const handleClearAll = () => {
    setHoldings([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* ignore */
    }
    setConfirmClear(false);
  };

  const summary = useMemo(() => {
    let totalValue = 0;
    let grossIncome = 0;
    let interest = 0;
    let dividend = 0;
    let directRent = 0;
    let roc = 0;
    let otherInc = 0;
    let incompleteSplitCount = 0;
    let annualisedCount = 0;

    const rows = holdings
      .map((h) => {
        const opt = options.find((o) => o.isin === h.isin);
        if (!opt) return null;

        const priceUsed = opt.price ?? h.refPrice ?? null;
        const value = priceUsed != null ? h.units * priceUsed : null;
        const annualDpu =
          opt.ttmStatus === "complete"
            ? opt.ttmDpu
            : opt.ttmStatus === "annualised"
            ? opt.annualisedDpu
            : null;
        const annualCash = annualDpu != null ? annualDpu * h.units : 0;

        if (opt.ttmStatus === "annualised") annualisedCount++;

        const isAnn = opt.ttmStatus === "annualised";
        const splitOk = opt.splitCompleteness === "complete" && opt.ttmStatus !== "unavailable";
        if (!splitOk && annualCash > 0) incompleteSplitCount++;

        const rowInt = splitOk ? (isAnn ? opt.annualisedInterest ?? 0 : opt.ttmInterest ?? 0) * h.units : null;
        const rowDiv = splitOk ? (isAnn ? opt.annualisedDividend ?? 0 : opt.ttmDividend ?? 0) * h.units : null;
        const rowRent = splitOk ? (isAnn ? opt.annualisedDirectRent ?? 0 : opt.ttmDirectRent ?? 0) * h.units : null;
        const rowRoc = splitOk ? (isAnn ? opt.annualisedRoc ?? 0 : opt.ttmRoc ?? 0) * h.units : null;
        const rowOther = splitOk ? (isAnn ? opt.annualisedOther ?? 0 : opt.ttmOther ?? 0) * h.units : null;

        if (value != null) totalValue += value;
        grossIncome += annualCash;
        if (splitOk) {
          interest += rowInt ?? 0;
          dividend += rowDiv ?? 0;
          directRent += rowRent ?? 0;
          roc += rowRoc ?? 0;
          otherInc += rowOther ?? 0;
        }

        return {
          h,
          opt,
          priceUsed,
          value,
          annualDpu,
          annualCash,
          splitOk,
          rowInt,
          rowDiv,
          rowRent,
          rowRoc,
          rowOther,
        };
      })
      .filter(Boolean) as {
      h: Holding;
      opt: PortfolioOption;
      priceUsed: number | null;
      value: number | null;
      annualDpu: number | null;
      annualCash: number;
      splitOk: boolean;
      rowInt: number | null;
      rowDiv: number | null;
      rowRent: number | null;
      rowRoc: number | null;
      rowOther: number | null;
    }[];

    // TY 2026-27 tax defaults: SPV dividends & trust-taxed other exempt, 4% HEC included
    const tax = computeTax({
      interest,
      dividend,
      directRent,
      returnOfCapital: roc,
      other: otherInc,
      slabRate: slab,
      dividendTaxable: false,
      otherIncomeTaxable: false,
      includeCess: true,
    });

    const postTaxAnnualCash = Math.max(0, grossIncome - tax.totalTax);
    const cashYield = totalValue > 0 ? (grossIncome / totalValue) * 100 : null;
    const postTaxYield = totalValue > 0 ? (postTaxAnnualCash / totalValue) * 100 : null;

    return {
      rows,
      totalValue,
      grossIncome,
      quarterlyIncome: grossIncome / 4,
      interest,
      dividend,
      directRent,
      roc,
      otherInc,
      tax,
      postTaxAnnualCash,
      cashYield,
      postTaxYield,
      incompleteSplitCount,
      annualisedCount,
    };
  }, [holdings, options, slab]);

  const handleExportJson = () => {
    const today = new Date().toISOString().slice(0, 10);
    const payload = {
      schema: STORAGE_KEY,
      exportedAt: new Date().toISOString(),
      slabRatePct: slab,
      holdings: summary.rows.map((r) => ({
        isin: r.opt.isin,
        symbol: r.opt.symbol,
        name: r.opt.name,
        type: r.opt.type,
        units: r.h.units,
        referencePriceINR: r.priceUsed,
        hypotheticalValueINR: r.value,
        ttmStatus: r.opt.ttmStatus,
        projectedAnnualCashINR: Math.round(r.annualCash * 100) / 100,
        interestINR: r.rowInt != null ? Math.round(r.rowInt * 100) / 100 : null,
        dividendINR: r.rowDiv != null ? Math.round(r.rowDiv * 100) / 100 : null,
        directRentINR: r.rowRent != null ? Math.round(r.rowRent * 100) / 100 : null,
        rocINR: r.rowRoc != null ? Math.round(r.rowRoc * 100) / 100 : null,
        otherINR: r.rowOther != null ? Math.round(r.rowOther * 100) / 100 : null,
      })),
      totals: {
        hypotheticalValueINR: Math.round(summary.totalValue * 100) / 100,
        projectedAnnualGrossCashINR: Math.round(summary.grossIncome * 100) / 100,
        estimatedTotalTaxINR: summary.tax.totalTax,
        estimatedTdsWithheldINR: summary.tax.totalTdsWithheld,
        estimatedPostTaxCashINR: Math.round(summary.postTaxAnnualCash * 100) / 100,
      },
    };
    downloadBlob(
      `reit-invit-portfolio-${today}.json`,
      JSON.stringify(payload, null, 2),
      "application/json"
    );
  };

  const handleExportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      "Symbol",
      "Name",
      "Type",
      "ISIN",
      "Units",
      "RefPriceINR",
      "HypotheticalValueINR",
      "DpuStatus",
      "ProjectedAnnualCashINR",
      "InterestINR",
      "DividendINR",
      "DirectRentINR",
      "RocINR",
      "OtherINR",
    ];
    const lines = [
      headers.map(csvEscape).join(","),
      ...summary.rows.map((r) =>
        [
          r.opt.symbol,
          r.opt.name,
          r.opt.type,
          r.opt.isin,
          r.h.units,
          r.priceUsed ?? "",
          r.value != null ? r.value.toFixed(2) : "",
          r.opt.ttmStatus,
          r.annualCash.toFixed(2),
          r.rowInt != null ? r.rowInt.toFixed(2) : "",
          r.rowDiv != null ? r.rowDiv.toFixed(2) : "",
          r.rowRent != null ? r.rowRent.toFixed(2) : "",
          r.rowRoc != null ? r.rowRoc.toFixed(2) : "",
          r.rowOther != null ? r.rowOther.toFixed(2) : "",
        ]
          .map(csvEscape)
          .join(",")
      ),
    ];
    downloadBlob(`reit-invit-portfolio-${today}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
  };

  const inputCls =
    "w-full rounded-md border border-border bg-background px-3 py-2 text-sm tnum focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40";

  return (
    <div className="space-y-6">
      {/* Privacy & localStorage disclosure banner (REIT-12) */}
      <div className="rounded-lg border border-border bg-muted/40 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="text-muted-foreground leading-relaxed">
          <strong className="text-foreground">Saved only in this browser (localStorage):</strong>{" "}
          stored under key <code className="text-foreground">{STORAGE_KEY}</code>. Nothing is sent
          to any server, and there is no login, broker sync, or return/P&amp;L tracking.
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={summary.rows.length === 0}
            className="px-2.5 py-1.5 rounded-md border border-border bg-background text-xs font-medium hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={summary.rows.length === 0}
            className="px-2.5 py-1.5 rounded-md border border-border bg-background text-xs font-medium hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Export CSV
          </button>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={holdings.length === 0}
              className="px-2.5 py-1.5 rounded-md border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Reset / Clear All
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2.5 py-1.5 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700"
              >
                Confirm Clear All
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1.5 rounded-md border border-border text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add hypothetical holding */}
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Add hypothetical holding</h2>
          <div className="flex gap-1.5 text-xs">
            {(["units", "amount"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setEntryMode(m)}
                className={`px-2.5 py-1 rounded ${
                  entryMode === m ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                }`}
              >
                {m === "units" ? "By Units" : "By ₹ Amount"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-5 gap-3 items-end">
          <div className="sm:col-span-2">
            <label htmlFor="portfolio-trust-select" className="text-xs text-muted-foreground block mb-1">
              Trust
            </label>
            <select
              id="portfolio-trust-select"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className={inputCls}
            >
              {options.map((o) => (
                <option key={o.symbol} value={o.symbol}>
                  {o.symbol} — {o.name} ({o.type})
                </option>
              ))}
            </select>
          </div>
          {entryMode === "units" ? (
            <div>
              <label htmlFor="portfolio-units" className="text-xs text-muted-foreground block mb-1">
                Units
              </label>
              <input
                id="portfolio-units"
                value={unitsRaw}
                onChange={(e) => setUnitsRaw(e.target.value)}
                className={inputCls}
                inputMode="decimal"
                placeholder="100"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="portfolio-amount" className="text-xs text-muted-foreground block mb-1">
                Allocation (₹)
              </label>
              <input
                id="portfolio-amount"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                className={inputCls}
                placeholder="1 lakh"
              />
            </div>
          )}
          <div>
            <label htmlFor="portfolio-ref-price" className="text-xs text-muted-foreground block mb-1">
              Ref. price ₹ (optional)
            </label>
            <input
              id="portfolio-ref-price"
              value={customPriceRaw}
              onChange={(e) => setCustomPriceRaw(e.target.value)}
              className={inputCls}
              inputMode="decimal"
              placeholder={selectedOpt?.price != null ? selectedOpt.price.toFixed(2) : "Enter ₹"}
            />
          </div>
          <button
            type="button"
            onClick={addHolding}
            className="px-4 py-2 rounded-md bg-foreground text-background text-sm font-medium hover:opacity-90"
          >
            Add
          </button>
        </div>
      </div>

      {summary.rows.length > 0 && (
        <>
          {(summary.annualisedCount > 0 || summary.incompleteSplitCount > 0) && (
            <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-3 text-xs text-muted-foreground space-y-1">
              {summary.annualisedCount > 0 && (
                <div>
                  • {summary.annualisedCount} holding(s) use annualised DPU (fewer than 4 quarters
                  on record).
                </div>
              )}
              {summary.incompleteSplitCount > 0 && (
                <div>
                  • {summary.incompleteSplitCount} holding(s) lack a complete component split —
                  excluded from component tax estimation rather than coercing unknown ROC/interest to
                  ₹0.
                </div>
              )}
            </div>
          )}

          {/* Holdings table */}
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/60 text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-3 py-2.5 font-medium">Trust</th>
                  <th className="px-3 py-2.5 font-medium">Units</th>
                  <th className="px-3 py-2.5 font-medium">Ref. Value</th>
                  <th className="px-3 py-2.5 font-medium">Proj. Annual Cash</th>
                  <th className="px-3 py-2.5 font-medium">Est. Split (Int / Div / ROC)</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.h.isin} className="border-t border-border">
                    <td className="px-3 py-2.5">
                      <div className="font-medium">{r.opt.name}</div>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                        <span>
                          {r.opt.symbol} · {r.opt.type}
                        </span>
                        <TtmStatusPill
                          status={r.opt.ttmStatus}
                          periodsAvailable={r.opt.periodsAvailable}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 tnum">{formatNum(r.h.units, 2)}</td>
                    <td className="px-3 py-2.5 tnum">
                      {r.value != null ? formatINR(r.value) : "—"}
                      <div className="text-[10px] text-muted-foreground">
                        @ {formatINR(r.priceUsed)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 tnum font-medium">
                      {r.annualDpu != null ? formatINR(r.annualCash) : "—"}
                      <div className="text-[10px] text-muted-foreground">
                        ~{formatINR(r.annualCash / 4)} /qtr
                      </div>
                    </td>
                    <td className="px-3 py-2.5 tnum text-xs text-muted-foreground">
                      {r.splitOk ? (
                        <>
                          Int {formatINR(r.rowInt)} · Div {formatINR(r.rowDiv)} · ROC{" "}
                          {formatINR(r.rowRoc)}
                        </>
                      ) : (
                        "Split incomplete"
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => removeHolding(r.h.isin)}
                        className="text-xs text-muted-foreground hover:text-red-500 px-1.5 py-0.5"
                        aria-label={`Remove ${r.opt.name}`}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Summary cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card
              label="Hypothetical value"
              value={formatINR(summary.totalValue, { compact: true })}
              sub="at stored EOD / ref price"
            />
            <Card
              label="Projected annual cash"
              value={formatINR(summary.grossIncome)}
              sub={`~${formatINR(summary.quarterlyIncome)} /qtr · ${
                summary.cashYield != null ? `${summary.cashYield.toFixed(2)}% yield` : "—"
              }`}
            />
            <Card
              label={`Post-tax cash @ ${slab}% + 4% HEC`}
              value={formatINR(summary.postTaxAnnualCash)}
              sub={`post-tax yield ${
                summary.postTaxYield != null ? `${summary.postTaxYield.toFixed(2)}%` : "—"
              }`}
              green
            />
            <Card
              label="Est. TDS vs Final Tax"
              value={formatINR(summary.tax.totalTax)}
              sub={`TDS ${formatINR(summary.tax.totalTdsWithheld)} · ${
                summary.tax.netRefundDue > 0
                  ? `Refund ${formatINR(summary.tax.netRefundDue)}`
                  : `Due ${formatINR(summary.tax.netTaxPayable)}`
              }`}
            />
          </div>

          {/* Slab picker & component tax summary */}
          <div className="rounded-lg border border-border bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">TY 2026-27 tax slab (incl. 4% HEC)</div>
                <div className="text-xs text-muted-foreground">
                  SPV dividends exempt u/s 11 + TOLA 2026 (0% resident TDS post-30 Nov 2026);
                  trust-taxed &quot;other&quot; exempt u/s 223(2); ROC cuts cost basis u/s 72(4).
                </div>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {SLAB_RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSlab(r)}
                    className={`px-3 py-1.5 rounded-md text-sm ${
                      slab === r
                        ? "bg-foreground text-background font-medium"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs pt-2 border-t border-border tnum">
              <div>
                <span className="text-muted-foreground block">SPV Interest</span>
                <span className="font-medium">{formatINR(summary.interest)}</span>
                <span className="block text-red-600 dark:text-red-400">
                  Tax −{formatINR(summary.tax.interestTax)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">SPV Dividend</span>
                <span className="font-medium">{formatINR(summary.dividend)}</span>
                <span className="block text-green-600 dark:text-green-400">Exempt (₹0.00)</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Direct Rent</span>
                <span className="font-medium">{formatINR(summary.directRent)}</span>
                <span className="block text-muted-foreground">
                  Tax −{formatINR(summary.tax.directRentTax)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Return of Capital</span>
                <span className="font-medium">{formatINR(summary.roc)}</span>
                <span className="block text-muted-foreground">Basis cut u/s 72(4)</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Other (Trust-Taxed)</span>
                <span className="font-medium">{formatINR(summary.otherInc)}</span>
                <span className="block text-green-600 dark:text-green-400">Exempt (₹0.00)</span>
              </div>
            </div>
          </div>
        </>
      )}

      {summary.rows.length === 0 && (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          Add a hypothetical REIT or InvIT holding above to estimate projected annual &amp; quarterly
          distribution cash flows. Saved only in your browser&apos;s{" "}
          <code className="text-foreground">localStorage</code>.
        </div>
      )}
    </div>
  );
}

function Card({
  label,
  value,
  sub,
  green,
}: {
  label: string;
  value: string;
  sub: string;
  green?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={`text-xl font-bold tnum mt-1 ${
          green ? "text-green-600 dark:text-green-400" : ""
        }`}
      >
        {value}
      </div>
      <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{sub}</div>
    </div>
  );
}
