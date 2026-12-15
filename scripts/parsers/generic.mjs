/**
 * generic.mjs — hardened fallback Board-Outcome & Form 64B/77 PDF parser.
 *
 * Used when no scripts/parsers/<SYMBOL>.mjs template exists (or delegated to by
 * trust parsers for NSE PDF announcements and annual Form 64B / Form 77 tax reconciliations).
 *
 * Contract:
 *   parse(text, filing) -> object | object[]
 *   Fields: { totalDPU, interest, dividend, returnOfCapital, directRent, other,
 *             quarter, fy, tranche, recordDate, exDate, paymentDate, isForm64B }
 * Values not found remain null — never guesses or fabricates splits.
 */

import { parseBoardOutcomePdf, extractMultiQuarterRowsFromPdf } from "./_utils.mjs";

export async function parse(text, filing = {}) {
  if (!text) return {};
  const isForm64B = /\bform\s*(?:no\.?\s*)?(?:64b|77)\b|rule\s*12ca/i.test(
    `${filing.desc || ""} ${filing.pdfUrl || ""} ${text.slice(0, 1500)}`
  );

  if (isForm64B) {
    const multi = extractMultiQuarterRowsFromPdf(text);
    if (multi.length > 0) {
      return multi.map((r) => ({ ...r, isForm64B: true }));
    }
  }

  return parseBoardOutcomePdf(text, filing);
}
