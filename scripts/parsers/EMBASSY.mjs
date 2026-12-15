/**
 * EMBASSY (Embassy Office Parks REIT) — Bricks Builder HTML div-grid & PDF parser.
 * IR source: https://www.embassyofficeparks.com/investors/distribution-history/
 */

import {
  extractHtmlTables,
  extractBalancedBlocks,
  stripTags,
  parseHorizontalHtmlTable,
  parseCellNum,
  finalizeParsedRow,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";
import { parseIsoDate, normalizeQuarterFy } from "../lib/dates.mjs";

export const SYMBOL = "EMBASSY";
export const IR_URL = "https://www.embassyofficeparks.com/investors/distribution-history/";

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;

  // 1) Try standard <table> if Embassy ever adds one (excluding IPEF unclaimed tables)
  const tables = extractHtmlTables(html, sourceUrl);
  for (const t of tables) {
    const h = (t.rows[0] || []).join(" ").toLowerCase();
    if (h.includes("unclaimed") || h.includes("ipef")) continue;
    if (h.includes("interest") && h.includes("dividend") && h.includes("total")) {
      const parsed = parseHorizontalHtmlTable(SYMBOL, t, sourceUrl);
      if (parsed.length > 0) return parsed;
    }
  }

  // 2) Bricks Builder div grid (`div#body > div.row`)
  const bodyBlocks = extractBalancedBlocks(html, /<div\b[^>]*\bid=["']body["'][^>]*>/i);
  const bodyHtml = bodyBlocks[0] || html;
  const rowBlocks = extractBalancedBlocks(bodyHtml, /<div\b[^>]*\bclass=["'][^"']*\brow\b[^"']*["'][^>]*>/i);

  const out = [];
  for (const rowHtml of rowBlocks) {
    // Extract direct text cells inside `<div class="... brxe-text-basic ...">...</div>`
    const cellMatches = [...rowHtml.matchAll(/<div\b[^>]*\bbrxe-text-basic\b[^>]*>([\s\S]*?)<\/div>/gi)];
    if (cellMatches.length < 8) continue;
    const cells = cellMatches.map((m) => stripTags(m[1]));

    // Embassy columns:
    // [0] Quarter Ended, [1] Period Ended, [2] Announcement Date, [3] Record Date,
    // [4] Interest, [5] Repayment of Debt, [6] Dividend, [7] Other Income, [8] Total Distribution
    const pInfo = normalizeQuarterFy(cells[0]);
    if (!pInfo) continue;

    if (cells.length >= 9) {
      const total = parseCellNum(cells[8]).value;
      if (total == null) continue;
      const intCell = parseCellNum(cells[4]);
      const rocCell = parseCellNum(cells[5]);
      const divCell = parseCellNum(cells[6]);
      const othCell = parseCellNum(cells[7]);

      out.push(
        finalizeParsedRow(
          SYMBOL,
          {
            _periodInfo: pInfo,
            totalDPU: total,
            interest: intCell.value ?? (intCell.explicitZero ? 0 : null),
            returnOfCapital: rocCell.value ?? (rocCell.explicitZero ? 0 : null),
            dividend: divCell.value ?? (divCell.explicitZero ? 0 : null),
            other: othCell.value ?? (othCell.explicitZero ? 0 : null),
            recordDate: parseIsoDate(cells[3]),
          },
          sourceUrl
        )
      );
    }
  }
  return out;
}

export async function parse(text, filing = {}) {
  const multi = extractMultiQuarterRowsFromPdf(text);
  if (multi.length > 1) {
    return multi.map((r) => ({ ...r, isForm64B: /form\s*(?:64b|77)/i.test(`${filing.desc || ""} ${text.slice(0, 1200)}`) }));
  }
  return parseBoardOutcomePdf(text, filing);
}
