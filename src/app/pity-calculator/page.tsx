import { ContentAppBar } from "~/app/_components/content-app-bar";
import { Suspense } from "react";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import Link from "next/link";

import { PityCalculatorClient } from "./_components/pity-calculator-client";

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
        </article>
      </div>
    </main>
  );
}
