/**
 * Strict ISO date, Indian announcement date, and FY/quarter normalization helpers.
 */

const MONTH_MAP = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

export function isValidIsoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function buildIso(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1990 || y > 2100) return null;
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidIsoDate(iso) ? iso : null;
}

function expandTwoDigitYear(yy) {
  const n = Number(yy);
  if (!Number.isInteger(n)) return null;
  return n >= 80 ? 1900 + n : 2000 + n;
}

/**
 * Parse diverse Indian/NSE date formats into strict YYYY-MM-DD, or null if invalid.
 * Never truncates strings (fixes the '16-Sep-202' slicing bug).
 */
export function parseIsoDate(raw) {
  if (raw == null) return null;
  const s = String(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || /^[-–—]+$/.test(s) || /^n\/?a$/i.test(s)) return null;

  // 1) Leading ISO date (YYYY-MM-DD or YYYY-MM-DD HH:MM:SS / T...)
  const isoPrefix = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoPrefix) {
    return buildIso(isoPrefix[1], isoPrefix[2], isoPrefix[3]);
  }

  // 2) DD-MMM-YYYY / DD MMM YYYY / DD-MMM-YY / DDth MMM YYYY (e.g. "16-Sep-2026 19:34:16", "28-Oct-26", "28th Aug 26")
  const dmyText = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-\/\.]+([A-Za-z]+)[\s,\-\/\.]+(\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/i);
  if (dmyText) {
    const mon = MONTH_MAP[dmyText[2].toLowerCase()];
    if (mon) {
      const yr = dmyText[3].length === 2 ? expandTwoDigitYear(dmyText[3]) : Number(dmyText[3]);
      return buildIso(yr, mon, dmyText[1]);
    }
  }

  // 3) Month DD, YYYY (e.g. "October 22, 2026", "Oct 22 2026")
  const mdyText = s.match(/^([A-Za-z]+)[\s\-\.]+(\d{1,2})(?:st|nd|rd|th)?[\s,]+(\d{2,4})$/i);
  if (mdyText) {
    const mon = MONTH_MAP[mdyText[1].toLowerCase()];
    if (mon) {
      const yr = mdyText[3].length === 2 ? expandTwoDigitYear(mdyText[3]) : Number(mdyText[3]);
      return buildIso(yr, mon, mdyText[2]);
    }
  }

  // 4) Numeric DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyNum = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmyNum) {
    const yr = dmyNum[3].length === 2 ? expandTwoDigitYear(dmyNum[3]) : Number(dmyNum[3]);
    return buildIso(yr, dmyNum[2], dmyNum[1]);
  }

  return null;
}

export function toFullFyYear(fyToken) {
  const s = String(fyToken || "").trim();
  // "2026-27" or "2026-2027" -> 2027
  const range4 = s.match(/^(\d{4})\s*[-–\/]\s*(\d{2,4})$/);
  if (range4) {
    const start = Number(range4[1]);
    const endRaw = range4[2];
    const end = endRaw.length === 2 ? Math.floor(start / 100) * 100 + Number(endRaw) : Number(endRaw);
    return end;
  }
  // "26-27" or "25-26" -> 2027 / 2026
  const range2 = s.match(/^(\d{2})\s*[-–\/]\s*(\d{2})$/);
  if (range2) {
    return 2000 + Number(range2[2]);
  }
  // "2027" -> 2027
  if (/^\d{4}$/.test(s)) return Number(s);
  // "27" -> 2027
  if (/^\d{2}$/.test(s)) return 2000 + Number(s);
  return null;
}

/**
 * Normalize FY/quarter expressions into canonical:
 *   { quarter: "Q2 FY2027", fy: "FY2027", qNum: 2, fyNum: 2027, tranche: null | "Aug" }
 */
export function normalizeQuarterFy(raw) {
  if (!raw) return null;
  const s = String(raw).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  // Pattern A: "Q1 FY27", "Q2 FY2027", "2Q FY2027", "Q1-FY26"
  let m = s.match(/\b(?:Q([1-4])|([1-4])Q)\s*[-–]?\s*FY\s*['’]?(\d{2,4}(?:\s*[-–\/]\s*\d{2,4})?)(?:\s+(Aug|Sep|Oct|Nov|Dec|Jan|Feb|Mar|Apr|May|Jun|Jul|[A-Z0-9]+))?/i);
  if (m) {
    const qNum = Number(m[1] || m[2]);
    const fyNum = toFullFyYear(m[3]);
    if (qNum >= 1 && qNum <= 4 && fyNum) {
      const tranche = m[4] && !/^(?:FY|Q\d|ended|ending)$/i.test(m[4]) ? m[4] : null;
      return {
        quarter: `Q${qNum} FY${fyNum}`,
        fy: `FY${fyNum}`,
        qNum,
        fyNum,
        tranche,
      };
    }
  }

  // Pattern B: "FY 2026-27 Q2", "FY25-26 Q4", "FY 24-25 Q1 Aug"
  m = s.match(/\bFY\s*['’]?(\d{2,4}(?:\s*[-–\/]\s*\d{2,4})?)\s*[-–,]?\s*(?:Q([1-4])|([1-4])Q)(?:\s+(Aug|Sep|Oct|Nov|Dec|Jan|Feb|Mar|Apr|May|Jun|Jul))?/i);
  if (m) {
    const fyNum = toFullFyYear(m[1]);
    const qNum = Number(m[2] || m[3]);
    if (qNum >= 1 && qNum <= 4 && fyNum) {
      return {
        quarter: `Q${qNum} FY${fyNum}`,
        fy: `FY${fyNum}`,
        qNum,
        fyNum,
        tranche: m[4] || null,
      };
    }
  }

  // Pattern C: "quarter [and half year] ended September 30, 2026" or "30th June, 2026" or "period ended March 31, 2026"
  const periodMatch =
    s.match(/(?:quarter|period|three\s+months)[^.\n]{0,60}?ended\s+(?:on\s+)?([A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+\d{4}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i) ||
    s.match(/(?:quarter|period)\s+ended\s+([A-Za-z]+)\s+(\d{4})/i);

  if (periodMatch) {
    if (periodMatch[2] && /^\d{4}$/.test(periodMatch[2])) {
      const mon = Number(MONTH_MAP[periodMatch[1].toLowerCase()] || 0);
      const yr = Number(periodMatch[2]);
      if (mon && yr) return quarterFromEndMonth(yr, mon);
    } else {
      const iso = parseIsoDate(periodMatch[1]);
      if (iso) {
        const [yr, mon] = iso.split("-").map(Number);
        return quarterFromEndMonth(yr, mon);
      }
    }
  }

  return null;
}

function quarterFromEndMonth(year, month) {
  // Indian FY runs Apr-Mar:
  // Q1 ends Jun (month 6, or Apr-Jun 4..6) -> FY = year + 1
  // Q2 ends Sep (month 9, or Jul-Sep 7..9) -> FY = year + 1
  // Q3 ends Dec (month 12, or Oct-Dec 10..12) -> FY = year + 1
  // Q4 ends Mar (month 3, or Jan-Mar 1..3) -> FY = year
  let qNum;
  let fyNum;
  if (month >= 4 && month <= 6) {
    qNum = 1;
    fyNum = year + 1;
  } else if (month >= 7 && month <= 9) {
    qNum = 2;
    fyNum = year + 1;
  } else if (month >= 10 && month <= 12) {
    qNum = 3;
    fyNum = year + 1;
  } else {
    qNum = 4;
    fyNum = year;
  }
  return {
    quarter: `Q${qNum} FY${fyNum}`,
    fy: `FY${fyNum}`,
    qNum,
    fyNum,
    tranche: null,
  };
}

export function parseCanonicalQuarter(quarterStr) {
  if (typeof quarterStr !== "string") return null;
  const m = quarterStr.trim().match(/^Q([1-4])\s+FY(\d{4})$/);
  if (!m) return null;
  return { qNum: Number(m[1]), fyNum: Number(m[2]) };
}

export function compareDistributionsChronological(a, b) {
  const pa = parseCanonicalQuarter(a?.quarter) || normalizeQuarterFy(a?.quarter);
  const pb = parseCanonicalQuarter(b?.quarter) || normalizeQuarterFy(b?.quarter);
  if (pa && pb) {
    if (pa.fyNum !== pb.fyNum) return pa.fyNum - pb.fyNum;
    if (pa.qNum !== pb.qNum) return pa.qNum - pb.qNum;
  }
  const da = a?.recordDate || a?.exDate || "";
  const db = b?.recordDate || b?.exDate || "";
  return da.localeCompare(db);
}
