#!/usr/bin/env node
/**
 * notify.mjs — alert dispatch (generic webhook OR Telegram Bot API JSON).
 *
 * Supported targets:
 *  1. TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (sends { chat_id, text } to api.telegram.org)
 *  2. ALERT_WEBHOOK_URL pointing to api.telegram.org/.../sendMessage?chat_id=... (or with TELEGRAM_CHAT_ID)
 *  3. ALERT_WEBHOOK_URL generic JSON webhook (sends { text, content, alerts })
 *
 * Always deduplicates and caps data/alerts.json to <= 25 entries, and always exits 0
 * so alert delivery failures never crash the data pipeline.
 */

import { writeFileSync, existsSync } from "fs";
import { join, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { fetchWithRetry } from "./lib/http.mjs";
import { loadAlerts, saveAlerts, normalizeAlerts, MAX_ALERTS } from "./lib/alerts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const alertsPath = join(root, "data/alerts.json");

function truncateTelegram(text, maxLen = 3900) {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 40)}\n\n... (truncated; see GitHub Actions logs)`;
}

export function buildDeliveryTarget(text, alerts, env = process.env) {
  const webhook = env.ALERT_WEBHOOK_URL;
  const tgToken = env.TELEGRAM_BOT_TOKEN;
  const tgChatId = env.TELEGRAM_CHAT_ID;

  if (tgToken && tgChatId) {
    return {
      kind: "telegram",
      url: `https://api.telegram.org/bot${tgToken}/sendMessage`,
      payload: {
        chat_id: tgChatId,
        text: truncateTelegram(text),
        disable_web_page_preview: true,
      },
    };
  }

  if (!webhook) return null;

  try {
    const parsed = new URL(webhook);
    const isTelegram =
      parsed.hostname === "api.telegram.org" || /\/sendMessage\/?$/i.test(parsed.pathname);
    if (isTelegram) {
      const chatId = parsed.searchParams.get("chat_id") || tgChatId;
      parsed.searchParams.delete("chat_id");
      if (!chatId) {
        return { error: "Telegram webhook URL requires ?chat_id=... or TELEGRAM_CHAT_ID env var." };
      }
      return {
        kind: "telegram",
        url: parsed.toString(),
        payload: {
          chat_id: chatId,
          text: truncateTelegram(text),
          disable_web_page_preview: true,
        },
      };
    }
  } catch {
    return { error: `Invalid ALERT_WEBHOOK_URL: ${webhook.slice(0, 60)}` };
  }

  return {
    kind: "webhook",
    url: webhook,
    payload: {
      text,
      content: text,
      alerts,
    },
  };
}

async function main() {
  const rawAlerts = existsSync(alertsPath) ? loadAlerts(root) : [];
  const alerts = normalizeAlerts(rawAlerts, MAX_ALERTS);

  // Append synthetic alert notice in memory if CI validation stage failed
  const stageValidate = process.env.STAGE_VALIDATE;
  const dispatchAlerts = [...alerts];
  if (stageValidate === "failure") {
    dispatchAlerts.push({
      type: "validation-failed",
      message: "validate-data.mjs --strict failed in CI — commit blocked, serving last-good data.",
      at: new Date().toISOString(),
    });
  }

  if (dispatchAlerts.length === 0) {
    if (rawAlerts.length > 0) saveAlerts(root, []);
    console.log("No alerts — nothing to send.");
    return;
  }

  // Persist deduplicated & capped alerts before attempting network dispatch
  if (existsSync(alertsPath) || alerts.length > 0) {
    saveAlerts(root, alerts);
  }

  const lines = dispatchAlerts.map((a) => `• [${a.type}]${a.count > 1 ? ` (x${a.count})` : ""} ${a.message}`);
  const text = `REIT/InvIT Tracker — ${dispatchAlerts.length} alert(s):\n\n${lines.join("\n")}`;

  const target = buildDeliveryTarget(text, dispatchAlerts);
  if (!target) {
    console.log("No ALERT_WEBHOOK_URL or TELEGRAM_BOT_TOKEN set — alerts kept capped (<=25) and logged:\n");
    console.log(text);
    return;
  }

  if (target.error) {
    console.error(`${target.error} — alerts kept capped for next run.`);
    return;
  }

  try {
    const res = await fetchWithRetry(
      target.url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target.payload),
      },
      { timeoutMs: 10000, maxRetries: 2, baseDelayMs: 500 }
    );

    const bodyText = await res.text().catch(() => "");
    if (!res.ok) {
      console.error(`Alert POST (${target.kind}) -> HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
      console.error("Alerts were NOT cleared; capped list kept for next run.");
      return;
    }

    if (target.kind === "telegram") {
      try {
        const tgRes = JSON.parse(bodyText);
        if (tgRes && tgRes.ok === false) {
          console.error(`Telegram API returned ok=false: ${bodyText.slice(0, 200)}`);
          return;
        }
      } catch {
        /* ignore non-JSON if 200 */
      }
    }

    console.log(`Sent ${dispatchAlerts.length} alert(s) via ${target.kind}.`);
    writeFileSync(alertsPath, "[]\n");
  } catch (e) {
    console.error(`Alert POST failed: ${e.message} — capped alerts kept for next run.`);
  }
}

const isCli =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isCli) {
  Promise.resolve(main()).catch((e) => {
    console.error(`notify failed (non-fatal): ${e.message}`);
    process.exit(0);
  });
}
