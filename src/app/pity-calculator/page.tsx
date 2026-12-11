import type { Metadata } from "next";
import Link from "next/link";

import { PityCalculatorClient } from "./_components/pity-calculator-client";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "FGO Pity & Summon Odds Calculator",
  description:
    "Check your FGO roll count and NP1-NP6 summon odds, including 10+1 bonus rolls and 330-pull pity.",
  alternates: {
    canonical: "/pity-calculator",
  },
  openGraph: {
    url: "/pity-calculator",
    title: "FGO Pity & Summon Odds Calculator",
    description:
      "Check your FGO roll count and NP1-NP6 summon odds, including 10+1 bonus rolls and 330-pull pity.",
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

      <article className="content-main">
        <h1>FGO Pity &amp; Summon Odds Calculator</h1>
        <p className="content-lead">
          Check how many rolls your Saint Quartz, Summon Tickets, and fragments
          give you, along with NP1&ndash;NP6 odds and 330-pull pity (900 SQ).
        </p>
        <PityCalculatorClient />
      </article>
    </main>
  );
}
