import { SCORECARD_WEIGHTS } from "@/lib/metrics";

export const metadata = { title: "Methodology & Sources — REIT/InvIT Tracker" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <div className="text-sm text-muted-foreground space-y-2 leading-relaxed">{children}</div>
    </section>
  );
}

function Weights({ rows }: { rows: [string, string][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border my-2 bg-card">
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-t border-border first:border-0">
              <td className="px-3 py-1.5 text-muted-foreground">{k}</td>
              <td className="px-3 py-1.5 tnum text-right font-medium text-foreground">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MethodologyPage() {
  const pct = (w: number) => `${Math.round(w * 100)}%`;

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Methodology &amp; sources</h1>
        <p className="text-muted-foreground mt-1 text-sm sm:text-base">
          Exact metric formulas, SEBI 2025–2026 regulatory rules, TY 2026-27 tax engine, and verified
          data provenance. No black boxes.
        </p>
      </div>

      <Section title="1. Retail Universe &amp; Asset-Class Separation">
        <p>
          Only lot-1 publicly offered retail trusts (<code className="text-foreground">lotSize === 1</code>,
          verified ISIN and NSE/BSE series <code className="text-foreground">RR</code> /{" "}
          <code className="text-foreground">IV</code>) in <code className="text-foreground">data/trusts.json</code>{" "}
          are included in the core tables and <code className="text-foreground">/trust/[symbol]/</code> routes.
          Large-lot private InvITs (₹25 lakh minimum lot) and active IPO pipeline trusts (such as{" "}
          <strong className="text-foreground">NDRINVIT</strong>) are kept separately in{" "}
          <code className="text-foreground">data/candidates.json</code>, and SM REIT schemes remain
          deferred until scheme-level ISIN modeling is added.
        </p>
        <p>
          REITs and InvITs are never ranked together or condensed into an overall &quot;#1 best
          trust&quot; score. Commercial office/retail leases carry fundamentally different cash-flow
          risks than toll roads, HAM annuities, or power transmission concessions.
        </p>
      </Section>

      <Section title="2. Key 2025–2026 SEBI Circulars Reflected in the UI">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong className="text-foreground">
              28 Nov 2025 REIT Reclassification (SEBI/HO/24/13/12(1)2025-IMD-POD-2/I/157/2025, eff. 1 Jan 2026):
            </strong>{" "}
            Reclassified REITs as <strong className="text-foreground">&quot;equity-related&quot;</strong>{" "}
            instruments for Mutual Funds and SIFs (eligible for equity indices from 1 Jul 2026),
            while InvITs remain <strong className="text-foreground">Hybrid</strong> instruments.
          </li>
          <li>
            <strong className="text-foreground">
              11 Jul 2025 Master Circulars (SEBI/HO/DDHS-PoD-2/P/CIR/2025/99):
            </strong>{" "}
            Authoritative baseline for Para 3.19 NDCF computation, Reg 18 minimum 90% NDCF
            distribution obligation, and Reg 21 half-yearly valuation rules.
          </li>
          <li>
            <strong className="text-foreground">
              15 May 2026 InvIT Borrowing &amp; Quarterly NAV Rule (SEBI/HO/DDHS/DDHS-PoD-2/I/11700/2026):
            </strong>{" "}
            Governs InvIT leverage above 49%, paired with mandatory quarterly NAV reporting when
            consolidated borrowing reaches ≥49%.
          </li>
          <li>
            <strong className="text-foreground">
              14 Aug 2026 Road InvIT Major Maintenance (MM) NDCF Amendment (HO/17/11/17(5)2026-DDHS-POD2/I/18791/2026):
            </strong>{" "}
            Amends Para 3.19 and adds Note 12 allowing road InvITs (with ≥60% unitholder approval
            u/r 22(5) and auditor certification) to add back external-debt-funded Major Maintenance
            expenditure to NDCF. This site tracks both{" "}
            <code className="text-foreground">ndcfReported</code> and{" "}
            <code className="text-foreground">mmAddbackAmount</code>, and compares road InvITs on{" "}
            <strong className="text-foreground">Ex-MM NDCF Coverage</strong>:{" "}
            <code className="text-foreground">(ndcfReported − mmAddbackAmount) ÷ distributionDeclared</code>.
          </li>
        </ul>
      </Section>

      <Section title="3. Metric Definitions &amp; Data-Honesty Rules">
        <p>
          <strong className="text-foreground">TTM vs Annualised DPU:</strong>{" "}
          <code className="text-foreground">ttmStatus = &quot;complete&quot;</code> requires{" "}
          <strong className="text-foreground">4 contiguous calendar quarters</strong> ending within
          180 days of the reference date. Trusts with 1–3 contiguous recent quarters show{" "}
          <code className="text-foreground">annualisedDpu = sumDpu × (4 / n)</code> clearly badged
          as <strong className="text-foreground">Annualised n/4</strong> — never mislabeled as full
          4-quarter TTM.
        </p>
        <p>
          <strong className="text-foreground">Split Completeness &amp; Null Non-Coercion:</strong>{" "}
          Unknown component fields remain <code className="text-foreground">null</code> (rendered as
          &quot;—&quot;) and are <strong className="text-foreground">never coerced to ₹0</strong>. If
          any quarter in the trailing window lacks <code className="text-foreground">returnOfCapital</code>{" "}
          or has an incomplete split (<code className="text-foreground">splitCompleteness !== &quot;complete&quot;</code>),{" "}
          <code className="text-foreground">recurringDpu</code>,{" "}
          <code className="text-foreground">recurringYield</code>, and{" "}
          <code className="text-foreground">rocSharePct</code> are suppressed to{" "}
          <code className="text-foreground">null</code> (&quot;Split incomplete&quot;).
        </p>
        <p>
          <strong className="text-foreground">Important Economic Caveat on Recurring Yield:</strong>{" "}
          Subtracting Return of Capital follows <strong className="text-foreground">tax/legal classification</strong>,
          not guaranteed operating cash-flow permanence — SPV debt amortization and cash structuring
          vary across trusts.
        </p>
        <p>
          <strong className="text-foreground">NAV Freshness &amp; Suppression (REIT-07):</strong>{" "}
          Age is computed strictly from <code className="text-foreground">fundamentals.navDate</code>{" "}
          (valuation date, never script fetch date):{" "}
          <strong className="text-foreground">≤6 months</strong> = Fresh,{" "}
          <strong className="text-foreground">6–9 months</strong> = Aging,{" "}
          <strong className="text-foreground">&gt;9 months or undated</strong> = Stale (suppresses{" "}
          <code className="text-foreground">navPremiumPct</code> to <code className="text-foreground">null</code>).
        </p>
      </Section>

      <Section title="4. Scorecard Weights &amp; Exact Implemented Formulas">
        <p>
          All scores are bounded to <code className="text-foreground">0–100</code> using
          asset-class-specific inputs with <strong className="text-foreground">zero invented defaults</strong>{" "}
          (e.g., InvITs never receive a fake occupancy value). If any required input for a card is
          missing or stale-suppressed, that scorecard returns{" "}
          <code className="text-foreground">null</code> and displays{" "}
          <strong className="text-foreground">&quot;Insufficient data&quot;</strong> with the missing
          fields listed.
        </p>

        <p className="font-medium text-foreground">Income (REIT &amp; InvIT)</p>
        <Weights
          rows={[
            [
              "Recurring yield (excl. ROC) — clamp0100((recurringYield / 10) × 100)",
              pct(SCORECARD_WEIGHTS.income.recurringYield),
            ],
            [
              "Effective NDCF / Ex-MM coverage — clamp0100(((cov − 0.8) / 0.6) × 100)",
              pct(SCORECARD_WEIGHTS.income.ndcfCoverage),
            ],
            [
              "YoY DPU growth (8 contiguous qtrs) — clamp0100(50 + yoyGrowthPct × 5)",
              pct(SCORECARD_WEIGHTS.income.dpuGrowth),
            ],
            [
              "ROC discipline — clamp0100(100 − rocSharePct × 2)",
              pct(SCORECARD_WEIGHTS.income.rocDiscipline),
            ],
          ]}
        />

        <p className="font-medium text-foreground">Value (REIT &amp; InvIT)</p>
        <Weights
          rows={[
            [
              "Discount to fresh/aging NAV — clamp0100(50 − navPremiumPct × 2.5)",
              pct(SCORECARD_WEIGHTS.value.navDiscount),
            ],
            [
              "Leverage (LTV) — clamp0100(100 − ltv × 1.5)",
              pct(SCORECARD_WEIGHTS.value.ltv),
            ],
          ]}
        />

        <p className="font-medium text-foreground">Safety — REIT vs InvIT</p>
        <Weights
          rows={[
            ["REIT: LTV — clamp0100(100 − ltv × 1.5)", pct(SCORECARD_WEIGHTS.safety.REIT.ltv)],
            ["REIT: Committed occupancy — clamp0100(occupancy)", pct(SCORECARD_WEIGHTS.safety.REIT.occupancy)],
            ["REIT: WALE — clamp0100((waleYears / 10) × 100)", pct(SCORECARD_WEIGHTS.safety.REIT.waleYears)],
            ["InvIT: LTV — clamp0100(100 − ltv × 1.4)", pct(SCORECARD_WEIGHTS.safety.InvIT.ltv)],
            [
              "InvIT: Ex-MM / NDCF coverage — clamp0100(((cov − 0.8) / 0.6) × 100)",
              pct(SCORECARD_WEIGHTS.safety.InvIT.exMmNdcfCoverage),
            ],
            [
              "InvIT: Concession life — clamp0100((concessionLifeYears / 20) × 100)",
              pct(SCORECARD_WEIGHTS.safety.InvIT.concessionLifeYears),
            ],
          ]}
        />

        <p className="font-medium text-foreground">Growth — REIT vs InvIT</p>
        <Weights
          rows={[
            ["REIT: YoY DPU growth — clamp0100(50 + yoyGrowthPct × 5)", pct(SCORECARD_WEIGHTS.growth.REIT.dpuGrowth)],
            ["REIT: Committed occupancy — clamp0100(occupancy)", pct(SCORECARD_WEIGHTS.growth.REIT.occupancy)],
            ["REIT: WALE — clamp0100((waleYears / 10) × 100)", pct(SCORECARD_WEIGHTS.growth.REIT.waleYears)],
            ["InvIT: YoY DPU growth — clamp0100(50 + yoyGrowthPct × 5)", pct(SCORECARD_WEIGHTS.growth.InvIT.dpuGrowth)],
            [
              "InvIT: Concession life — clamp0100((concessionLifeYears / 20) × 100)",
              pct(SCORECARD_WEIGHTS.growth.InvIT.concessionLifeYears),
            ],
            [
              "InvIT: NDCF / Ex-MM coverage — clamp0100(((cov − 0.8) / 0.6) × 100)",
              pct(SCORECARD_WEIGHTS.growth.InvIT.ndcfCoverage),
            ],
          ]}
        />
      </Section>

      <Section title="5. Data Provenance &amp; Licensing Disclosure">
        <p>
          <strong className="text-foreground">Prices (Delayed EOD):</strong> Stored reference prices
          come from Upstox v2 historical-candle (<code className="text-foreground">/v2/historical-candle</code>)
          end-of-day snapshots (or dated initial EOD snapshots), refreshed via GitHub Actions when an
          Upstox Analytics token is configured. There is no public &quot;BSE India public API&quot;
          feed — live and public exchange data redistribution require paid commercial licenses from
          NSE Data &amp; Analytics / BSE Information Products, and Upstox&apos;s API Usage Policy
          prohibits third-party website quote redistribution. Accordingly, every interactive table,
          trust detail page, and calculator lets you enter your own reference price locally in the
          browser.
        </p>
        <p>
          <strong className="text-foreground">Distributions &amp; Fundamentals:</strong> Compiled from
          official trust Investor Relations portals, exchange board-outcome filings, annual Form 77
          (ex-Form 64B) reconciliations, Indian REITs Association (IRA) / Bharat InvITs Association
          (BIA) data, and SEBI registries (<code className="text-foreground">intmId=42/20/48</code>).
          Every entry carries an explicit valuation/filing date and source link.
        </p>
      </Section>

      <Section title="6. Tax Year 2026-27 (Income-tax Act, 2025 + TOLA 2026 + CBDT Notif. 157/2026)">
        <p>
          For a resident Indian individual under TY 2026-27 (eff. 1 Apr 2026):{" "}
          <strong className="text-foreground">SPV Interest</strong> (s.223 + Sch V Sl. 3) and{" "}
          <strong className="text-foreground">Direct REIT Rent</strong> (Sch V Sl. 4) are taxed at
          New Regime slab rates (0%–4L, 5% 4–8L, 10% 8–12L, 15% 12–16L, 20% 16–20L,{" "}
          <strong className="text-foreground">25% 20–24L</strong>, 30% &gt;24L) + surcharge +{" "}
          <strong className="text-foreground">4% Health &amp; Education Cess</strong>, with{" "}
          <strong className="text-foreground">10% TDS u/s 393(1)</strong>.
        </p>
        <p>
          Under <strong className="text-foreground">TOLA 2026 (Act 21 of 2026)</strong> and{" "}
          <strong className="text-foreground">CBDT Notification No. 157/2026 (30 Nov 2026)</strong>,{" "}
          <strong className="text-foreground">SPV dividends</strong> are tax-exempt u/s 11 + Sch V
          Sl. 5 (irrespective of SPV s.200 election) with{" "}
          <strong className="text-foreground">0% resident TDS</strong> (Note: resident interim 10%
          TDS deducted Apr–Nov 2026 is claimable as TDS credit; NRI s.393(2) Table Sr. 6(b) 10% TDS
          was not amended by Notif. 157/2026). Trust-taxed <strong className="text-foreground">&quot;Other&quot;</strong>{" "}
          income is exempt u/s 223(2).
        </p>
        <p>
          <strong className="text-foreground">Return of Capital (ROC)</strong> reduces cost basis u/s
          72(4) (and cumulative ROC exceeding original trust issue price <code className="text-foreground">B</code>{" "}
          triggers IFoS tax u/s 92(2)(k)). Listed unit sales incur{" "}
          <strong className="text-foreground">20% STCG u/s 196(1)</strong> (≤12 months) or{" "}
          <strong className="text-foreground">12.5% LTCG u/s 198(2)(a)</strong> (&gt;12 months)
          above the shared ₹1,25,000 annual exemption + surcharge (max 15%) + 4% HEC, with{" "}
          <strong className="text-foreground">no s.156 rebate</strong>. Form 121 (ex-15G/15H) is not
          accepted u/s 393(6); trusts report in Form 76 / Form 77 / Form 131.
        </p>
      </Section>

      <div className="rounded-lg border border-border bg-card p-4 text-xs text-muted-foreground">
        Educational resource only — not SEBI-registered investment advice or tax advice. Always
        verify against primary exchange/issuer filings and consult a Chartered Accountant before
        making investment or tax filing decisions.
      </div>
    </div>
  );
}
