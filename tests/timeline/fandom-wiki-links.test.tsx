// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildServantJsonLd } from "~/app/_lib/json-ld";
import { ExternalReferenceLinks } from "~/app/timeline/_components/external-reference-links";
import { servantExternalLink } from "~/shared/featured-servants";

afterEach(cleanup);

describe("ExternalReferenceLinks", () => {
  it("places Official notice first and Fandom Wiki second on OFFICIAL NA entries", () => {
    render(
      <ExternalReferenceLinks
        name="New Year 2027"
        status="OFFICIAL"
        officialSourceUrl="https://webview.fate-go.us/2027/0101_new_year/"
        wikiUrl="https://fategrandorder.fandom.com/wiki/New_Year_2027/US"
      />,
    );

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]?.textContent).toContain("Official notice");
    expect(links[0]?.getAttribute("href")).toBe(
      "https://webview.fate-go.us/2027/0101_new_year/",
    );
    expect(links[0]?.getAttribute("rel")).toBe("noopener noreferrer");

    expect(links[1]?.textContent).toContain("Fandom Wiki");
    expect(links[1]?.getAttribute("href")).toBe(
      "https://fategrandorder.fandom.com/wiki/New_Year_2027/US",
    );
    expect(links[1]?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("omits Official notice on PROJECTED entries and renders Fandom Wiki only", () => {
    render(
      <ExternalReferenceLinks
        name="Projected Event"
        status="PROJECTED"
        officialSourceUrl="https://webview.fate-go.us/2027/0101_new_year/"
        wikiUrl="https://fategrandorder.fandom.com/wiki/Projected_Event"
      />,
    );

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toContain("Fandom Wiki");
  });

  it("renders nothing when neither an official NA notice nor a valid Fandom Wiki URL is present", () => {
    const { container } = render(
      <ExternalReferenceLinks
        name="No Links"
        status="PROJECTED"
        officialSourceUrl="https://news.fate-go.jp/2025/0101/"
        wikiUrl={null}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe("servantExternalLink", () => {
  it("defaults to Atlas Academy and switches to Fandom Wiki when preferred (falling back to Atlas when wikiUrl is null)", () => {
    const defaultAtlas = servantExternalLink({
      id: 119,
      name: "Altria Pendragon (Lancer)",
      className: "Lancer",
      atlasNaAvailable: true,
      wikiUrl:
        "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)",
    });
    expect(defaultAtlas).toEqual({
      href: "https://apps.atlasacademy.io/db/NA/servant/119/skill-1",
      label: "Atlas",
      ariaLabel:
        "Altria Pendragon (Lancer) - Atlas Academy (opens in a new tab)",
      kind: "atlas",
    });

    const fandomPreferred = servantExternalLink(
      {
        id: 119,
        name: "Altria Pendragon (Lancer)",
        className: "Lancer",
        atlasNaAvailable: true,
        wikiUrl:
          "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)",
      },
      undefined,
      "fandom",
    );
    expect(fandomPreferred).toEqual({
      href: "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)",
      label: "Fandom Wiki",
      ariaLabel:
        "Altria Pendragon (Lancer) - FGO Fandom Wiki (opens in a new tab)",
      kind: "wiki",
    });

    const withoutWiki = servantExternalLink(
      {
        id: 2,
        name: "Altria Pendragon",
        className: "Saber",
        atlasNaAvailable: true,
        wikiUrl: null,
      },
      "Artoria Pendragon",
      "fandom",
    );
    expect(withoutWiki).toEqual({
      href: "https://apps.atlasacademy.io/db/NA/servant/2/skill-1",
      label: "Atlas",
      ariaLabel:
        "Artoria Pendragon (Saber) - Atlas Academy (opens in a new tab)",
      kind: "atlas",
    });
  });
});

describe("buildServantJsonLd", () => {
  it("emits Thing JSON-LD with sameAs even when alternateNames is empty", () => {
    expect(
      buildServantJsonLd({
        name: "Altria Pendragon",
        url: "https://fgochronicle.com/servants/2-altria-pendragon",
        alternateNames: [],
        sameAs: [
          "https://apps.atlasacademy.io/db/NA/servant/2",
          "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon",
        ],
      }),
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "Thing",
      name: "Altria Pendragon",
      url: "https://fgochronicle.com/servants/2-altria-pendragon",
      sameAs: [
        "https://apps.atlasacademy.io/db/NA/servant/2",
        "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon",
      ],
    });
  });
});
