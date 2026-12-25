// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { loadServantPageData } = vi.hoisted(() => ({
  loadServantPageData: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("~/app/_lib/site-url", () => ({
  siteUrl: new URL("https://fgochronicle.com"),
}));
vi.mock("~/app/servants/servant-forecast", () => ({
  loadServantPageData,
  formatMonthYearUtc: () => "July 2027",
  fullBannerTitle: (banner: { name: string }) => banner.name,
}));
vi.mock("~/app/timeline/_components/servant-share-button", () => ({
  ServantShareButton: () => null,
}));

import ServantBannerPage, {
  generateMetadata,
} from "~/app/servants/[slug]/page";
import { servantSlug } from "~/shared/servant-slug";

function makePageData(servant: {
  id: number;
  name: string;
  className: string;
  rarity: number;
}) {
  return {
    asOf: new Date("2027-01-01T00:00:00Z"),
    servant: {
      ...servant,
      thumbnailUrl: null,
      atlasNaAvailable: true,
      pickups: [],
      nextStandardBanner: null,
      nextAnyBanner: null,
      isLiveNow: false,
    },
    liveStandardBanner: null,
    nextFutureStandardBanner: null,
    savingsTargetDay: null,
    estimatedSq: 0,
    estimatedTickets: 0,
    pulls: 0,
    pityReachedBannerDate: null,
    cumulativePullsByBannerId: {},
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("/servants/[slug] SEO alias surfacing", () => {
  it("renders 'Also known as' subtitle and JSON-LD alternateName while keeping canonical h1 and title", async () => {
    const cases: Array<{
      servant: { id: number; name: string; className: string; rarity: number };
      expectedSubtitle: string;
      expectedAlternateNames: string[];
    }> = [
      {
        servant: {
          id: 386,
          name: "Altria Caster",
          className: "Berserker",
          rarity: 5,
        },
        expectedSubtitle:
          "Also known as: Bakatoria, Berserktoria, Zerktoria, Zerctoria",
        expectedAlternateNames: [
          "Bakatoria",
          "Berserktoria",
          "Zerktoria",
          "Zerctoria",
          "Summer Castoria",
          "Castoria",
        ],
      },
      {
        servant: {
          id: 419,
          name: "Mysterious Executor C.I.E.L",
          className: "Moon Cancer",
          rarity: 5,
        },
        expectedSubtitle: "Also known as: Ciel",
        expectedAlternateNames: ["Ciel"],
      },
      {
        servant: {
          id: 450,
          name: "Jade Rabbit",
          className: "Moon Cancer",
          rarity: 5,
        },
        expectedSubtitle:
          "Also known as: Summer Shiki, Summer Ryougi Shiki, Moon Shiki",
        expectedAlternateNames: [
          "Summer Shiki",
          "Summer Ryougi Shiki",
          "Moon Shiki",
        ],
      },
      {
        servant: {
          id: 316,
          name: "Oberon",
          className: "Pretender",
          rarity: 5,
        },
        expectedSubtitle: "Also known as: Mothman",
        expectedAlternateNames: ["Mothman"],
      },
      {
        servant: {
          id: 444,
          name: "U-Olga Marie",
          className: "Beast",
          rarity: 5,
        },
        expectedSubtitle: "Also known as: Olga, Olga Marie",
        expectedAlternateNames: ["Olga", "Olga Marie"],
      },
      {
        servant: {
          id: 37,
          name: "Zhuge Liang (Lord El-Melloi II)",
          className: "Caster",
          rarity: 5,
        },
        expectedSubtitle: "Also known as: Waver, Waver Velvet",
        expectedAlternateNames: ["Waver", "Waver Velvet"],
      },
    ];

    for (const testCase of cases) {
      const slug = servantSlug(testCase.servant.id, testCase.servant.name);
      loadServantPageData.mockResolvedValueOnce(makePageData(testCase.servant));
      const element = await ServantBannerPage({
        params: Promise.resolve({ slug }),
      });
      const html = renderToStaticMarkup(element);

      expect(html).toContain(`<h1>${testCase.servant.name}</h1>`);
      expect(html).toContain(
        `<p class="servant-header-aliases">${testCase.expectedSubtitle}</p>`,
      );

      const jsonLdMatches = [
        ...html.matchAll(
          /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
        ),
      ].map((match) => JSON.parse(match[1]!) as Record<string, unknown>);
      const servantSchema = jsonLdMatches.find(
        (item) => item["@type"] === "Thing",
      );
      expect(servantSchema).toBeDefined();
      expect(servantSchema?.name).toBe(testCase.servant.name);
      expect(servantSchema?.alternateName).toEqual(
        testCase.expectedAlternateNames,
      );

      // Canonical <title> stays anchored to canonical name without alias stuffing
      loadServantPageData.mockResolvedValueOnce(makePageData(testCase.servant));
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug }),
      });
      const expectedTitle =
        testCase.servant.name.length <= 21
          ? `${testCase.servant.name} FGO NA Banners & Dates`
          : `${testCase.servant.name} Banners & Dates`;
      expect(metadata.title).toBe(expectedTitle);
    }
  });

  it("omits 'Also known as' and alternateName while still emitting Thing JSON-LD with sameAs for servants without curated display aliases", async () => {
    loadServantPageData.mockResolvedValueOnce(
      makePageData({
        id: 2,
        name: "Altria Pendragon",
        className: "Saber",
        rarity: 5,
      }),
    );

    const element = await ServantBannerPage({
      params: Promise.resolve({ slug: "2-altria-pendragon" }),
    });
    const html = renderToStaticMarkup(element);

    expect(html).not.toContain("Also known as:");
    expect(html).not.toContain("servant-header-aliases");
    expect(html).toContain('"@type":"Thing"');
    expect(html).not.toContain('"alternateName"');
    expect(html).toContain(
      '"sameAs":["https://apps.atlasacademy.io/db/NA/servant/2"]',
    );
  });
});
