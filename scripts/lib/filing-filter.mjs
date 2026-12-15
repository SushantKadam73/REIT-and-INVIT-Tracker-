/**
 * Strict announcement document classifier for NSE invitsreits feed.
 * Rejects Regulation 60 / NCD / Debenture / CP / Newspaper / Audio / Transcript /
 * Analyst Meet / Intimation of Board Meeting filings before queuing.
 */

const HARD_REJECT_PATTERNS = [
  { reason: "regulation_60", re: /\bregulation\s*60\b|\breg\.?\s*60\b|regulation[\s_-]*60/i },
  { reason: "debt_ncd_cp", re: /\bncd\b|non[\s-]*convertible\s+debenture|debenture|commercial\s+paper|\bcp\b|redemption[\s_-]*(?:of[\s_-]*)?cp\b/i },
  { reason: "newspaper_unclaimed", re: /newspaper|advertisement|unclaimed\s+(?:distribution|amount|dividend)|\biepf\b|\bipef\b/i },
  { reason: "audio_transcript_meet", re: /\baudio\b|video\s+recording|\btranscript\b|analyst\s+meet|investor\s+meet|earnings?\s+call|con[\s-]*call|\bwebcast\b/i },
  { reason: "trading_window_rating", re: /closure\s+of\s+trading\s+window|trading\s+window|credit\s+rating|postal\s+ballot/i },
  { reason: "mm_borrowing_policy", re: /utilisation\s+of\s+external\s+borrowings.*major\s+maintenance/i },
];

const PRIOR_BM_INTIMATION_RE =
  /\b(?:prior\s+)?intimation\s+(?:of|for)\s+(?:board\s+meeting|bm)\b|intimation[\s_-]*of[\s_-]*(?:board[\s_-]*meeting|bm)|intimationbm|board[\s_-]*meeting[\s_-]*intimation|prior[\s_-]*intimation/i;

const OUTCOME_OR_CONFIRMED_RE =
  /\boutcome\b|distribution\s+breakup|clarification\s+with\s+respect\s+to\s+the\s+distribution|payment\s+of\s+distribution|form\s*(?:no\.?\s*)?(?:64b|77)/i;

const POSITIVE_DOC_RE =
  /\boutcome\s+(?:of\s+)?(?:the\s+)?(?:board\s+meeting|bm)|statement\s+of\s+net\s+distributable\s+cash\s+flows|form\s*(?:no\.?\s*)?(?:64b|77)|\bdistribut|\bdividend\b|\brecord\s+date\b/i;

export function looksLikeDebtAnnouncement(row) {
  const text = `${row.desc || ""} ${row.attchmntText || ""} ${row.attchmntFile || ""}`;
  if (/debenture|\bncd\b|commercial\s+paper|\bcp\b|regulation\s*60|reg\.?\s*60/i.test(text)) return true;
  if (/^97\d{4}$/.test(String(row.symbol || ""))) return true;
  return false;
}

export function classifyDistributionFiling(row) {
  const desc = `${row.attchmntText || ""} ${row.desc || ""}`.trim();
  const url = String(row.attchmntFile || row.pdfUrl || "").trim();
  const combined = `${desc} ${url}`;

  for (const { reason, re } of HARD_REJECT_PATTERNS) {
    if (re.test(combined)) {
      return { accept: false, reason };
    }
  }

  if (PRIOR_BM_INTIMATION_RE.test(combined) && !OUTCOME_OR_CONFIRMED_RE.test(combined)) {
    return { accept: false, reason: "board_meeting_intimation" };
  }

  if (!POSITIVE_DOC_RE.test(desc) && !OUTCOME_OR_CONFIRMED_RE.test(url)) {
    return { accept: false, reason: "not_distribution_filing" };
  }

  const docType = /\bform\s*(?:no\.?\s*)?(?:64b|77)\b/i.test(combined) ? "form64b_77" : "distribution";
  return { accept: true, docType };
}
