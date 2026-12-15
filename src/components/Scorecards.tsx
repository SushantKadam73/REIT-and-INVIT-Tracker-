"use client";

import type { ScorecardResult, TrustType } from "@/lib/types";

type CardKey = "income" | "value" | "safety" | "growth";

function getCardMeta(type: TrustType): { key: CardKey; label: string; desc: string }[] {
  return [
    {
      key: "income",
      label: "Income",
      desc: "40% recurring yield · 30% NDCF cov · 20% YoY DPU growth · 10% ROC discipline",
    },
    {
      key: "value",
      label: "Value",
      desc: "60% NAV discount (fresh/aging NAV only) · 40% LTV",
    },
    {
      key: "safety",
      label: "Safety",
      desc:
        type === "REIT"
          ? "45% LTV · 35% committed occupancy · 20% WALE"
          : "40% LTV · 35% ex-MM NDCF coverage · 25% concession life",
    },
    {
      key: "growth",
      label: "Growth",
      desc:
        type === "REIT"
          ? "50% YoY DPU growth · 30% occupancy · 20% WALE"
          : "50% YoY DPU growth · 30% concession life · 20% NDCF coverage",
    },
  ];
}

function barColor(v: number): string {
  if (v >= 67) return "bg-green-500";
  if (v >= 34) return "bg-amber-500";
  return "bg-red-500";
}

export function Scorecards({ scores, type }: { scores: ScorecardResult; type: TrustType }) {
  const cards = getCardMeta(type);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map((c) => {
        const v = scores[c.key];
        const status = scores.status[c.key];
        const missing = scores.missingInputs[c.key];
        const insufficient = status === "insufficient" || v == null;

        return (
          <div key={c.key} className="rounded-lg border border-border bg-card p-4 flex flex-col justify-between gap-2">
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-sm font-medium">{c.label}</div>
                {insufficient ? (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground border border-border">
                    Insufficient data
                  </span>
                ) : (
                  <div className="text-lg font-bold tnum">{Math.round(v)}</div>
                )}
              </div>
              <div className="h-1.5 rounded-full bg-muted mt-2 overflow-hidden">
                {!insufficient && (
                  <div
                    className={`h-full rounded-full ${barColor(v)}`}
                    style={{ width: `${Math.round(v)}%` }}
                  />
                )}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground leading-snug">{c.desc}</div>
              {insufficient && missing.length > 0 && (
                <div className="text-[10px] text-amber-600 dark:text-amber-400 leading-snug">
                  Missing: {missing.join(", ")}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
