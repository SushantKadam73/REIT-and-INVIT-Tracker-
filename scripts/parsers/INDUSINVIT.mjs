/**
 * INDUSINVIT (Indus Infra Trust) — HTML IR table & PDF parser.
 * IR source: https://www.indusinvit.com/investor-information.html
 */

import {
  extractHtmlTables,
  parseHorizontalHtmlTable,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";

export const SYMBOL = "INDUSINVIT";
export const IR_URL = "https://www.indusinvit.com/investor-information.html";

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;
  const tables = extractHtmlTables(html, sourceUrl);
  for (const t of tables) {
    const h = (t.rows[0] || []).join(" ").toLowerCase();
    // Skip unclaimed distribution tables ("Amount lying Unclaimed")
    if (h.includes("unclaimed") || h.includes("ipef")) continue;
    if (h.includes("interest") && h.includes("dividend") && (h.includes("capital repayment") || h.includes("total"))) {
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
