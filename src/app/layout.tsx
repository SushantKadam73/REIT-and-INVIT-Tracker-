import type { Metadata } from "next";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ThemeProvider } from "@/components/ThemeProvider";

export const metadata: Metadata = {
  title: "REIT & InvIT Tracker — India",
  description:
    "Educational tracker for Indian public REITs and InvITs: component-level distribution history, dated NAV & NDCF coverage, TY 2026-27 tax simulator, and browser-local cash-flow modeler.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen flex flex-col">
        <ThemeProvider>
          <Header />
          <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-6">
            {children}
          </main>
          <Footer />
        </ThemeProvider>
      </body>
    </html>
  );
}
