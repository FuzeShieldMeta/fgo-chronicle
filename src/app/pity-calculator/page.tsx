import { ContentAppBar } from "~/app/_components/content-app-bar";
import { Suspense } from "react";
import {
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  serialiseJsonLd,
} from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import Link from "next/link";

import { PityCalculatorClient } from "./_components/pity-calculator-client";
import {
  pityBonusCaption,
  pityExplainerBullets,
  pityFaqItems,
  pityReferenceMilestones,
  soloSsrPercent,
} from "./_lib/pity-reference";

export const revalidate = 3600;

export const metadata = buildPageMetadata({
  title: "FGO Pity & Summon Odds Calculator",
  description:
    "Check your FGO pull count and NP1-NP6 summon odds, including 10+1 bonus pulls and 330-pull pity.",
  path: "/pity-calculator",
});

export default function PityCalculatorPage() {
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
      <ContentAppBar />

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

          <section
            className="sheet-section"
            aria-labelledby="pity-reference-heading"
          >
            <div className="sheet-section-bar">
              <h2 id="pity-reference-heading">
                Pulls &amp; SQ Reference (Solo ★5, {soloSsrPercent}%)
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

          <section
            className="sheet-section"
            aria-labelledby="pity-rules-heading"
          >
            <div className="sheet-section-bar">
              <h2 id="pity-rules-heading">How FGO Pity Works</h2>
            </div>
            <div className="sheet-ref-body">
              <ul className="sheet-ref-list">
                {pityExplainerBullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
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
        </article>
      </div>
    </main>
  );
}
