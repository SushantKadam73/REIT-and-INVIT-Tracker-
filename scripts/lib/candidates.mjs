/**
 * Shared loader/writer for data/candidates.json.
 * Supports both `{ version, updatedAt, candidates: [...] }` and bare array `[...]`,
 * preserving existing file structure.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

export function loadCandidatesDoc(root) {
  const path = join(root, "data/candidates.json");
  if (!existsSync(path)) {
    return {
      isArrayShape: false,
      doc: {
        version: "1.0.0",
        asOf: new Date().toISOString().slice(0, 10),
        source: "NSE corporate announcements & manual review",
        candidates: [],
      },
      list: [],
    };
  }
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (Array.isArray(parsed)) {
    return { isArrayShape: true, doc: parsed, list: parsed };
  }
  const list = Array.isArray(parsed?.candidates) ? parsed.candidates : [];
  return {
    isArrayShape: false,
    doc: { ...(parsed || {}), candidates: list },
    list,
  };
}

export function saveCandidatesDoc(root, state) {
  const path = join(root, "data/candidates.json");
  if (state.isArrayShape) {
    writeFileSync(path, JSON.stringify(state.list, null, 2) + "\n");
  } else {
    const out = {
      ...state.doc,
      asOf: new Date().toISOString().slice(0, 10),
      candidates: state.list,
    };
    writeFileSync(path, JSON.stringify(out, null, 2) + "\n");
  }
}
