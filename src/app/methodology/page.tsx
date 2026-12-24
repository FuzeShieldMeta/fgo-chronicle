import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";
import { buildFaqPageJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import {
  MethodologyContent,
  methodologyFaqItems,
} from "./_components/methodology-content";

export const metadata = buildPageMetadata({
  title: "FGO Forecast Methodology & Data Sources",
  description:
    "How FGO Chronicle projects NA banner dates two years from JP and calculates Saint Quartz, ticket income, event rewards, and pity forecasts.",
  path: "/methodology",
});

export default function MethodologyPage() {
  return (
    <main className="content-page">
      <ContentAppBar />

      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: serialiseJsonLd(buildFaqPageJsonLd(methodologyFaqItems)),
            }}
          />
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <h1>How the forecast works</h1>
            </div>
          </header>
          <div className="sheet-prose">
            <MethodologyContent>
              <section>
                <h2>Frequently asked questions</h2>
                <dl>
                  {methodologyFaqItems.map((item) => (
                    <div key={item.question}>
                      <dt>
                        <strong>{item.question}</strong>
                      </dt>
                      <dd>{item.answer}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </MethodologyContent>
          </div>
        </article>
      </div>
    </main>
  );
}
