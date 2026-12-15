/**
 * Board-Outcome & Form 64B/77 PDF parser templates for trusts without HTML IR tables.
 * Each <SYMBOL>.mjs re-exports parse() customized with trust-specific patterns.
 */
import { parseBoardOutcomePdf, extractMultiQuarterRowsFromPdf } from "./_utils.mjs";

export function createBoardOutcomePdfParser(customPatterns = {}) {
  return async function parse(text, filing = {}) {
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
    return parseBoardOutcomePdf(text, filing, customPatterns);
  };
}
