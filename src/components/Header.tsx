"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "./ThemeProvider";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/calculator/", label: "Income Calculator" },
  { href: "/tax/", label: "Tax Simulator" },
  { href: "/portfolio/", label: "Portfolio" },
  { href: "/compare/", label: "Compare" },
  { href: "/methodology/", label: "Methodology" },
];

export function Header() {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();

  const nextTheme = theme === "dark" ? "light" : theme === "light" ? "system" : "dark";
  const themeIcon = theme === "dark" ? "🌙" : theme === "light" ? "☀️" : "💻";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 flex items-center gap-2 sm:gap-4 h-14">
        <Link
          href="/"
          className="font-bold text-base sm:text-lg tracking-tight shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 rounded"
        >
          REIT<span className="text-muted-foreground">/</span>InvIT
          <span className="hidden md:inline text-muted-foreground font-normal text-sm ml-2">
            India Tracker
          </span>
        </Link>
        <nav aria-label="Primary" className="flex-1 overflow-x-auto no-scrollbar flex gap-1 text-xs sm:text-sm">
          {NAV.map((n) => {
            const active =
              n.href === "/"
                ? pathname === "/"
                : pathname.startsWith(n.href.replace(/\/$/, ""));
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`px-2.5 py-1.5 rounded-md whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 ${
                  active
                    ? "bg-muted text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <button
          type="button"
          aria-label={`Toggle theme (current: ${theme}, switch to ${nextTheme})`}
          onClick={() => setTheme(nextTheme)}
          className="shrink-0 h-8 sm:h-9 px-2 sm:px-2.5 rounded-md border border-border flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
          title={`Theme: ${theme} (click for ${nextTheme})`}
        >
          <span aria-hidden="true">{themeIcon}</span>
          <span className="hidden sm:inline capitalize">{theme}</span>
        </button>
      </div>
    </header>
  );
}
