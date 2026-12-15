/**
 * ANANTAM (Anantam Highways Trust) — transposed HTML IR table & PDF parser.
 * IR source: https://anantamhighways.com/unit-information/
 */

import {
  extractHtmlTables,
  parseCellNum,
  finalizeParsedRow,
  parseBoardOutcomePdf,
  extractMultiQuarterRowsFromPdf,
} from "./_utils.mjs";
import { parseIsoDate, normalizeQuarterFy } from "../lib/dates.mjs";

export const SYMBOL = "ANANTAM";
export const IR_URL = "https://anantamhighways.com/unit-information/";

export async function parseHtml(html, filing = {}) {
  if (!html) return [];
  const sourceUrl = filing.sourceUrl || IR_URL;
  const tables = extractHtmlTables(html, sourceUrl);

  for (const t of tables) {
    const { rows } = t;
    if (rows.length < 4 || !rows[0] || rows[0].length < 2) continue;
    const firstHeader = rows[0][0].toLowerCase();
    if (!firstHeader.includes("period")) continue;

    // Transposed layout: columns 1..N are quarters ("FY 2026-27 Q2", ...)
    const periodCols = [];
    for (let c = 1; c < rows[0].length; c++) {
      const pInfo = normalizeQuarterFy(rows[0][c]);
      if (pInfo) periodCols.push({ col: c, pInfo });
    }
    if (periodCols.length === 0) continue;

    const findRow = (re) => rows.find((r) => re.test((r[0] || "").toLowerCase()));
    const rowRecord = findRow(/record\s*date/);
    const rowEx = findRow(/ex[\s\-]*date/);
    const rowPay = findRow(/payment\s*date/);
    const rowTotal = findRow(/total\s*distribution/);
    const rowInt = findRow(/^interest/);
    const rowDiv = findRow(/^dividend/);
    const rowRoc = findRow(/capital\s*repayment|return\s*of\s*capital/);
    const rowRent = findRow(/direct\s*rent|rental/);
    const rowOther = findRow(/^other/);

    const out = [];
    for (const { col, pInfo } of periodCols) {
      const total = rowTotal ? parseCellNum(rowTotal[col]).value : null;
      if (total == null) continue;

      const intCell = rowInt ? parseCellNum(rowInt[col]) : { value: null };
      const divCell = rowDiv ? parseCellNum(rowDiv[col]) : { value: null };
      const rocCell = rowRoc ? parseCellNum(rowRoc[col]) : { value: null };
      const rentCell = rowRent ? parseCellNum(rowRent[col]) : { value: null };
      const othCell = rowOther ? parseCellNum(rowOther[col]) : { value: null };

      out.push(
        finalizeParsedRow(
          SYMBOL,
          {
            _periodInfo: pInfo,
            totalDPU: total,
            interest: intCell.value ?? (intCell.explicitZero ? 0 : null),
            dividend: divCell.value ?? (divCell.explicitZero ? 0 : null),
            returnOfCapital: rocCell.value ?? (rocCell.explicitZero ? 0 : null),
            directRent: rentCell.value ?? (rentCell.explicitZero ? 0 : null),
            other: othCell.value ?? (othCell.explicitZero ? 0 : null),
            recordDate: rowRecord ? parseIsoDate(rowRecord[col]) : null,
            exDate: rowEx ? parseIsoDate(rowEx[col]) : null,
            paymentDate: rowPay ? parseIsoDate(rowPay[col]) : null,
          },
          sourceUrl
        )
      );
    }
    if (out.length > 0) return out;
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
