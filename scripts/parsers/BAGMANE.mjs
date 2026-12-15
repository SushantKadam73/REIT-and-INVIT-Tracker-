/**
 * BAGMANE (Bagmane Prime Office REIT) — HTML IR table & PDF parser.
 * IR source: https://www.bagmanereit.com/investors/distribution-overview/
 */

import {
  extractHtmlTables,
  parseHorizontalHtmlTable,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";

export const SYMBOL = "BAGMANE";
export const IR_URL = "https://www.bagmanereit.com/investors/distribution-overview/";

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;
  const tables = extractHtmlTables(html, sourceUrl);
  for (const t of tables) {
    const h = (t.rows[0] || []).join(" ").toLowerCase();
    if (h.includes("unclaimed") || h.includes("ipef")) continue;
    if (h.includes("quarter ended") && h.includes("interest") && h.includes("dividend") && h.includes("total")) {
      const parsed = parseHorizontalHtmlTable(SYMBOL, t, sourceUrl);
      if (parsed.length > 0) return parsed;
    }
  }
  return [];
}

export async function parse(text, filing = {}) {
  const multi = extractMultiQuarterRowsFromPdf(text);
  if (multi.length > 1) {
    return multi.map((r) => ({ ...r, isForm64B: /form\s*(?:64b|77)/i.test(`${filing.desc || ""} ${text.slice(0, 1200)}`) }));
  }
  return parseBoardOutcomePdf(text, filing);
}
