/**
 * Shared HTTP fetch helper with per-request AbortSignal timeout,
 * Retry-After header support, and bounded exponential backoff.
 */

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function parseRetryAfterMs(headerVal, maxDelayMs) {
  if (!headerVal) return null;
  const trimmed = String(headerVal).trim();
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(maxDelayMs, Math.round(secs * 1000));
  }
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) {
    const delta = ts - Date.now();
    return delta > 0 ? Math.min(maxDelayMs, delta) : 0;
  }
  return null;
}

function isTransientError(err) {
  if (!err) return false;
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  const code = err.code || err.cause?.code;
  if (["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"].includes(code)) {
    return true;
  }
  return /fetch failed|network|timeout|aborted|socket/i.test(String(err.message || ""));
}

/**
 * Fetch with per-request AbortSignal timeout and bounded Retry-After / exponential backoff.
 * Never retries 401/403/404/422.
 */
export async function fetchWithRetry(url, fetchOptions = {}, config = {}) {
  const {
    timeoutMs = 15000,
    maxRetries = 3,
    baseDelayMs = 500,
    maxDelayMs = 30000,
    retryStatuses = RETRYABLE_STATUSES,
  } = config;

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Request timeout after ${timeoutMs}ms`)), timeoutMs);
    const signal = fetchOptions.signal
      ? AbortSignal.any?.([fetchOptions.signal, controller.signal]) ?? controller.signal
      : controller.signal;

    try {
      const res = await fetch(url, { ...fetchOptions, signal });
      clearTimeout(timer);

      if (retryStatuses.has(res.status) && attempt < maxRetries) {
        const retryAfter = parseRetryAfterMs(res.headers?.get?.("retry-after"), maxDelayMs);
        const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 250);
        const waitMs = retryAfter != null ? retryAfter : exp;
        // Drain body before retrying to avoid socket leaks
        await res.arrayBuffer().catch(() => {});
        await sleep(waitMs);
        continue;
      }

      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt >= maxRetries || !isTransientError(err)) {
        throw err;
      }
      const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 250);
      await sleep(exp);
    }
  }

  throw lastError || new Error(`Failed to fetch ${url}`);
}
