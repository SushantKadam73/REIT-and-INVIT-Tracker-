/**
 * INDIGRID (IndiGrid Infrastructure Trust) — HTML IR table & PDF parser.
 * IR source: https://www.indigrid.co.in/investor/unit-information/
 */

import {
  extractHtmlTables,
  parseHorizontalHtmlTable,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";

export const SYMBOL = "INDIGRID";
export const IR_URL = "https://www.indigrid.co.in/investor/unit-information/";

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;
  const tables = extractHtmlTables(html, sourceUrl);
  for (const t of tables) {
    // Check first 3 rows (row 0 is often banner "(INR per unit)", row 1 has column headers)
    const headerSlice = t.rows.slice(0, 3).map((r) => r.join(" ").toLowerCase()).join(" ");
    if (headerSlice.includes("period") && headerSlice.includes("interest") && headerSlice.includes("total distribution")) {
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
