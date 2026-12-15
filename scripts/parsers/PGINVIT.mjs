/**
 * PGINVIT (POWERGRID Infrastructure Investment Trust) — HTML IR + PDF table parser.
 * IR source: https://www.pginvit.in/distribution.aspx
 *
 * distribution.aspx hosts an HTML table linking to the latest cumulative distribution PDF
 * (e.g., "Distribution upto Q2 FY 2026-27" -> ./uploads/.../Distribution_Data_(2).pdf).
 */

import {
  extractHtmlTables,
  extractLinks,
  parseHorizontalHtmlTable,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";

export const SYMBOL = "PGINVIT";
export const IR_URL = "https://www.pginvit.in/distribution.aspx";

export function discoverIrPdfUrls(html, baseUrl = IR_URL) {
  if (!html) return [];
  const links = extractLinks(html, baseUrl);
  const tables = extractHtmlTables(html, baseUrl);
  const found = [];

  for (const t of tables) {
    for (let r = 0; r < t.rows.length; r++) {
      const text = t.rows[r].join(" ");
      if (/distribution/i.test(text)) {
        for (const cellLinks of t.links[r] || []) {
          for (const href of cellLinks) {
            if (/\.pdf(?:$|\?)/i.test(href)) found.push(href);
          }
        }
      }
    }
  }

  for (const l of links) {
    if (/\.pdf(?:$|\?)/i.test(l.href) && /distribution/i.test(`${l.text} ${l.href}`)) {
      found.push(l.href);
    }
  }
  return [...new Set(found)];
}

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;
  const tables = extractHtmlTables(html, sourceUrl);
  for (const t of tables) {
    const h = (t.rows[0] || []).join(" ").toLowerCase();
    if (h.includes("interest") && h.includes("dividend") && h.includes("total")) {
      const parsed = parseHorizontalHtmlTable(SYMBOL, t, sourceUrl);
      if (parsed.length > 0) return parsed;
    }
  }
  return [];
}

export async function parse(text, filing = {}) {
  const multi = extractMultiQuarterRowsFromPdf(text);
  if (multi.length > 1) {
    const isForm64B = /form\s*(?:64b|77)/i.test(`${filing.desc || ""} ${text.slice(0, 1200)}`);
    return multi.map((r) => ({ ...r, isForm64B }));
  }
  return parseBoardOutcomePdf(text, filing);
}
