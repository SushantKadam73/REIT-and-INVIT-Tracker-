/**
 * Shared HTML table extraction, entity decoding, date/period normalization,
 * eventKey building, and hardened Board-Outcome / Form 64B/77 PDF parser utilities.
 */

import { parseIsoDate, normalizeQuarterFy } from "../lib/dates.mjs";

const NAMED_ENTITIES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  ndash: "-",
  mdash: "-",
  minus: "-",
  rupee: "₹",
};

export function decodeHtmlEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (full, name) => NAMED_ENTITIES[name.toLowerCase()] ?? full);
}

export function stripTags(html) {
  if (!html) return "";
  return decodeHtmlEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractLinks(html, baseUrl = null) {
  const out = [];
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let href = decodeHtmlEntities(m[1]).trim();
    if (baseUrl && href && !/^https?:\/\//i.test(href)) {
      try {
        href = new URL(href, baseUrl).href;
      } catch {
        /* keep relative */
      }
    }
    out.push({ href, text: stripTags(m[2]) });
  }
  return out;
}

export function extractBalancedBlocks(html, startRe) {
  const blocks = [];
  const flags = startRe.flags.includes("g") ? startRe.flags : `${startRe.flags}g`;
  const re = new RegExp(startRe.source, flags);
  let m;
  while ((m = re.exec(html)) !== null) {
    const startIdx = m.index;
    const tagRe = /<\/?div\b[^>]*>/gi;
    tagRe.lastIndex = startIdx;
    let depth = 0;
    let endIdx = -1;
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      if (tm[0].startsWith("</")) {
        depth--;
        if (depth === 0) {
          endIdx = tm.index + tm[0].length;
          break;
        }
      } else {
        depth++;
      }
    }
    if (endIdx > startIdx) {
      blocks.push(html.slice(startIdx, endIdx));
      re.lastIndex = endIdx;
    }
  }
  return blocks;
}

/**
 * Extract all <table> elements into `{ rows: string[][], links: string[][][], rawHtml }`.
 * Preserves empty cells accurately.
 */
export function extractHtmlTables(html, baseUrl = null) {
  const tables = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tm;
  while ((tm = tableRe.exec(html)) !== null) {
    const tableHtml = tm[1];
    const rows = [];
    const links = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm;
    while ((rm = trRe.exec(tableHtml)) !== null) {
      const rowHtml = rm[1];
      const cells = [];
      const rowLinks = [];
      const cellRe = /<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi;
      let cm;
      while ((cm = cellRe.exec(rowHtml)) !== null) {
        cells.push(stripTags(cm[2]));
        rowLinks.push(extractLinks(cm[2], baseUrl).map((l) => l.href));
      }
      if (cells.length > 0) {
        rows.push(cells);
        links.push(rowLinks);
      }
    }
    if (rows.length > 0) {
      tables.push({ rows, links, rawHtml: tm[0] });
    }
  }
  return tables;
}

/**
 * Parse a numeric cell value.
 * Returns { value: number | null, explicitZero: boolean }.
 * explicitZero is true when the cell explicitly says "-", "–", "Nil", or "0".
 */
export function parseCellNum(raw) {
  if (raw == null) return { value: null, explicitZero: false };
  const s = String(raw)
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return { value: null, explicitZero: false };
  if (/^(?:[-–—]+|nil|na|n\.a\.)$/i.test(s)) {
    return { value: null, explicitZero: /^[-–—]+$|^nil$/i.test(s) };
  }
  const cleaned = s.replace(/[₹,\s]|rs\.?|inr/gi, "").replace(/^\((.+)\)$/, "-$1");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { value: null, explicitZero: false };
  return { value: n, explicitZero: n === 0 };
}

export function roundDpu(n) {
  if (n == null || !Number.isFinite(n)) return null;
  return Math.round(n * 100000) / 100000;
}

export function makeEventKey(symbol, fy, quarter, tranche = null) {
  const base = `${symbol}::${fy}::${quarter}`;
  return tranche ? `${base}::${tranche}` : base;
}

export function sumsToTotal(row, tolerance = 0.02) {
  if (!row || row.totalDPU == null || !Number.isFinite(row.totalDPU)) return false;
  const parts = [row.interest, row.dividend, row.returnOfCapital, row.directRent, row.other].filter(
    (x) => x != null && Number.isFinite(x)
  );
  if (parts.length === 0) return false;
  const sum = parts.reduce((a, b) => a + b, 0);
  return Math.abs(sum - row.totalDPU) <= tolerance;
}

/**
 * Finalize a parsed distribution row:
 * - Verifies component sum within ₹0.02.
 * - If complete: missing/dashed core components (interest/dividend/returnOfCapital/other) are 0;
 *   directRent stays null unless present.
 * - If incomplete: marks status="partial_split", keeps ONLY genuinely non-null components,
 *   never coerces unknown fields to 0!
 */
export function finalizeParsedRow(symbol, raw, sourceUrl, options = {}) {
  const periodInfo = raw._periodInfo || normalizeQuarterFy(raw.quarter) || normalizeQuarterFy(raw.period);
  const quarter = periodInfo?.quarter ?? (raw.quarter && /^Q[1-4]\s+FY\d{4}$/.test(raw.quarter) ? raw.quarter : null);
  const fy = periodInfo?.fy ?? (raw.fy && /^FY\d{4}$/.test(raw.fy) ? raw.fy : null);
  const tranche = raw.tranche ?? periodInfo?.tranche ?? null;

  const totalDPU = roundDpu(raw.totalDPU);
  const interest = roundDpu(raw.interest);
  const dividend = roundDpu(raw.dividend);
  const returnOfCapital = roundDpu(raw.returnOfCapital);
  const directRent = roundDpu(raw.directRent);
  const other = roundDpu(raw.other);

  const candidate = {
    eventKey: quarter && fy ? makeEventKey(symbol, fy, quarter, tranche) : null,
    quarter,
    fy,
    totalDPU,
    interest,
    dividend,
    returnOfCapital,
    ...(directRent != null ? { directRent } : {}),
    other,
    recordDate: raw.recordDate ? parseIsoDate(raw.recordDate) || (isIsoLike(raw.recordDate) ? raw.recordDate : null) : null,
    exDate: raw.exDate ? parseIsoDate(raw.exDate) || (isIsoLike(raw.exDate) ? raw.exDate : null) : null,
    paymentDate: raw.paymentDate ? parseIsoDate(raw.paymentDate) || (isIsoLike(raw.paymentDate) ? raw.paymentDate : null) : null,
    sourceUrl: sourceUrl || raw.sourceUrl || null,
    status: "partial_split",
    revision: raw.revision || 1,
    supersededUrls: Array.isArray(raw.supersededUrls) ? raw.supersededUrls : [],
  };

  if (tranche) {
    candidate.note = raw.note ? `${raw.note}; Tranche ${tranche}` : `Tranche: ${tranche}`;
  } else if (raw.note) {
    candidate.note = raw.note;
  }

  const complete = sumsToTotal(candidate, options.tolerance ?? 0.02);
  if (complete) {
    candidate.status = "complete";
    if (candidate.interest == null) candidate.interest = 0;
    if (candidate.dividend == null) candidate.dividend = 0;
    if (candidate.returnOfCapital == null) candidate.returnOfCapital = 0;
    if (candidate.other == null) candidate.other = 0;
  } else {
    candidate.status = "partial_split";
    // Never leave coerced 0s on an incomplete split unless explicitly non-zero parsed value
    // Wait: if interest=1.20 is known on a 2.30 total, keep interest=1.20 and keep others null!
    // If NO non-zero component matched (or all matched were 0 with totalDPU > 0), keep all null.
    const positiveKnown = [candidate.interest, candidate.dividend, candidate.returnOfCapital, candidate.directRent, candidate.other].some(
      (v) => v != null && v > 0
    );
    if (!positiveKnown) {
      candidate.interest = null;
      candidate.dividend = null;
      candidate.returnOfCapital = null;
      delete candidate.directRent;
      candidate.other = null;
    }
    if (!candidate.note) {
      candidate.note = "split unavailable — format not recognised";
    }
  }

  return candidate;
}

function isIsoLike(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/**
 * Default column header matchers for standard horizontal HTML distribution tables.
 */
export function matchDistributionColumns(headers) {
  const map = {};
  headers.forEach((h, idx) => {
    const label = String(h || "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!label) return;
    if (map.period == null && /(?:quarter\s*ended|^period$|^quarter$|distribution\s*period)/i.test(label) && !/period\s*ended/i.test(label)) {
      map.period = idx;
    } else if (map.period == null && /^period\s*ended$/i.test(label) && headers.every((x) => !/quarter/i.test(x))) {
      map.period = idx;
    } else if (map.recordDate == null && /record\s*date/i.test(label)) {
      map.recordDate = idx;
    } else if (map.exDate == null && /ex[\s\-]*date/i.test(label)) {
      map.exDate = idx;
    } else if (map.paymentDate == null && /(?:payment|payout|dispatch)\s*date/i.test(label)) {
      map.paymentDate = idx;
    } else if (map.interest == null && /^interest/i.test(label)) {
      map.interest = idx;
    } else if (map.dividend == null && /^dividend/i.test(label)) {
      map.dividend = idx;
    } else if (
      map.returnOfCapital == null &&
      /(?:return\s*of\s*capital|capital\s*repayment|repayment\s*of\s*(?:spv\s*)?(?:level\s*)?debt|amorti[sz]ation)/i.test(label)
    ) {
      map.returnOfCapital = idx;
    } else if (map.directRent == null && /(?:direct\s*rent|rental\s*income)/i.test(label)) {
      map.directRent = idx;
    } else if (map.other == null && /^other/i.test(label)) {
      map.other = idx;
    } else if (map.total == null && /total\s*(?:distribution|dpu|payout)?/i.test(label) && !/cumulative/i.test(label)) {
      map.total = idx;
    }
  });
  return map;
}

export function parseHorizontalHtmlTable(symbol, table, sourceUrl) {
  const { rows } = table;
  let headerIdx = -1;
  let colMap = null;
  for (let i = 0; i < Math.min(rows.length, 4); i++) {
    const m = matchDistributionColumns(rows[i]);
    if (m.period != null && m.total != null && (m.interest != null || m.dividend != null || m.returnOfCapital != null)) {
      headerIdx = i;
      colMap = m;
      break;
    }
  }
  if (headerIdx < 0 || !colMap) return [];

  const out = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const periodRaw = row[colMap.period];
    const periodInfo = normalizeQuarterFy(periodRaw);
    if (!periodInfo) continue;

    const total = parseCellNum(row[colMap.total]).value;
    if (total == null) continue;

    const intCell = colMap.interest != null ? parseCellNum(row[colMap.interest]) : { value: null };
    const divCell = colMap.dividend != null ? parseCellNum(row[colMap.dividend]) : { value: null };
    const rocCell = colMap.returnOfCapital != null ? parseCellNum(row[colMap.returnOfCapital]) : { value: null };
    const rentCell = colMap.directRent != null ? parseCellNum(row[colMap.directRent]) : { value: null };
    const othCell = colMap.other != null ? parseCellNum(row[colMap.other]) : { value: null };

    const parsed = finalizeParsedRow(
      symbol,
      {
        _periodInfo: periodInfo,
        totalDPU: total,
        interest: intCell.value ?? (intCell.explicitZero ? 0 : null),
        dividend: divCell.value ?? (divCell.explicitZero ? 0 : null),
        returnOfCapital: rocCell.value ?? (rocCell.explicitZero ? 0 : null),
        directRent: rentCell.value ?? (rentCell.explicitZero ? 0 : null),
        other: othCell.value ?? (othCell.explicitZero ? 0 : null),
        recordDate: colMap.recordDate != null ? parseIsoDate(row[colMap.recordDate]) : null,
        exDate: colMap.exDate != null ? parseIsoDate(row[colMap.exDate]) : null,
        paymentDate: colMap.paymentDate != null ? parseIsoDate(row[colMap.paymentDate]) : null,
      },
      sourceUrl
    );
    out.push(parsed);
  }
  return out;
}

// ---------------- Hardened Board-Outcome & Form 64B/77 PDF Parsing ----------------

const DATE_TOKEN_RE =
  "(\\d{1,2}(?:st|nd|rd|th)?[\\s\\-\\/\\.]+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[\\s,\\-\\/\\.]+\\d{2,4}|(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[\\s\\-\\.]+\\d{1,2}(?:st|nd|rd|th)?[\\s,]+\\d{2,4}|\\d{1,2}[\\/\\-\\.]\\d{1,2}[\\/\\-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})";

export function extractPdfDates(text) {
  const flat = String(text || "").replace(/\s+/g, " ");
  const pickDate = (patterns) => {
    for (const re of patterns) {
      const m = flat.match(re);
      if (m && m[1]) {
        const iso = parseIsoDate(m[1]);
        if (iso) return iso;
      }
    }
    return null;
  };

  const recordDate = pickDate([
    new RegExp(`record\\s+date[^.\\n]{0,80}?${DATE_TOKEN_RE}`, "i"),
    new RegExp(`${DATE_TOKEN_RE}[^.\\n]{0,40}?as\\s+(?:the\\s+)?record\\s+date`, "i"),
  ]);

  const exDate = pickDate([
    new RegExp(`ex[\\s\\-]*(?:distribution\\s+)?date[^.\\n]{0,60}?${DATE_TOKEN_RE}`, "i"),
  ]);

  const paymentDate = pickDate([
    new RegExp(`(?:payment\\s+date|date\\s+of\\s+payment|distribution\\s+payment)[^.\\n]{0,60}?${DATE_TOKEN_RE}`, "i"),
    new RegExp(`(?:paid|credited|dispatched)\\s+(?:to\\s+unitholders\\s+)?(?:on\\s+or\\s+before|by|on)\\s+${DATE_TOKEN_RE}`, "i"),
  ]);

  return { recordDate, exDate, paymentDate };
}

function extractPerUnitNumberFromLine(line, totalHint = null) {
  // Remove percentages, section numbers like 10(23FD), 115-O, 194LBA, 64B, 393(1), dates
  const sanitized = line
    .replace(/\b\d+(?:\.\d+)?\s*%/g, " ")
    .replace(/\b(?:u\/s|section|sec\.?|rule|form)\s*[0-9A-Za-z\(\)\-\/]+/gi, " ")
    .replace(/\b\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}\b/g, " ")
    .replace(/\b20\d{2}\b/g, " ");

  const nums = [];
  const re = /(?:₹|Rs\.?|INR)?\s*([0-9]+(?:\.[0-9]+)?)/gi;
  let m;
  while ((m = re.exec(sanitized)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) nums.push(val);
  }
  if (nums.length === 0) return null;
  if (nums.length === 1) {
    // Reject obvious crores/aggregate totals if totalHint is small per-unit
    if (totalHint != null && nums[0] > Math.max(totalHint * 2, 100)) return null;
    return nums[0];
  }
  // If multiple numbers appear on a table row (e.g. "Total Rs Cr | Per Unit Rs"),
  // prefer the rightmost plausible per-unit number <= totalHint * 1.05 (or <= 100 if no hint).
  const cap = totalHint != null ? totalHint * 1.05 : 100;
  for (let i = nums.length - 1; i >= 0; i--) {
    if (nums[i] <= cap) return nums[i];
  }
  return null;
}

/**
 * Hardened single-notice Board-Outcome PDF parser combining tabular line extraction + prose patterns.
 */
export function parseBoardOutcomePdf(text, filing = {}, customPatterns = {}) {
  if (!text || typeof text !== "string") return {};
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const flat = lines.join(" ");

  const isForm64B = /\bform\s*(?:no\.?\s*)?(?:64b|77)\b|rule\s*12ca/i.test(
    `${filing.desc || ""} ${filing.pdfUrl || ""} ${flat.slice(0, 1500)}`
  );

  // 1) Quarter / FY
  let periodInfo = null;
  for (const src of [flat, filing.desc || ""]) {
    periodInfo = normalizeQuarterFy(src);
    if (periodInfo) break;
  }

  // 2) Total DPU
  const NUM_RE = "(?:₹|Rs\\.?|INR)?\\s*([0-9]+(?:\\.[0-9]+)?)";
  const totalPatterns = [
    ...(customPatterns.total || []),
    new RegExp(`(?:total|aggregate)\\s+distribution(?:\\s+amount)?[^.\\n]{0,60}?${NUM_RE}\\s*(?:per\\s+(?:unit|issued\\s+unit)|\\/?\\s*unit)`, "i"),
    new RegExp(`distribution\\s+of\\s+${NUM_RE}\\s*(?:per\\s+(?:unit|issued\\s+unit)|\\/?\\s*unit)`, "i"),
    new RegExp(`declared\\s+(?:a\\s+)?distribution\\s+of\\s+${NUM_RE}`, "i"),
  ];
  let totalDPU = null;
  for (const re of totalPatterns) {
    const m = flat.match(re);
    if (m && m[1] != null) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0 && val < 500) {
        totalDPU = val;
        break;
      }
    }
  }
  if (totalDPU == null) {
    for (const line of lines) {
      if (/^(?:total|aggregate)\s*(?:distribution)?(?:\s*\(|$|\s*:|\s+Rs|\s+INR)/i.test(line) && !/crore|million|lakhs/i.test(line)) {
        const val = extractPerUnitNumberFromLine(line);
        if (val != null && val > 0 && val < 500) {
          totalDPU = val;
          break;
        }
      }
    }
  }

  // 3) Tabular line scan (handles multi-row splits like Dividend taxable + exempt)
  let interest = null;
  let dividendParts = [];
  let rocParts = [];
  let directRent = null;
  let other = null;

  for (const line of lines) {
    // Skip preamble sentences > 160 chars in tabular pass
    if (line.length > 160) continue;

    if (/^interest(?:\s+income|\s+component|\s*\(|$|\s*:)/i.test(line) || /\bas\s+interest\b/i.test(line)) {
      const v = extractPerUnitNumberFromLine(line, totalDPU);
      if (v != null && interest == null) interest = v;
    } else if (/^dividend(?:\s+income|\s+component|\s*\(|$|\s*:|\s*u\/s)/i.test(line) || /\bas\s+dividend\b/i.test(line)) {
      const v = extractPerUnitNumberFromLine(line, totalDPU);
      if (v != null) dividendParts.push(v);
    } else if (
      /(?:return\s+of\s+capital|capital\s+repayment|repayment\s+of\s+(?:spv\s+)?debt|amorti[sz]ation\s+of\s+(?:spv\s+)?(?:level\s+)?debt)/i.test(line) &&
      !/^total/i.test(line)
    ) {
      const v = extractPerUnitNumberFromLine(line, totalDPU);
      if (v != null) rocParts.push(v);
    } else if (/(?:direct\s+rent|rental\s+income|rent\s+income)/i.test(line)) {
      const v = extractPerUnitNumberFromLine(line, totalDPU);
      if (v != null && directRent == null) directRent = v;
    } else if (/^(?:other|others|treasury)\s*(?:income|component)?(?:\s*\(|$|\s*:)/i.test(line)) {
      const v = extractPerUnitNumberFromLine(line, totalDPU);
      if (v != null && other == null) other = v;
    }
  }

  let dividend = dividendParts.length > 0 ? roundDpu(dividendParts.reduce((a, b) => a + b, 0)) : null;
  let returnOfCapital = rocParts.length > 0 ? roundDpu(rocParts.reduce((a, b) => a + b, 0)) : null;

  // 4) Prose fallback when tabular scan missed fields
  const pickProse = (res) => {
    for (const re of res) {
      const m = flat.match(re);
      if (m && m[1] != null) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && (totalDPU == null || val <= totalDPU + 0.05)) return val;
      }
    }
    return null;
  };

  if (interest == null) {
    interest = pickProse([
      new RegExp(`interest(?:\\s+income)?(?:\\s+component)?[^.\\n;]{0,40}?${NUM_RE}\\s*(?:per\\s+unit|\\/?\\s*unit)`, "i"),
      new RegExp(`in\\s+the\\s+form\\s+of\\s+interest[^.\\n;]{0,30}?${NUM_RE}`, "i"),
    ]);
  }
  if (dividend == null) {
    dividend = pickProse([
      new RegExp(`dividend(?:\\s+income)?(?:\\s+component)?[^.\\n;]{0,40}?${NUM_RE}\\s*(?:per\\s+unit|\\/?\\s*unit)`, "i"),
      new RegExp(`in\\s+the\\s+form\\s+of\\s+dividend[^.\\n;]{0,30}?${NUM_RE}`, "i"),
    ]);
  }
  if (returnOfCapital == null) {
    returnOfCapital = pickProse([
      new RegExp(`(?:return\\s+of\\s+capital|capital\\s+repayment|repayment\\s+of\\s+(?:spv\\s+)?debt|amorti[sz]ation\\s+of\\s+(?:spv\\s+)?debt)[^.\\n;]{0,45}?${NUM_RE}\\s*(?:per\\s+unit|\\/?\\s*unit)`, "i"),
      new RegExp(`in\\s+the\\s+form\\s+of\\s+(?:return\\s+of\\s+capital|repayment\\s+of\\s+(?:spv\\s+)?debt)[^.\\n;]{0,30}?${NUM_RE}`, "i"),
    ]);
  }
  if (directRent == null) {
    directRent = pickProse([
      new RegExp(`(?:direct\\s+rent|rental\\s+income)[^.\\n;]{0,40}?${NUM_RE}\\s*(?:per\\s+unit|\\/?\\s*unit)`, "i"),
    ]);
  }
  if (other == null) {
    other = pickProse([
      new RegExp(`other\\s+income[^.\\n;]{0,40}?${NUM_RE}\\s*(?:per\\s+unit|\\/?\\s*unit)`, "i"),
    ]);
  }

  const dates = extractPdfDates(flat);

  return {
    totalDPU,
    interest,
    dividend,
    returnOfCapital,
    directRent,
    other,
    quarter: periodInfo?.quarter ?? null,
    fy: periodInfo?.fy ?? null,
    tranche: periodInfo?.tranche ?? null,
    recordDate: dates.recordDate,
    exDate: dates.exDate,
    paymentDate: dates.paymentDate,
    isForm64B,
  };
}

/**
 * Extract multiple quarterly rows from a cumulative PDF schedule or Form 64B/77 PDF text.
 */
export function extractMultiQuarterRowsFromPdf(text) {
  if (!text || typeof text !== "string") return [];
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const rows = [];

  for (const line of lines) {
    const pInfo = normalizeQuarterFy(line);
    if (!pInfo) continue;

    // Look for numeric columns on the same line (at least 2 numbers: component(s) + total, or total)
    const stripped = line
      .replace(/\b(?:Q[1-4]|[1-4]Q)\s*[-–]?\s*FY\s*['’]?\d{2,4}(?:\s*[-–\/]\s*\d{2,4})?/gi, " ")
      .replace(/\bFY\s*['’]?\d{2,4}(?:\s*[-–\/]\s*\d{2,4})?\s*[-–,]?\s*(?:Q[1-4]|[1-4]Q)/gi, " ");

    // Extract dates on the line first
    const lineDates = [];
    const dateMatches = stripped.matchAll(new RegExp(DATE_TOKEN_RE, "gi"));
    let withoutDates = stripped;
    for (const dm of dateMatches) {
      const iso = parseIsoDate(dm[1]);
      if (iso) {
        lineDates.push(iso);
        withoutDates = withoutDates.replace(dm[0], " ");
      }
    }

    const nums = [...withoutDates.matchAll(/(?:^|\s)([0-9]+(?:\.[0-9]+)?|-|–)(?=\s|$)/g)].map((m) =>
      m[1] === "-" || m[1] === "–" ? 0 : Number(m[1])
    );

    // Heuristic for standard 5-number schedule: interest, dividend, roc, other, total (or 4-number: int, div, roc, total)
    if (nums.length >= 5) {
      const [interest, dividend, returnOfCapital, other, totalDPU] = nums.slice(0, 5);
      if (Number.isFinite(totalDPU) && Math.abs(interest + dividend + returnOfCapital + other - totalDPU) <= 0.02) {
        rows.push({
          quarter: pInfo.quarter,
          fy: pInfo.fy,
          tranche: pInfo.tranche,
          interest,
          dividend,
          returnOfCapital,
          other,
          totalDPU,
          recordDate: lineDates[0] || null,
          exDate: lineDates[1] || null,
          paymentDate: lineDates[2] || null,
        });
      }
    } else if (nums.length === 4) {
      const [interest, dividend, returnOfCapital, totalDPU] = nums;
      if (Number.isFinite(totalDPU) && Math.abs(interest + dividend + returnOfCapital - totalDPU) <= 0.02) {
        rows.push({
          quarter: pInfo.quarter,
          fy: pInfo.fy,
          tranche: pInfo.tranche,
          interest,
          dividend,
          returnOfCapital,
          other: 0,
          totalDPU,
          recordDate: lineDates[0] || null,
          exDate: lineDates[1] || null,
          paymentDate: lineDates[2] || null,
        });
      }
    }
  }

  return rows;
}
