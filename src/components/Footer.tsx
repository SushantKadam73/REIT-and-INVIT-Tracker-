import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-border mt-12">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-8 text-xs text-muted-foreground space-y-3">
        <p className="font-medium text-foreground">
          Educational tool — not investment or tax advice.
        </p>
        <p>
          This site is an independent educational resource. It is not registered with SEBI as an
          investment adviser or research analyst, and nothing here is a recommendation to buy, hold,
          or sell any security. REITs and InvITs carry market, interest-rate, occupancy/traffic, and
          leverage risks — read each trust&apos;s official disclosures and consult a registered
          advisor or Chartered Accountant before acting.
        </p>
        <p>
          <strong>Data provenance &amp; delayed EOD pricing:</strong> Stored reference prices are
          delayed end-of-day (EOD) closes from Upstox v2 historical-candle snapshots (when refreshed;
          never live or intraday quotes). Public redistribution of exchange quotes is restricted under
          Upstox API terms and NSE Data &amp; Analytics / BSE Information Products licensing tariffs —
          you can override any reference price locally in your browser to evaluate yields and P/NAV.
        </p>
        <p>
          Distributions, component splits, NAV, LTV, occupancy/concession life, and NDCF metrics
          are compiled from official trust investor-relations disclosures, exchange outcome filings,
          annual Form 77 (ex-Form 64B) tax reconciliations, and IRA / BIA data — each with an
          explicit &quot;as of&quot; date and source link.
        </p>
        <p>
          <strong>Privacy:</strong> Portfolio simulator entries are stored strictly in your
          browser&apos;s <code className="text-foreground">localStorage</code> (key{" "}
          <code className="text-foreground">reit_invit_portfolio_v1</code>) — no accounts, no
          cookies, and nothing is sent to any server.
        </p>
        <p className="pt-2">
          © {new Date().getFullYear()} REIT/InvIT Tracker India ·{" "}
          <Link href="/methodology/" className="underline hover:text-foreground">
            Methodology, SEBI circulars &amp; sources
          </Link>
        </p>
      </div>
    </footer>
  );
}
