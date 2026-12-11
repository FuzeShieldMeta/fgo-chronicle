import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { PityCalculatorClient } from "./_components/pity-calculator-client";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "FGO Pity & Summon Odds Calculator",
  description:
    "Check your FGO pull count and NP1-NP6 summon odds, including 10+1 bonus pulls and 330-pull pity.",
  alternates: {
    canonical: "/pity-calculator",
  },
  openGraph: {
    url: "/pity-calculator",
    title: "FGO Pity & Summon Odds Calculator",
    description:
      "Check your FGO pull count and NP1-NP6 summon odds, including 10+1 bonus pulls and 330-pull pity.",
  },
};

export default function PityCalculatorPage() {
  return (
    <main className="content-page">
      <header className="content-app-bar">
        <Link
          className="content-brand"
          href="/"
          aria-label="FGO Chronicle home"
        >
          <span className="timeline-brand-mark" aria-hidden="true" />
          <span>FGO Chronicle</span>
        </Link>
        <Link className="content-back-link" href="/">
          Open planner
        </Link>
      </header>

      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <Suspense
            fallback={
              <>
                <header className="sheet-header">
                  <div className="sheet-header-titles">
                    <h1>FGO Pity &amp; Summon Odds Calculator</h1>
                  </div>
                  <div className="sheet-header-actions">
                    <Link className="sheet-header-link" href="/">
                      Open timeline planner →
                    </Link>
                  </div>
                </header>
                <div className="sheet-callout">
                  <p>Loading summon calculator…</p>
                </div>
              </>
            }
          >
            <PityCalculatorClient />
          </Suspense>
        </article>
      </div>
    </main>
  );
}
