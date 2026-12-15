# REIT & InvIT Tracker (India)

A minimal, transparent static web tracker for Indian retail-eligible **REITs** and **Public InvITs** listed on NSE/BSE, built for Indian retail investors.

> **Educational tool — not investment or tax advice.** Not registered with SEBI as an Investment Adviser or Research Analyst. Always verify figures against official trust disclosures and exchange filings before making financial decisions.

---

## Architecture & Stack

- **Frontend:** Next.js 14 (App Router, `output: "export"` static export), TypeScript, Tailwind CSS
- **Hosting:** Vercel (₹0/month Hobby tier) — zero runtime database, zero server state
- **Data Store:** Versioned JSON under `data/`, bundled at static build time
- **Portfolio Simulator:** 100% client-side in browser `localStorage` (`reit_invit_portfolio_v1`) with one-click JSON/CSV export and Clear/Reset controls — nothing leaves your browser
- **Automation:** GitHub Actions (`.github/workflows/refresh.yml`) running nightly on weekdays at **17:45 IST** (`15 12 * * 1-5` UTC) + `workflow_dispatch`, gated by strict schema validation before any commit

---

## Data Model & Keying Contract

| File | Keyed By | Purpose |
| :--- | :--- | :--- |
| `data/trusts.json` | Array (`universe`) | Approved retail lot-1 universe only (`6` REITs + `9` public InvITs; valid ISIN, `lotSize === 1`, no `needsReview`) |
| `data/candidates.json` | Array (`candidates`) | Auto-discovered symbols (`discovered_raw`), IPO/FPO watchlist (`pipeline`), and large-lot private InvITs (`verified_excluded`) |
| `data/prices.json` | **ISIN** | EOD price, previous close, 1-day change, `asOf` date, and source metadata |
| `data/history/<ISIN>.json` | **ISIN** | Daily EOD close points `{ d, c }` (~13 months) |
| `data/distributions.json` | **NSE Symbol** | Chronological quarterly DPU ledgers (`eventKey`, `quarter`, `fy`, `totalDPU`, `interest`, `dividend`, `directRent`, `returnOfCapital`, `other`, `status`, `revision`, `supersededUrls`, `recordDate`, `exDate`, `paymentDate`, `sourceUrl`) |
| `data/fundamentals.json` | **NSE Symbol** | Dated NAV (`navPerUnit`, `navDate`), `gavCr`, `ltv`, REIT `occupancy`/`waleYears`, InvIT `concessionLifeYears`/`revenueMix`, Road InvIT `ndcfReported` / `mmAddbackAmount` / `exMmCoverage`, and primary `sourceUrl` |
| `data/filings-queue.json` | Array | Pre-filtered NSE distribution/Form 64B/77 PDFs awaiting parsing or retry |
| `data/alerts.json` | Array (`<= 25`) | Deduplicated operational alerts (capped to the latest 25 entries) drained on successful notification |

---

## Market Data & Licensing Notes (Upstox / Exchanges)

- **Actual Price Feed Source:** `scripts/refresh-prices.mjs` fetches daily historical candles from the **Upstox v2 Historical Candle API** (`NSE_EQ|<ISIN>`) using a 1-year read-only `UPSTOX_ANALYTICS_TOKEN` (not a "BSE India public API").
- **Public Redistribution Constraint:** Upstox's API Usage Policy prohibits public third-party website redistribution of API market data, and NSE/BSE commercial EOD/delayed data tariffs carry recurring annual fees (`₹75,000–₹5,00,000+/yr`).
- **`PRICE_FEED_ENABLED` Licensing Guard:**
  - `PRICE_FEED_ENABLED=false` (Public-Safe Mode): `refresh-prices.mjs` and `fundamentals.mjs` skip automated Upstox syncing cleanly (`exit 0`) without modifying `data/prices.json`. Users can inspect dated NAVs, historical distributions, and plug in their own custom/what-if unit prices in the UI.
  - `PRICE_FEED_ENABLED=true` (Personal/Licensed Sync): enables nightly Upstox v2 EOD refresh with `UPSTOX_ANALYTICS_TOKEN`.

---

## Regulatory & Tax Year 2026-27 Rules

### SEBI Circulars Implemented
- **REIT Equity Reclassification (28 Nov 2025, eff. 1 Jan 2026):** REITs are classified as *equity-related* instruments for MFs/SIFs while InvITs remain *hybrid*. Home comparison screens separate REITs and InvITs with asset-specific columns.
- **Road InvIT NDCF MM Add-Back (14 Aug 2026, `HO/17/11/17(5)2026-DDHS-POD2/I/18791/2026`):** Tracks both `ndcfReported` and `mmAddbackAmount` (external-debt-funded Major Maintenance) and computes `exMmCoverage = (ndcfReported - mmAddbackAmount) / distributionDeclared`.
- **NAV Freshness Gating:** Computed strictly from `fundamentals.navDate` (`<= 6m` Fresh, `6–9m` Aging, `> 9m` Stale with P/NAV discount/premium suppressed).
- **Honest Splits & Partial TTM:** Unknown DPU components stay strictly `null` (never coalesced to `0`). Fewer than 4 contiguous trailing quarters are clearly flagged as annualised rather than complete TTM.

### Tax Year 2026-27 (Income-tax Act, 2025 + TOLA 2026 + CBDT Notification 157/2026)
- **SPV Interest (`s.223`, `Sch V Sl. 3`) & Direct REIT Rent (`Sch V Sl. 4`):** Taxable at your slab rate (+ `4%` Health & Education Cess). Resident TDS `10%` u/s `393(1)` (NRI `s.393(2)`).
- **SPV Dividend (`s.11` r/w amended `Sch V Sl. 5`, TOLA 2026):** **Exempt** in resident unitholder hands regardless of SPV `s.200` election. Resident TDS is **0% (NIL)** post-CBDT Notification 157/2026 (30 Nov 2026); the simulator supports modelling Apr–Nov 2026 interim TDS credit and the NRI `s.393(2)` caveat.
- **Other / Trust-Taxed Treasury Income (`s.223(2)`, `Sch V Sl. 5`):** **Exempt** (taxed at trust level; 0% TDS).
- **Return of Capital / Debt Repayment (`s.72(4)` & `s.92(2)(k)`):** Untaxed receipt reduces cost of acquisition `B` u/s `72(4)`; cumulative distributions exceeding **trust issue price `B`** trigger IFoS tax u/s `92(2)(k)` (`A - B - C > 0`).
- **Capital Gains:** STCG (`<= 12m`, STT paid) at **20%** u/s `196(1)`; LTCG (`> 12m`, STT paid) at **12.5%** u/s `198(2)(a)` above a shared `₹1,25,000` annual exemption (cost reduced by untaxed ROC). `s.156` rebate does not apply against `s.196`/`198` capital gains.
- **New Regime Slabs (TY 2026-27):** Includes the `25%` slab (`₹20L–₹24L`), `s.156` rebate (`<= ₹12L`), surcharge tiers, `4%` HEC, and TDS-vs-final-liability reconciliation (`Form 76` / `Form 77` / `Form 131`; `Form 121` not accepted u/s `393(6)`).

---

## Ingestion Pipeline & Scripts

- `scripts/discover.mjs` — Fetches NSE `corporate-announcements?index=invitsreits` with `AbortSignal` timeouts and bounded Retry-After/exponential backoff. Routes new symbols **only** to `data/candidates.json`, normalizes dates to strict `YYYY-MM-DD`, and pre-filters out Regulation 60 / NCD / Debenture / Commercial Paper / Newspaper / Audio / Transcript / Analyst Meet / Prior Board-Meeting Intimation notices.
- `scripts/parse-distributions.mjs` & `scripts/parsers/` —
  - **HTML IR table parsers:** `INDUSINVIT`, `ANANTAM`, `PGINVIT` (IR schedule PDF link discovery), `INDIGRID`, `EMBASSY`, `NXST`, `BAGMANE`.
  - **Board-Outcome & Form 64B/77 PDF parsers:** `pdftotext` primary with safe `pdf-parse` fallback (`BIRET`, `MINDSPACE`, `KRT`, `IRBINVIT`, `CAPINVIT`, `RIIT`, `CITIUSINVT`, `CUBEINVIT`, `generic`).
  - Reconciles via `eventKey` (`${symbol}::${fy}::${quarter}`), extracts `directRent`, `exDate`/`recordDate`/`paymentDate`, retries `partial_split` entries automatically without clobbering `complete` rows with `null`, and bumps `revision` + `supersededUrls` on Form 64B/77 updates.
- `scripts/refresh-prices.mjs` — Refreshes EOD prices & histories atomically (only writes `data/history/<ISIN>.json` after the `>= 50%` universe check passes), enforces `PRICE_FEED_ENABLED`, and calls `addAlert` if the token is missing or `401`.
- `scripts/fundamentals.mjs` — Cross-checks Upstox `marketCapCr` and corporate actions without bumping `asOf` / `navDate` unless underlying NAV/LTV changed.
- `scripts/validate-data.mjs` — Validates schema, keying, dates, and component sums. `--strict` fails non-zero on `needsReview` rows in `trusts.json`, invalid ISIN/dates, `null`/invalid `quarter` or `fy`, non-ISO dates, component sum mismatches `> ₹0.02`, duplicate `eventKey`s, or unknown splits stored as `0`.
- `scripts/notify.mjs` — Sends alerts to generic JSON webhooks (`ALERT_WEBHOOK_URL`) or Telegram Bot API (`{ chat_id, text }` via `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` or `api.telegram.org` webhook URL), deduplicating and capping `data/alerts.json` to `<= 25` entries.

---

## Local Development & Runbook

### 1. Install and Run Locally
```bash
npm install
npm run dev
```

### 2. Run Full Verification Suite
```bash
npm run typecheck
npm run lint
npm test           # runs tests/engine.test.mjs AND scripts/validate-data.mjs --strict
npm run build      # static export into out/
```

### 3. Manual Script Execution
```bash
# Strict publish validation
npm run validate:strict

# Discovery & HTML IR distribution sync (no Upstox token needed)
node scripts/discover.mjs
node scripts/parse-distributions.mjs --ir-only

# Price sync (requires UPSTOX_ANALYTICS_TOKEN unless PRICE_FEED_ENABLED=false)
PRICE_FEED_ENABLED=false node scripts/refresh-prices.mjs
```

### 4. GitHub Actions Secrets & Variables
Configure under **Settings → Secrets and variables → Actions**:
- **Secrets:**
  - `UPSTOX_ANALYTICS_TOKEN` — 1-year read-only token from `account.upstox.com/developer/apps` → Analytics (or `UPSTOX_API_KEY` fallback). Required when `PRICE_FEED_ENABLED=true`.
  - `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` — optional Telegram alert target.
  - `ALERT_WEBHOOK_URL` — optional generic JSON webhook (or Telegram `sendMessage?chat_id=...` URL).
- **Variables:**
  - `PRICE_FEED_ENABLED` — set to `false` for Option A public-safe mode (defaults to `true`).

### 5. Onboarding an Approved Trust
1. Verify ISIN, BSE code, series (`RR` / `IV`), and retail `lotSize === 1` against SEBI & NSE/BSE listing circulars.
2. Promote the trust from `data/candidates.json` into `data/trusts.json`.
3. Add `data/history/<ISIN>.json` and register it in `src/lib/data.ts` (`historyMap`).
4. Populate initial `data/fundamentals.json`, `data/distributions.json`, and `data/prices.json` (if enabled), plus a parser template in `scripts/parsers/<SYMBOL>.mjs`.
5. Run `npm test && npm run build` before pushing.

---

## License

MIT
