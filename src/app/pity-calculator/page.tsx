import Link from "next/link";
import { Suspense } from "react";

import { ContentAppBar } from "~/app/_components/content-app-bar";
import {
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  serialiseJsonLd,
} from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import { activeScheduleYears } from "~/app/timeline/_lib/schedule-date";
import { PityCalculatorClient } from "./_components/pity-calculator-client";
import {
  pityBonusCaption,
  pityFaqItems,
  pityReferenceMilestones,
  soloSsrPercent,
} from "./_lib/pity-reference";

export const metadata = buildPageMetadata({
  title: "FGO Pity & Summon Odds Calculator",
  description:
    "Check your FGO pull count and NP1-NP6 summon odds, including 10+1 bonus pulls and 330-pull pity.",
  path: "/pity-calculator",
});

export default function PityCalculatorPage() {
  const activeYear = activeScheduleYears()[0]!;

  return (
    <main className="content-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd(
            buildBreadcrumbJsonLd(
              [
                { name: "Home", path: "/" },
                { name: "Pity calculator", path: "/pity-calculator" },
              ],
              siteUrl,
            ),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd(buildFaqPageJsonLd(pityFaqItems)),
        }}
      />
      <ContentAppBar href="/" label="Open planner" />

      <div className="pity-sheet-wrap">
        <article className="pity-sheet">
          <Suspense
            fallback={
              <>
                <div className="pity-top-band">
                  <header className="pity-editorial-header">
                    <div className="pity-header-titles">
                      <h1>FGO Pity &amp; Summon Odds Calculator</h1>
                      <p className="pity-header-nudge">
                        Check your pull count and NP1–NP6 odds with 10+1 bonus
                        rolls and 330-pull hard pity.
                      </p>
                    </div>
                    <div className="pity-header-actions">
                      <Link className="sheet-btn-primary" href="/">
                        Open planner
                      </Link>
                    </div>
                  </header>
                </div>
                <div className="sheet-callout">
                  <p>Loading summon calculator…</p>
                </div>
              </>
            }
          >
            <PityCalculatorClient />
          </Suspense>

          <section
            className="sheet-section"
            aria-labelledby="pity-reference-heading"
          >
            <div className="sheet-section-bar">
              <h2 id="pity-reference-heading">
                Pulls &amp; SQ Reference (★5, {soloSsrPercent}%)
              </h2>
              <span className="sheet-section-count">With 10+1 bonus</span>
            </div>
            <div className="sheet-ref-body">
              <table className="sheet-ref-table">
                <thead>
                  <tr>
                    <th scope="col">Target odds</th>
                    <th scope="col" className="sheet-ref-num">
                      Pulls
                    </th>
                    <th scope="col" className="sheet-ref-num">
                      Saint Quartz
                    </th>
                    <th scope="col" className="sheet-ref-num">
                      Tickets
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pityReferenceMilestones.map((row) => (
                    <tr
                      key={row.id}
                      data-pity={row.isHardPity ? "true" : undefined}
                    >
                      <th scope="row">{row.label}</th>
                      <td className="sheet-ref-num">
                        {row.pulls.toLocaleString("en-NZ")}
                      </td>
                      <td className="sheet-ref-num">
                        {row.quartz.toLocaleString("en-NZ")} SQ
                      </td>
                      <td className="sheet-ref-num">
                        {row.tickets.toLocaleString("en-NZ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="sheet-ref-caption">{pityBonusCaption}</p>
            </div>
          </section>

          <section className="sheet-section" aria-labelledby="pity-faq-heading">
            <div className="sheet-section-bar">
              <h2 id="pity-faq-heading">Frequently Asked Questions</h2>
            </div>
            <div className="sheet-ref-body">
              <dl className="sheet-faq-list">
                {pityFaqItems.map((item) => (
                  <div key={item.question} className="sheet-faq-item">
                    <dt>{item.question}</dt>
                    <dd>{item.answer}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <footer className="servant-footer">
            <nav aria-label="Site links" className="servant-site-footer">
              <Link href="/">Planner</Link>
              <Link href={`/schedule/${activeYear}`}>
                {activeYear} schedule
              </Link>
              <Link href="/servants">Servants</Link>
              <Link href="/pity-calculator">Pity calculator</Link>
              <Link href="/methodology">Methodology</Link>
              <Link href="/privacy">Privacy</Link>
            </nav>
          </footer>
        </article>
      </div>
    </main>
  );
}
