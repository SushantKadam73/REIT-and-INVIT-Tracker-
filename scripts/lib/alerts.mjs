/**
 * Shared alert deduplication and bounded retention (<= 25 entries) for data/alerts.json.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

export const MAX_ALERTS = 25;

export function alertKey(alert) {
  if (!alert || typeof alert !== "object") return String(alert);
  if (alert.key) return String(alert.key);
  const type = String(alert.type || "unknown").trim();
  const msg = String(alert.message || "").replace(/\s+/g, " ").trim();
  return `${type}::${msg}`;
}

export function normalizeAlerts(alerts, maxAlerts = MAX_ALERTS) {
  if (!Array.isArray(alerts)) return [];
  const map = new Map();
  for (const raw of alerts) {
    if (!raw || typeof raw !== "object" || !raw.message) continue;
    const key = alertKey(raw);
    const prev = map.get(key);
    const at = raw.at || new Date().toISOString();
    if (!prev) {
      map.set(key, {
        type: String(raw.type || "info"),
        message: String(raw.message).trim(),
        at,
        ...(raw.key ? { key: String(raw.key) } : {}),
        ...(raw.count && raw.count > 1 ? { count: raw.count } : {}),
      });
    } else {
      const nextCount = (prev.count || 1) + (raw.count || 1);
      const latestAt = String(at) >= String(prev.at) ? at : prev.at;
      map.set(key, {
        ...prev,
        message: String(raw.message).trim(),
        at: latestAt,
        count: nextCount,
      });
    }
  }

  const deduped = [...map.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  if (deduped.length <= maxAlerts) return deduped;
  return deduped.slice(-maxAlerts);
}

export function loadAlerts(root) {
  const alertsPath = join(root, "data/alerts.json");
  try {
    if (existsSync(alertsPath)) {
      const raw = JSON.parse(readFileSync(alertsPath, "utf8"));
      return Array.isArray(raw) ? raw : [];
    }
  } catch {
    /* ignore malformed alerts.json */
  }
  return [];
}

export function saveAlerts(root, alerts) {
  const alertsPath = join(root, "data/alerts.json");
  const normalized = normalizeAlerts(alerts, MAX_ALERTS);
  writeFileSync(alertsPath, JSON.stringify(normalized, null, 2) + "\n");
  return normalized;
}

export function addAlerts(root, newAlerts) {
  if (!Array.isArray(newAlerts) || newAlerts.length === 0) return loadAlerts(root);
  const existing = loadAlerts(root);
  return saveAlerts(root, [...existing, ...newAlerts]);
}

export function addAlert(root, type, message, key = null) {
  const entry = {
    type,
    message,
    at: new Date().toISOString(),
    ...(key ? { key } : {}),
  };
  return addAlerts(root, [entry]);
}
