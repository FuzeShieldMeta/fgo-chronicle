import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";
import { buildFaqPageJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import {
  MethodologyContent,
  methodologyFaqItems,
} from "./_components/methodology-content";

export const metadata = buildPageMetadata({
  title: "How the forecast works",
  description:
    "Where FGO Chronicle gets its dates and rewards, and how it calculates your resource balance.",
  path: "/methodology",
});

export default function MethodologyPage() {
  return (
    <main className="content-page">
      <ContentAppBar />

      <article className="content-main">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serialiseJsonLd(buildFaqPageJsonLd(methodologyFaqItems)),
          }}
        />
        <h1>How the forecast works</h1>
        <MethodologyContent />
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
      </article>
    </main>
  );
}
