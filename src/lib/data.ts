// Static data loading.
// In the static export (output: "export") there is no server at runtime,
// so we import the JSON directly — it gets bundled at build time.
// The nightly GitHub Action updates these JSON files and triggers a rebuild.

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import universeJson from "../../data/trusts.json";
import pricesJson from "../../data/prices.json";
import distributionsJson from "../../data/distributions.json";
import fundamentalsJson from "../../data/fundamentals.json";
import type {
  Universe,
  PriceInfo,
  Distribution,
  Fundamentals,
  Trust,
  TrustType,
  TrustData,
  PricePoint,
  CandidateTrust,
  CandidateStatus,
  CandidatesFile,
} from "./types";

const ISIN_RE = /^INE[0-9A-Z]{8}[0-9]$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strict retail approval gate.
 * Excludes needsReview stubs, unapproved/excluded statuses, invalid ISINs, and non-lot-1 trusts.
 */
export function isApprovedTrust(t: Trust | null | undefined): t is Trust {
  if (!t || typeof t !== "object") return false;
  if (t.needsReview === true) return false;
  if (t.status != null && t.status !== "approved") return false;
  if (typeof t.isin !== "string" || !ISIN_RE.test(t.isin)) return false;
  if (typeof t.nseSymbol !== "string" || t.nseSymbol.trim().length === 0) return false;
  if (typeof t.name !== "string" || t.name.trim().length === 0) return false;
  if (t.type !== "REIT" && t.type !== "InvIT") return false;
  if (typeof t.listedDate !== "string" || !ISO_DATE_RE.test(t.listedDate)) return false;
  if (t.lotSize !== 1) return false;
  return true;
}

export function filterApprovedTrusts(list: readonly Trust[]): Trust[] {
  return (list || []).filter(isApprovedTrust);
}

export function resolveApprovedTrust(
  list: readonly Trust[],
  symbolOrIsin: string
): Trust | undefined {
  if (!symbolOrIsin || typeof symbolOrIsin !== "string") return undefined;
  const needle = symbolOrIsin.trim().toUpperCase();
  if (!needle) return undefined;
  return filterApprovedTrusts(list).find(
    (t) =>
      t.nseSymbol.toUpperCase() === needle ||
      t.isin.toUpperCase() === needle
  );
}

export function buildStaticTrustParams(
  list: readonly Trust[] = trusts
): { symbol: string }[] {
  return filterApprovedTrusts(list).map((t) => ({ symbol: t.nseSymbol }));
}

export const universe = universeJson as unknown as Universe;
export const trusts: Trust[] = filterApprovedTrusts(universe.universe || []);

// NOTE on keying: prices.json and data/history/* are keyed by ISIN, but
// distributions.json and fundamentals.json are keyed by NSE symbol.
// Look each up with its own key or they silently come back empty.
const prices = pricesJson as unknown as Record<string, PriceInfo>;
const distributions = distributionsJson as unknown as Record<string, Distribution[]>;
const fundamentals = fundamentalsJson as unknown as Record<string, Fundamentals>;

// History files are keyed by ISIN. We load them with a static import map
// so the bundler includes them at build time.
// (Adding a new trust? Add a line here AND to data/trusts.json.)
const historyMap: Record<string, () => Promise<PricePoint[]>> = {
  INE041025011: () => import("../../data/history/INE041025011.json").then((m) => m.default as PricePoint[]),
  INE0CCU25019: () => import("../../data/history/INE0CCU25019.json").then((m) => m.default as PricePoint[]),
  INE0FDU25010: () => import("../../data/history/INE0FDU25010.json").then((m) => m.default as PricePoint[]),
  INE0NDH25011: () => import("../../data/history/INE0NDH25011.json").then((m) => m.default as PricePoint[]),
  INE1JAR25012: () => import("../../data/history/INE1JAR25012.json").then((m) => m.default as PricePoint[]),
  INE2OVN25015: () => import("../../data/history/INE2OVN25015.json").then((m) => m.default as PricePoint[]),
  INE183W23014: () => import("../../data/history/INE183W23014.json").then((m) => m.default as PricePoint[]),
  INE219X23014: () => import("../../data/history/INE219X23014.json").then((m) => m.default as PricePoint[]),
  INE0GGX23010: () => import("../../data/history/INE0GGX23010.json").then((m) => m.default as PricePoint[]),
  INE0NHL23019: () => import("../../data/history/INE0NHL23019.json").then((m) => m.default as PricePoint[]),
  INE0Z8Z23013: () => import("../../data/history/INE0Z8Z23013.json").then((m) => m.default as PricePoint[]),
  INE1UA823019: () => import("../../data/history/INE1UA823019.json").then((m) => m.default as PricePoint[]),
  INE2PB023011: () => import("../../data/history/INE2PB023011.json").then((m) => m.default as PricePoint[]),
  INE2Q7823014: () => import("../../data/history/INE2Q7823014.json").then((m) => m.default as PricePoint[]),
  INE0NR623014: () => import("../../data/history/INE0NR623014.json").then((m) => m.default as PricePoint[]),
};

export function getTrust(symbolOrIsin: string): Trust | undefined {
  return resolveApprovedTrust(trusts, symbolOrIsin);
}

/** Canonical params for Next.js generateStaticParams — strictly approved trusts only. */
export function getStaticTrustParams(): { symbol: string }[] {
  return buildStaticTrustParams(trusts);
}

/** Synchronous access to everything except price history. */
export function getTrustData(symbolOrIsin: string): TrustData | undefined {
  const trust = getTrust(symbolOrIsin);
  if (!trust) return undefined;
  return {
    trust,
    price: prices[trust.isin] || null,
    fundamentals: fundamentals[trust.nseSymbol] || null,
    distributions: distributions[trust.nseSymbol] || [],
    history: [], // filled by getTrustDataAsync on detail pages
  };
}

/** Async version that includes price history (used by the trust detail page). */
export async function getTrustDataAsync(symbolOrIsin: string): Promise<TrustData | undefined> {
  const base = getTrustData(symbolOrIsin);
  if (!base) return undefined;
  const loader = historyMap[base.trust.isin];
  if (loader) {
    const history = await loader();
    return { ...base, history };
  }
  try {
    const fallbackPath = join(process.cwd(), "data", "history", `${base.trust.isin}.json`);
    if (existsSync(fallbackPath)) {
      const history = JSON.parse(readFileSync(fallbackPath, "utf8")) as PricePoint[];
      return { ...base, history: Array.isArray(history) ? history : [] };
    }
  } catch {
    /* ignore missing fallback history */
  }
  return { ...base, history: [] };
}

export function getAllTrustData(): TrustData[] {
  return trusts.map((t) => getTrustData(t.isin)!).filter(Boolean);
}

export function getTrustsByType(type: TrustType): TrustData[] {
  return getAllTrustData().filter((d) => d.trust.type === type);
}

/**
 * Safely read candidate/pipeline/excluded trusts from data/candidates.json.
 * Never throws if data/candidates.json has not been generated yet.
 */
export function getCandidates(
  statusFilter?: CandidateStatus | CandidateStatus[]
): CandidateTrust[] {
  try {
    const filePath = join(process.cwd(), "data", "candidates.json");
    if (!existsSync(filePath)) return [];
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as CandidatesFile | CandidateTrust[];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.candidates)
      ? parsed.candidates
      : [];
    if (!statusFilter) return list;
    const allowed = Array.isArray(statusFilter) ? statusFilter : [statusFilter];
    return list.filter((c) => allowed.includes(c.status));
  } catch {
    return [];
  }
}

export function getPipelineCandidates(): CandidateTrust[] {
  return getCandidates("pipeline");
}

export interface TrustClassificationMeta {
  label: string;
  shortLabel: string;
  circularRef: string;
  effectiveDate: string;
  note: string;
}

/** SEBI regulatory classification metadata (Nov 2025 REIT equity-related circular). */
export function getTrustClassification(type: TrustType): TrustClassificationMeta {
  if (type === "REIT") {
    return {
      label: "Equity-Related Hybrid (SEBI Nov 2025)",
      shortLabel: "Equity-Related",
      circularRef: "SEBI/HO/24/13/12(1)2025-IMD-POD-2/I/157/2025",
      effectiveDate: "2026-01-01",
      note: "Reclassified as equity-related for Mutual Funds & SIFs from 1 Jan 2026 (eligible for equity indices from 1 Jul 2026).",
    };
  }
  return {
    label: "Hybrid InvIT",
    shortLabel: "Hybrid",
    circularRef: "SEBI/HO/DDHS-PoD-2/P/CIR/2025/99",
    effectiveDate: "2025-07-11",
    note: "Hybrid infrastructure investment trust (not included in the REIT equity-related reclassification).",
  };
}
