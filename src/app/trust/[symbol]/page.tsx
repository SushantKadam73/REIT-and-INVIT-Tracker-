import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getStaticTrustParams,
  getTrust,
  getTrustClassification,
  getTrustDataAsync,
} from "@/lib/data";
import {
  computeDerivedMetrics,
  computeScorecards,
  isRoadInvitTrust,
  sortDistributionsChronological,
} from "@/lib/metrics";
import {
  formatINR,
  formatCr,
  formatPct,
  formatPctPlain,
  formatDate,
  formatCoverage,
  daysSince,
} from "@/lib/format";
import { PriceSparkline } from "@/components/PriceSparkline";
import { DistributionChart } from "@/components/DistributionChart";
import { Scorecards } from "@/components/Scorecards";
import { TrustWhatIfPanel } from "@/components/TrustWhatIfPanel";
import {
  ClassificationBadge,
  NavStatusPill,
  SplitCompletenessPill,
  TtmStatusPill,
  formatRevenueMix,
} from "@/components/TrustBadges";

// Pre-render strictly approved retail trusts at build time
export function generateStaticParams() {
  return getStaticTrustParams();
}

export async function generateMetadata({ params }: { params: { symbol: string } }) {
  const trust = getTrust(params.symbol);
  if (!trust) {
    return { title: "Trust Not Found — REIT/InvIT Tracker" };
  }
  return { title: `${trust.nseSymbol} (${trust.name}) — REIT/InvIT Tracker` };
}

export default async function TrustPage({ params }: { params: { symbol: string } }) {
  const data = await getTrustDataAsync(params.symbol);
  if (!data) notFound();

  const { trust, price, fundamentals: f, distributions, history } = data;
  const metrics = computeDerivedMetrics(data);
  const scores = computeScorecards(data);
  const classification = getTrustClassification(trust.type);
  const roadInvit = isRoadInvitTrust(trust);

  const sortedDesc = sortDistributionsChronological(distributions, "desc");
  const last90 = history.slice(-90);
  const listedDays = daysSince(trust.listedDate);
  const recentlyListed = listedDays != null && listedDays <= 365;

  const headlineYield =
    metrics.ttmStatus === "complete"
      ? metrics.ttmYield
      : metrics.ttmStatus === "annualised"
      ? metrics.annualisedYield
      : null;
  const headlineRecurringYield =
    metrics.ttmStatus === "complete"
      ? metrics.recurringYield
      : metrics.ttmStatus === "annualised"
      ? metrics.annualisedRecurringYield
      : null;

  const showNdcfCard =
    trust.type === "InvIT" ||
    f?.ndcfReported != null ||
    f?.mmAddbackAmount != null ||
    metrics.ndcfCoverage != null ||
    metrics.exMmCoverage != null;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {trust.type} · {trust.sector}
            </span>
            <ClassificationBadge type={trust.type} />
            <TtmStatusPill status={metrics.ttmStatus} periodsAvailable={metrics.periodsAvailable} />
            <NavStatusPill
              navStatus={metrics.navStatus}
              navAgeMonths={metrics.navAgeMonths}
              hasNav={f?.navPerUnit != null}
            />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{trust.name}</h1>
          <div className="text-sm text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5">
            <span>{trust.nseSymbol}</span>
            <span>· BSE {trust.bseCode}</span>
            <span>· ISIN {trust.isin}</span>
            {trust.sebiRegNo && <span>· SEBI {trust.sebiRegNo}</span>}
            <span>· Sponsor: {trust.sponsor}</span>
            <span>· Public listing: {formatDate(trust.listedDate)}</span>
            {trust.privateListedDate && (
              <span>· Original private listing: {formatDate(trust.privateListedDate)}</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{classification.note}</p>
        </div>

        <div className="text-left sm:text-right">
          <div className="text-2xl font-bold tnum">{formatINR(price?.price)}</div>
          <div
            className={`text-sm tnum ${
              (price?.change1d ?? 0) > 0
                ? "text-green-600 dark:text-green-400"
                : (price?.change1d ?? 0) < 0
                ? "text-red-600 dark:text-red-400"
                : "text-muted-foreground"
            }`}
          >
            {formatPct(price?.change1d)} today
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {price?.asOf ? `Delayed EOD ${formatDate(price.asOf)}` : "No stored EOD quote"}
            {price?.source ? ` · ${price.source}` : ""}
          </div>
        </div>
      </div>

      {/* Post-valuation corporate event warning */}
      {f?.postValuationEvent && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-3 text-xs text-foreground">
          <strong>Post-NAV Corporate Action Notice:</strong> {f.postValuationEvent}
        </div>
      )}

      {/* Price sparkline */}
      <section className="rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-medium text-muted-foreground mb-2">
          Price — last {last90.length} trading days (Delayed EOD)
        </h2>
        <PriceSparkline
          data={last90}
          nav={f?.navPerUnit ?? null}
          navDate={f?.navDate ?? null}
          navStatus={metrics.navStatus}
        />
      </section>

      {/* Interactive What-If Price Panel */}
      <TrustWhatIfPanel data={{ ...data, history: [] }} />

      {/* Key stats */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: metrics.ttmStatus === "annualised" ? "Annualised Yield" : "TTM Yield",
            value: formatPctPlain(headlineYield),
            sub:
              metrics.ttmStatus === "complete"
                ? `4/4 TTM (${formatINR(metrics.ttmDpu)}/u)`
                : metrics.ttmStatus === "annualised"
                ? `Scaled from ${metrics.periodsAvailable}/4 qtrs`
                : "No recent TTM history",
          },
          {
            label: "Recurring Yield",
            value:
              headlineRecurringYield != null
                ? formatPctPlain(headlineRecurringYield)
                : metrics.ttmStatus !== "unavailable" && metrics.splitCompleteness !== "complete"
                ? "Split incomplete"
                : "—",
            sub:
              metrics.rocKnownSharePct != null
                ? `excl. ROC (known ROC ${metrics.rocKnownSharePct.toFixed(0)}%)`
                : "missing splits not coerced to ₹0",
          },
          {
            label: "vs NAV",
            value: metrics.navPremiumSuppressed
              ? "Suppressed"
              : metrics.navPremiumPct != null
              ? formatPct(metrics.navPremiumPct)
              : "—",
            sub: f?.navDate
              ? `NAV ${formatDate(f.navDate)}${
                  metrics.navStatus === "stale"
                    ? " (>9m stale)"
                    : metrics.navStatus === "aging"
                    ? " (6–9m aging)"
                    : ""
                }`
              : "NAV undated/missing",
          },
          {
            label: "LTV",
            value: f?.ltv != null ? `${f.ltv.toFixed(1)}%` : "—",
            sub: f?.ltvDefinition || "net debt / GAV",
          },
          trust.type === "REIT"
            ? {
                label: "Committed Occ.",
                value: f?.occupancy != null ? `${f.occupancy.toFixed(1)}%` : "—",
                sub: f?.waleYears != null ? `WALE ${f.waleYears.toFixed(1)} yrs` : f?.occupancyDefinition || "committed",
              }
            : {
                label: roadInvit ? "Ex-MM NDCF Cov" : "Concession life",
                value: roadInvit
                  ? formatCoverage(metrics.exMmCoverage)
                  : f?.concessionLifeYears != null
                  ? `${f.concessionLifeYears.toFixed(1)} yrs`
                  : "—",
                sub: roadInvit
                  ? metrics.coverageAdjustedByMm
                    ? `rep ${formatCoverage(metrics.ndcfCoverage)}`
                    : "SEBI Aug 2026 basis"
                  : "weighted avg remaining",
              },
          {
            label: "Mkt Cap",
            value: formatCr(f?.marketCapCr),
            sub: f?.gavCr ? `GAV ${formatCr(f.gavCr)}` : "approx.",
          },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground">{s.label}</div>
            <div className="text-lg font-semibold tnum mt-0.5">{s.value}</div>
            <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{s.sub}</div>
          </div>
        ))}
      </section>

      {/* Reported vs Ex-MM NDCF card (Road InvIT Aug 2026 circular + InvIT coverage) */}
      {showNdcfCard && (
        <section className="rounded-lg border border-border bg-card p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              NDCF &amp; Distribution Coverage
              {roadInvit && " (SEBI Aug 2026 Road InvIT Framework)"}
            </h2>
            {f?.ndcfPeriod && (
              <span className="text-xs text-muted-foreground">Period: {f.ndcfPeriod}</span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Reported NDCF</div>
              <div className="font-semibold tnum">{formatCr(f?.ndcfReported, 1)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Distribution Declared</div>
              <div className="font-semibold tnum">{formatCr(f?.distributionDeclared, 1)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Reported Coverage</div>
              <div className="font-semibold tnum">{formatCoverage(metrics.ndcfCoverage)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                {roadInvit ? "Ex-MM NDCF Coverage" : "MM Debt Add-Back"}
              </div>
              <div className="font-semibold tnum">
                {roadInvit
                  ? formatCoverage(metrics.exMmCoverage)
                  : formatCr(metrics.mmAddbackAmount, 1)}
              </div>
              {roadInvit && metrics.mmAddbackAmount != null && (
                <div className="text-[11px] text-muted-foreground">
                  MM add-back: {formatCr(metrics.mmAddbackAmount, 1)}
                </div>
              )}
            </div>
          </div>
          {roadInvit && (
            <p className="text-xs text-muted-foreground leading-relaxed pt-1">
              Under SEBI Circular <code className="text-foreground">HO/17/11/17(5)2026-DDHS-POD2/I/18791/2026</code>{" "}
              (14 Aug 2026), road InvITs may add back external-debt-funded Major Maintenance (MM)
              expenditure to NDCF with ≥60% unitholder approval u/r 22(5). This tracker compares road
              InvITs on <strong>Ex-MM Coverage</strong> ((NDCF − MM add-back) ÷ distribution) so
              debt-funded maintenance does not mask underlying cash coverage.
            </p>
          )}
        </section>
      )}

      {/* Distributions */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-semibold">Distribution history</h2>
            <SplitCompletenessPill
              splitCompleteness={metrics.splitCompleteness}
              splitCoverage={metrics.splitCoverage}
            />
          </div>
          <div className="text-xs text-muted-foreground">
            {metrics.ttmStatus === "complete" ? (
              <>
                TTM DPU: <span className="font-medium text-foreground">{formatINR(metrics.ttmDpu)}</span>
                /unit · ROC:{" "}
                <span className="font-medium text-foreground">
                  {metrics.ttmRoc != null ? formatINR(metrics.ttmRoc) : "Split incomplete"}
                </span>
              </>
            ) : metrics.ttmStatus === "annualised" ? (
              <>
                Observed ({metrics.periodsAvailable} qtr{metrics.periodsAvailable > 1 ? "s" : ""}):{" "}
                <span className="font-medium text-foreground">{formatINR(metrics.observedDpuSum)}</span>
                /unit · Annualised:{" "}
                <span className="font-medium text-foreground">{formatINR(metrics.annualisedDpu)}</span>
                /unit
              </>
            ) : (
              "No trailing distribution window available"
            )}
          </div>
        </div>

        {sortedDesc.length > 0 ? (
          <>
            <div className="rounded-lg border border-border bg-card p-4">
              <DistributionChart distributions={sortedDesc} />
            </div>
            <div className="overflow-x-auto rounded-lg border border-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/60 text-left text-xs text-muted-foreground border-b border-border">
                    <th className="px-3 py-2.5 font-medium">Quarter</th>
                    <th className="px-3 py-2.5 font-medium">Total DPU</th>
                    <th className="px-3 py-2.5 font-medium">Interest</th>
                    <th className="px-3 py-2.5 font-medium">Dividend</th>
                    <th className="px-3 py-2.5 font-medium">Direct Rent</th>
                    <th className="px-3 py-2.5 font-medium">Return of Capital</th>
                    <th className="px-3 py-2.5 font-medium">Other</th>
                    <th className="px-3 py-2.5 font-medium">Ex-Date</th>
                    <th className="px-3 py-2.5 font-medium">Record Date</th>
                    <th className="px-3 py-2.5 font-medium">Payment Date</th>
                    <th className="px-3 py-2.5 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDesc.map((d, i) => (
                    <tr
                      key={d.eventKey || `${d.quarter}-${i}`}
                      className="border-t border-border hover:bg-muted/20"
                    >
                      <td className="px-3 py-2 font-medium whitespace-nowrap">
                        <div>{d.quarter}</div>
                        {(d.status === "partial_split" || d.status === "pending_review" || (d.revision ?? 1) > 1) && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 font-normal">
                            {d.status === "partial_split"
                              ? "Partial split"
                              : d.status === "pending_review"
                              ? "Pending review"
                              : ""}
                            {(d.revision ?? 1) > 1 ? ` Rev ${d.revision}` : ""}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 tnum font-medium">{formatINR(d.totalDPU)}</td>
                      <td className="px-3 py-2 tnum">{d.interest != null ? formatINR(d.interest) : "—"}</td>
                      <td className="px-3 py-2 tnum">{d.dividend != null ? formatINR(d.dividend) : "—"}</td>
                      <td className="px-3 py-2 tnum">{d.directRent != null ? formatINR(d.directRent) : "—"}</td>
                      <td className="px-3 py-2 tnum">
                        {d.returnOfCapital != null ? formatINR(d.returnOfCapital) : "—"}
                      </td>
                      <td className="px-3 py-2 tnum">{d.other != null ? formatINR(d.other) : "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                        {formatDate(d.exDate)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                        {formatDate(d.recordDate)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                        {formatDate(d.paymentDate)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {d.sourceUrl ? (
                          <a
                            href={d.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 dark:text-blue-400 underline text-xs"
                          >
                            filing
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              &quot;—&quot; denotes an unpublished or unverified component (never assumed ₹0). Under
              Tax Year 2026-27 (ITA 2025 + TOLA 2026 + CBDT Notification 157/2026), Interest &amp;
              Direct Rent are taxed at slab rate (10% resident TDS u/s 393(1)), SPV Dividends and
              trust-taxed Other income are exempt to unitholders (0% resident TDS post-30 Nov
              2026), and Return of Capital reduces cost basis u/s 72(4). Model exact numbers in the{" "}
              <Link href="/tax/" className="underline text-foreground">
                Tax Simulator
              </Link>
              .
            </p>
          </>
        ) : (
          <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
            {recentlyListed
              ? `No distribution history yet — this trust listed publicly on ${formatDate(trust.listedDate)}.`
              : "Distribution data for this trust is being compiled from official disclosures."}
          </div>
        )}
      </section>

      {/* Profile scorecards */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Profile scorecards</h2>
        <Scorecards scores={scores} type={trust.type} />
        <p className="text-xs text-muted-foreground">
          Scores use asset-class-specific weights within {trust.type}s only and mark any dimension
          with missing inputs as &quot;Insufficient data&quot; rather than inventing defaults. Formulas:{" "}
          <Link href="/methodology/" className="underline text-foreground">
            methodology
          </Link>
          . Not investment advice.
        </p>
      </section>

      {/* Fundamentals with sources */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Fundamentals &amp; portfolio disclosures</h2>
        <div className="rounded-lg border border-border bg-card p-4 text-sm space-y-2">
          <Row
            label="NAV per unit"
            value={f?.navPerUnit != null ? formatINR(f.navPerUnit) : "—"}
            date={f?.navDate ? `valuation ${formatDate(f.navDate)}` : undefined}
          />
          <Row label="Gross Asset Value (GAV)" value={formatCr(f?.gavCr)} />
          <Row label="Market Cap" value={formatCr(f?.marketCapCr)} />
          <Row
            label="Loan-to-Value (LTV)"
            value={f?.ltv != null ? `${f.ltv.toFixed(1)}%` : "—"}
            date={f?.ltvDefinition || undefined}
          />
          <Row
            label="Interest Coverage Ratio"
            value={f?.interestCoverage != null ? `${f.interestCoverage.toFixed(2)}x` : "—"}
          />
          {trust.type === "REIT" ? (
            <>
              <Row
                label="Occupancy"
                value={f?.occupancy != null ? `${f.occupancy.toFixed(1)}%` : "—"}
                date={f?.occupancyDefinition || "committed"}
              />
              <Row
                label="WALE"
                value={f?.waleYears != null ? `${f.waleYears.toFixed(1)} years` : "—"}
              />
              <Row
                label="In-place rent"
                value={
                  f?.inPlaceRentPsf != null
                    ? `${formatINR(f.inPlaceRentPsf, { decimals: 0 })} psf`
                    : "—"
                }
              />
              <Row label="Portfolio scale" value={f?.portfolioSizeSummary || "—"} />
            </>
          ) : (
            <>
              <Row
                label="Remaining concession life"
                value={f?.concessionLifeYears != null ? `${f.concessionLifeYears.toFixed(1)} years` : "—"}
              />
              <Row label="Revenue mix" value={formatRevenueMix(f?.revenueMix)} />
              <Row label="Portfolio scale" value={f?.portfolioSizeSummary || "—"} />
            </>
          )}
          {f?.guidanceFY27 != null && (
            <Row
              label="Issuer FY27 DPU Guidance (forward, non-guaranteed)"
              value={typeof f.guidanceFY27 === "number" ? formatINR(f.guidanceFY27) + "/unit" : String(f.guidanceFY27)}
            />
          )}
          {f?.notes && <p className="text-xs text-muted-foreground pt-2">{f.notes}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 text-muted-foreground">
            <span>
              {f?.sourceUrl ? (
                <>
                  Source:{" "}
                  <a
                    href={f.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 underline break-all"
                  >
                    official disclosure
                  </a>
                </>
              ) : (
                "Official source link pending"
              )}
            </span>
            {f?.asOf && <span>Fundamentals updated: {formatDate(f.asOf)}</span>}
          </div>
        </div>
      </section>
    </div>
  );
}

function Row({ label, value, date }: { label: string; value: string; date?: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 border-b border-border/50 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="tnum text-right">
        {value}
        {date && <span className="block text-[11px] text-muted-foreground">{date}</span>}
      </span>
    </div>
  );
}
