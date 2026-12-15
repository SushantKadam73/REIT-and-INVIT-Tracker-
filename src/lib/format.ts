// Indian number formatting helpers.
// Everything the user sees goes through these — no raw toLocaleString("en-US").

/**
 * Format a rupee amount in Indian style with lakh/crore grouping.
 * 1234.5 -> "₹1,234.50"
 * 123456 -> "₹1.23 lakh"
 * 415220000000 -> "₹41,522 cr"
 */
export function formatINR(
  value: number | null | undefined,
  opts: { decimals?: number; compact?: boolean } = {}
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const { decimals = 2, compact = false } = opts;
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";

  if (compact) {
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 0 })} cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} lakh`;
  }
  return `${sign}₹${abs.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/** Format a value already expressed in ₹ crores (e.g. 73990 -> "₹73,990 cr"). */
export function formatCr(valueCr: number | null | undefined, decimals = 0): string {
  if (valueCr == null || !Number.isFinite(valueCr)) return "—";
  const sign = valueCr < 0 ? "−" : "";
  const abs = Math.abs(valueCr);
  return `${sign}₹${abs.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} cr`;
}

/** Format a coverage ratio (e.g. 1.18 -> "1.18x"). */
export function formatCoverage(ratio: number | null | undefined, decimals = 2): string {
  if (ratio == null || !Number.isFinite(ratio)) return "—";
  return `${ratio.toFixed(decimals)}x`;
}

/** Format a number with Indian digit grouping (lakhs/crores), no currency symbol. */
export function formatNum(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Format a percentage value (input is already in percent, e.g. 6.5 for +6.50%). */
export function formatPct(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(decimals)}%`;
}

/** Format a plain percentage without forcing a + sign. */
export function formatPctPlain(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(decimals)}%`;
}

/** Parse an ISO date (YYYY-MM-DD or full ISO timestamp) strictly; returns null when invalid. */
export function parseIsoDate(iso: string | null | undefined): Date | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  const datePrefix = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (!datePrefix) return null;

  const y = Number(datePrefix[1]);
  const m = Number(datePrefix[2]);
  const day = Number(datePrefix[3]);
  const utc = new Date(Date.UTC(y, m - 1, day));
  if (
    utc.getUTCFullYear() !== y ||
    utc.getUTCMonth() !== m - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00+05:30`);
  }
  try {
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

/** Format an ISO date as "07 Sep 2026" (IST). Never returns "Invalid Date". */
export function formatDate(iso: string | null | undefined): string {
  const d = parseIsoDate(iso);
  if (!d) return iso && iso.trim() ? iso : "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** How many days old an ISO date is (for stale-data badges). */
export function daysSince(
  iso: string | null | undefined,
  referenceDate?: string | Date
): number | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  const ref =
    referenceDate instanceof Date
      ? referenceDate
      : typeof referenceDate === "string"
      ? parseIsoDate(referenceDate) ?? new Date()
      : new Date();
  return Math.floor((ref.getTime() - d.getTime()) / 86400000);
}

/** Parse a user-entered amount that may contain lakh/crore words or commas. */
export function parseINRInput(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[₹,\s]/g, "").toLowerCase();
  const lakhMatch = cleaned.match(/^([\d.]+)l(akh)?s?$/);
  if (lakhMatch) return parseFloat(lakhMatch[1]) * 1e5;
  const crMatch = cleaned.match(/^([\d.]+)cr(ore)?s?$/);
  if (crMatch) return parseFloat(crMatch[1]) * 1e7;
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}
