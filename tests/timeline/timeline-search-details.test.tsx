import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const response = vi.hoisted(() => ({
  data: undefined as
    { results: TimelineSearchEntry[]; hasMore: boolean } | undefined,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
}));
vi.mock("~/trpc/react", () => ({
  api: { timeline: { search: { useQuery: () => response } } },
}));
import {
  TimelineSearchDetails,
  TimelineSearchResult,
} from "~/app/timeline/_components/timeline-search-details";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
beforeEach(() => {
  response.data = undefined;
  response.isError = false;
  response.isFetching = false;
});

describe("search sidebar", () => {
  it("uses the shared field styling and concise accessible hint", () => {
    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain('class="timeline-search-field"');
    expect(html).toContain('for="timeline-search-input"');
    expect(html).toContain('aria-describedby="timeline-search-status"');
    expect(html).toContain("Enter at least two characters.");
    expect(html).not.toContain("two-year");
    expect(html).toContain('class="timeline-close-button"');
  });
});

const banner: TimelineSearchEntry = {
  key: "banner:one",
  name: "Anniversary Pickup",
  kind: "BANNER",
  status: "PROJECTED",
  startsAt: new Date("2026-10-16T00:00:00Z"),
  endsAt: null,
  startsAtPrecision: "DATE_ONLY",
  endsAtPrecision: null,
  servants: [
    {
      id: 1,
      name: "Gareth",
      className: "Lancer",
      thumbnailUrl: "https://static.atlasacademy.io/JP/Faces/f_1.png",
    },
    {
      id: 2,
      name: "Altria Pendragon",
      className: "Saber",
      thumbnailUrl: "https://static.atlasacademy.io/JP/Faces/f_2.png",
    },
    { id: 3, name: "Mash", className: "Shielder" },
    { id: 4, name: "Merlin", className: "Caster" },
  ],
};
function result(
  query: string,
  expanded = false,
  entry = banner,
  opening = false,
  failed = false,
) {
  return renderToStaticMarkup(
    <TimelineSearchResult
      entry={entry}
      query={query}
      now={new Date("2026-10-10T00:00:00Z")}
      timeZone="Pacific/Auckland"
      disabled={opening}
      opening={opening}
      failed={failed}
      expanded={expanded}
      onExpandedChange={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
}
describe("search feedback", () => {
  function panel() {
    return renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  }
  it.each([false, true])(
    "retains current-query results during a refresh (failed: %s)",
    (failed) => {
      response.data = { results: [banner], hasMore: false };
      response.isFetching = !failed;
      response.isError = failed;
      const html = panel();
      expect(html).toContain("Anniversary Pickup");
      expect(html).toContain(
        failed ? "Showing the last results" : "Updating results",
      );
      if (failed) {
        expect(html).toContain("Retry search");
        expect(html).toContain('aria-live="polite"');
      } else {
        expect(html).toContain('aria-live="off"');
      }
      expect(html).toContain('class="timeline-search-controls"');
      expect(html).toContain('class="timeline-search-results"');
    },
  );
  it("keeps the initial error recoverable without inventing results", () => {
    response.isError = true;
    const html = panel();
    expect(html).toContain("Search could not load");
    expect(html).toContain("Retry search");
    expect(html).not.toContain("Anniversary Pickup");
  });
  it("puts opening progress and retry guidance on the affected row", () => {
    expect(result("artoria", false, banner, true)).toContain(
      'aria-busy="true"',
    );
    expect(result("artoria", false, banner, true)).toContain(
      "Opening campaign…",
    );
    expect(result("artoria")).not.toContain("Opening campaign…");
    expect(result("artoria", false, banner, false, true)).toContain(
      "Select it again to retry",
    );
  });
});
describe("search servant previews", () => {
  it("shows alias matches with clickable 64px-intrinsic responsive servant links outside the campaign button", () => {
    const html = result("artoria");
    const button = html.slice(
      html.indexOf("<button"),
      html.indexOf("</button>"),
    );
    expect(button).toContain("Anniversary Pickup");
    expect(button).not.toContain("<a ");
    expect(button).not.toContain("<summary");
    expect(html).toContain(
      '<strong class="timeline-search-servant-name">Altria Pendragon</strong>',
    );
    expect(html).toContain('class="timeline-search-servant-link"');
    expect(html).toContain('width="64"');
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain("Gareth");
    expect(html).toContain("Show 3 other");
    expect(html).not.toContain("f_1.png");
  });
  it("shows other servants as clickable 40px horizontal rows only when expanded, without claiming simultaneous rate ups", () => {
    const html = result("artoria", true);
    expect(html).toContain("Gareth");
    expect(html).toContain("Merlin");
    expect(html).toContain('data-other="true"');
    expect(html).toContain('width="40"');
    expect(html).not.toContain("Solo rate-up");
    expect(html).not.toContain("Shared rate-up");
  });
  it("limits a title-only preview and leaves every remaining servant accessible", () => {
    expect(result("anniversary")).toContain("Show 1 other");
    expect(result("anniversary")).not.toContain("Merlin");
    expect(result("anniversary", true)).toContain("Merlin");
  });
  it("keeps event results free of empty servant controls", () => {
    const html = result("anniversary", false, {
      ...banner,
      kind: "EVENT",
      servants: [],
    });
    expect(html).not.toContain("<details");
    expect(html).not.toContain("servant-thumbnail");
    expect(html).toContain("Oct 16, 2026");
    expect(html).toContain("Projected");
  });
  it("renders ServantShareButton in the shared card footer alongside the other-servants toggle without nested interactive controls", () => {
    const html = result("artoria");
    const resultButtonStart = html.indexOf(
      '<button type="button" class="timeline-search-result"',
    );
    const resultButtonEnd = html.indexOf("</button>", resultButtonStart);
    const resultButtonInner = html.slice(
      html.indexOf(">", resultButtonStart) + 1,
      resultButtonEnd,
    );
    expect(resultButtonInner).not.toContain("<button");
    expect(resultButtonInner).not.toContain("<a ");

    const footerStart = html.indexOf('class="timeline-search-card-footer"');
    expect(footerStart).toBeGreaterThan(resultButtonEnd);
    const footerHtml = html.slice(footerStart);
    expect(footerHtml).toContain("timeline-search-other-toggle");
    expect(footerHtml).toContain("servant-share-button");
    expect(footerHtml).toContain(
      'aria-label="Copy link to Altria Pendragon upcoming banners"',
    );

    const titleOnlyHtml = result("anniversary");
    expect(titleOnlyHtml).not.toContain("servant-share-button");
  });

  it("renders one pinned Matched Servant card and omits redundant per-card share buttons", () => {
    const secondBanner: TimelineSearchEntry = {
      ...banner,
      key: "banner:two",
      name: "New Year Pickup",
      startsAt: new Date("2027-01-01T00:00:00Z"),
      servants: [
        {
          id: 2,
          name: "Altria Pendragon",
          className: "saber",
          rarity: 5,
          atlasNaAvailable: true,
          thumbnailUrl: "https://static.atlasacademy.io/JP/Faces/f_2.png",
        },
      ],
    };
    response.data = { results: [banner, secondBanner], hasMore: false };

    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onBack={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain('class="timeline-matched-servants"');
    expect(html).toContain("MATCHED SERVANTS (1)");
    expect(html).toContain('width="78"');
    expect(html).toContain('class="timeline-rarity-tag" data-rarity="5">★5');
    expect(html).toContain("<span>Saber</span>");
    expect(html).toContain("Next pickup:");
    expect(html).toContain(">Profile</a>");
    expect(html).not.toContain("Profile →");
    expect(html).not.toContain('Profile <span aria-hidden="true">↗</span>');
    expect(html).toContain('Atlas <span aria-hidden="true">↗</span>');
    expect(html).toContain("Back");
    expect(html).not.toContain("Free SQ");
    expect(html).toContain('class="timeline-search-rerun-note"');
    expect(html).toContain("Next rerun ~3 mo");
    expect(html).not.toContain("timeline-search-footer-meta");

    const shareButtonMatches = html.match(/servant-share-button/g) ?? [];
    expect(shareButtonMatches).toHaveLength(1);
  });

  it("scopes Lucky Bag other-servants expander to the matched sub-pool rather than the full 122-servant banner", () => {
    const bagServants = Array.from({ length: 122 }, (_, index) => ({
      id: index + 1,
      name:
        index === 0
          ? "Aozaki Aoko"
          : index === 1
            ? "Kukulkan"
            : index === 2
              ? "Archetype: Earth"
              : `Other SSR ${index + 1}`,
      className: "Foreigner",
      rarity: 5,
    }));
    const luckyBag: TimelineSearchEntry = {
      key: "banner:lucky-bag-2027",
      name: "New Year 2027 Lucky Bag Summoning Campaign",
      kind: "BANNER",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      status: "PROJECTED",
      startsAt: new Date("2027-01-01T00:00:00Z"),
      endsAt: new Date("2027-01-10T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: bagServants,
      paidPools: [
        {
          id: "pool-18",
          label: "RED · Arts Damage #18",
          slotIndex: 18,
          servantIds: [1, 2, 3],
        },
        {
          id: "pool-19",
          label: "BLUE · Quick Damage #19",
          slotIndex: 19,
          servantIds: bagServants.slice(3).map((servant) => servant.id),
        },
      ],
    };

    const collapsed = result("aoko", false, luckyBag);
    expect(collapsed).toContain("15 Paid SQ");
    expect(collapsed).toContain("RED · Arts Damage #18 (1 in 3 · 33.3%)");
    expect(collapsed).toContain("Show 2 others in pool");
    expect(collapsed).not.toContain("Show 121 other servants");
    expect(collapsed).toContain(">View pool<");

    const expanded = result("aoko", true, luckyBag);
    expect(expanded).toContain("Kukulkan");
    expect(expanded).toContain("Archetype: Earth");
    expect(expanded).not.toContain("Other SSR 4");
  });

  it("renders per-servant pool labels for multi-servant Lucky Bag matches and hides actions on ended banners", () => {
    const multiBag: TimelineSearchEntry = {
      key: "banner:lucky-bag-skadi",
      name: "New Year 2027 Lucky Bag Summoning Campaign",
      kind: "BANNER",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      status: "PROJECTED",
      startsAt: new Date("2027-01-01T00:00:00Z"),
      endsAt: new Date("2027-01-10T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: [
        { id: 215, name: "Scáthach-Skadi", className: "Caster", rarity: 5 },
        {
          id: 357,
          name: "Scáthach-Skadi (Ruler)",
          className: "Ruler",
          rarity: 5,
        },
        { id: 1, name: "Other A", className: "Caster", rarity: 5 },
        { id: 2, name: "Other B", className: "Ruler", rarity: 5 },
      ],
      paidPools: [
        {
          id: "pool-13",
          label: "RED · Support #13",
          slotIndex: 13,
          servantIds: [215, 1],
        },
        {
          id: "pool-4",
          label: "RED · Extra #4",
          slotIndex: 4,
          servantIds: [357, 2],
        },
      ],
    };

    const html = result("skadi", false, multiBag);
    expect(html).toContain("2 matching pools");
    expect(html).not.toContain("2 pools");
    expect(html).not.toContain("timeline-search-servant-pool");
    expect(html).toContain(">View pools<");
    expect(html).toContain("Show 2 others in pool");
    expect(html).toContain('class="timeline-search-card-footer"');

    const endedHtml = renderToStaticMarkup(
      <TimelineSearchResult
        entry={{
          ...banner,
          startsAt: new Date("2026-09-01T00:00:00Z"),
          endsAt: new Date("2026-09-10T00:00:00Z"),
        }}
        query="artoria"
        now={new Date("2026-10-10T00:00:00Z")}
        timeZone="Pacific/Auckland"
        disabled={false}
        ended
        expanded={false}
        onExpandedChange={vi.fn()}
        onSelect={vi.fn()}
        onPlan={vi.fn()}
        onSetTier={vi.fn()}
      />,
    );
    expect(endedHtml).toContain("Ended");
    expect(endedHtml).not.toContain("☆ Save");
    expect(endedHtml).not.toContain(">Plan<");
  });

  it("renders unified gap wording before Paid SQ banners, pity multiplicity, single Paid SQ pill, and no Hide ended chip", () => {
    const standardBanner: TimelineSearchEntry = {
      ...banner,
      key: "banner:std-june",
      name: "June Pickup",
      startsAt: new Date("2027-06-15T00:00:00Z"),
      endsAt: new Date("2027-06-27T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    };
    const paidBanner: TimelineSearchEntry = {
      ...banner,
      key: "banner:paid-july",
      name: "10th Anniversary Lucky Bag",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      startsAt: new Date("2027-07-04T00:00:00Z"),
      endsAt: new Date("2027-07-14T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    };
    response.data = { results: [standardBanner, paidBanner], hasMore: false };

    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        pullSnapshotForEntry={(entry) =>
          entry.startsAt.getTime() < new Date("2027-07-01T00:00:00Z").getTime()
            ? {
                total: 700,
                multis: 57,
                singles: 3,
                sq: 1800,
                tickets: 30,
                fragments: 0,
                fragmentsCounted: true,
                activeNow: false,
              }
            : {
                total: 713,
                multis: 58,
                singles: 5,
                sq: 1839,
                tickets: 30,
                fragments: 0,
                fragmentsCounted: true,
                activeNow: false,
              }
        }
      />,
    );

    expect(html).not.toContain("Hide ended");
    expect(html).not.toContain("CHRONOLOGICAL");
    expect(html).toContain('data-spine="standard"');
    expect(html).toContain('data-pity-tier="2"');
    expect(html).toContain('data-spine="paid"');
    expect(html).toContain("Pity ×2");
    expect(html).toContain("+7 days between banners · +13 pulls earned");
    expect(html).not.toContain("1 roll per group");
    expect(html).toContain(
      '<span class="timeline-search-gold-pill">15 Paid SQ</span>',
    );
  });

  it("maps pity tiers 1-5+ with Details-consistent phrasing while keeping Standard spine navy/blue", () => {
    const cases = [
      { pulls: 120, expectedText: "~61.9% NP1", expectedTier: null },
      { pulls: 330, expectedText: "100% NP1 (Pity)", expectedTier: 1 },
      { pulls: 660, expectedText: "Pity ×2", expectedTier: 2 },
      { pulls: 990, expectedText: "Pity ×3", expectedTier: 3 },
      { pulls: 1320, expectedText: "Pity ×4", expectedTier: 4 },
      { pulls: 1650, expectedText: "Pity ×5", expectedTier: 5 },
      { pulls: 1980, expectedText: "Pity ×6", expectedTier: 5 },
    ] as const;

    for (const { pulls, expectedText, expectedTier } of cases) {
      const html = renderToStaticMarkup(
        <TimelineSearchResult
          entry={banner}
          query="artoria"
          now={new Date("2026-10-10T00:00:00Z")}
          timeZone="Pacific/Auckland"
          disabled={false}
          expanded={false}
          onExpandedChange={vi.fn()}
          onSelect={vi.fn()}
          pullSnapshot={{
            total: pulls,
            multis: Math.floor(pulls / 11),
            singles: pulls % 11,
            sq: pulls * 3,
            tickets: 0,
            fragments: 0,
            fragmentsCounted: true,
            activeNow: false,
          }}
        />,
      );
      expect(html).toContain('data-spine="standard"');
      expect(html).toContain(expectedText);
      expect(html).not.toContain("timeline-search-pity-tag");
      expect(html).not.toContain("timeline-search-pity-dot");
      if (expectedTier !== null) {
        expect(html).toContain(`data-pity-tier="${expectedTier}"`);
      } else {
        expect(html).not.toContain("data-pity-tier=");
      }
    }
  });

  it("renders 1-day singular, 3-day plural, overlapping, and omits 0-day gaps", () => {
    const makeBanner = (
      key: string,
      name: string,
      start: string,
      end: string,
      format?: "DESTINY_ORDER",
    ): TimelineSearchEntry => ({
      ...banner,
      key,
      name,
      ...(format ? { format, paidSqCost: 30 } : {}),
      startsAt: new Date(start),
      endsAt: new Date(end),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    });

    const b1 = makeBanner(
      "banner:b1",
      "Banner 1",
      "2028-07-04T00:00:00Z",
      "2028-07-14T00:00:00Z",
      "DESTINY_ORDER",
    );
    const b2 = makeBanner(
      "banner:b2",
      "Banner 2",
      "2028-07-17T00:00:00Z",
      "2028-07-24T00:00:00Z",
    );
    const b3 = makeBanner(
      "banner:b3",
      "Banner 3",
      "2028-07-25T00:00:00Z",
      "2028-07-30T00:00:00Z",
    );
    const b4 = makeBanner(
      "banner:b4",
      "Banner 4",
      "2028-07-30T00:00:00Z",
      "2028-08-05T00:00:00Z",
    );
    const b5 = makeBanner(
      "banner:b5",
      "Banner 5",
      "2028-08-03T00:00:00Z",
      "2028-08-10T00:00:00Z",
    );
    response.data = { results: [b1, b2, b3, b4, b5], hasMore: false };
    const totals: Record<string, number> = {
      "banner:b1": 200,
      "banner:b2": 301,
      "banner:b3": 305,
      "banner:b4": 310,
      "banner:b5": 312,
    };
    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        pullSnapshotForEntry={(entry) => {
          const total = totals[entry.key] ?? 200;
          return {
            total,
            multis: Math.floor(total / 11),
            singles: total % 11,
            sq: total * 3,
            tickets: 0,
            fragments: 0,
            fragmentsCounted: true,
            activeNow: false,
          };
        }}
      />,
    );
    expect(html).toContain("+3 days between banners · +101 pulls earned");
    expect(html).toContain("+1 day between banners · +4 pulls earned");
    expect(html).toContain("Overlaps 2d");
    expect(html).not.toContain("+0 days");
  });

  it("excludes Paid SQ banners from rerun counts and omits 'No known rerun in 2y' when results are truncated", () => {
    const standardBanner: TimelineSearchEntry = {
      ...banner,
      key: "banner:std-1",
      name: "Standard Pickup",
      startsAt: new Date("2026-10-16T00:00:00Z"),
      servants: [
        {
          id: 2,
          name: "Altria Pendragon",
          className: "saber",
          rarity: 5,
          atlasNaAvailable: true,
        },
      ],
    };
    const paidBanner: TimelineSearchEntry = {
      ...standardBanner,
      key: "banner:paid-1",
      name: "New Year Lucky Bag",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      startsAt: new Date("2027-01-01T00:00:00Z"),
    };

    response.data = { results: [standardBanner, paidBanner], hasMore: false };
    const fullHtml = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(fullHtml).toContain("No known rerun in 2y");
    expect(fullHtml).not.toContain("Rerun:");

    response.data = { results: [standardBanner], hasMore: true };
    const truncatedHtml = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(truncatedHtml).not.toContain("No known rerun in 2y");
  });

  it("shows 4★ rarity badges and SR-accurate odds without false pity, exact sub-month reruns, sorted matched servants with Filter, and progressive rendering", () => {
    const fourStarBanner: TimelineSearchEntry = {
      key: "banner:sr-lancer",
      name: "Lancer Weekly 1: Karna / Altria Pendragon (Alter)",
      kind: "BANNER",
      status: "PROJECTED",
      startsAt: new Date("2027-02-15T00:00:00Z"),
      endsAt: new Date("2027-02-17T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: [
        { id: 85, name: "Karna", className: "Lancer", rarity: 5 },
        {
          id: 78,
          name: "Altria Pendragon (Alter)",
          className: "Lancer",
          rarity: 4,
        },
      ],
    };
    const twoDaysLater: TimelineSearchEntry = {
      ...fourStarBanner,
      key: "banner:sr-lancer-2",
      name: "Valentine Pickup",
      startsAt: new Date("2027-02-17T00:00:00Z"),
      endsAt: new Date("2027-02-24T00:00:00Z"),
    };
    const laterFiveStar: TimelineSearchEntry = {
      ...banner,
      key: "banner:later-saber",
      name: "Summer Pickup",
      startsAt: new Date("2027-06-01T00:00:00Z"),
      endsAt: new Date("2027-06-14T00:00:00Z"),
      servants: [
        { id: 2, name: "Altria Pendragon", className: "Saber", rarity: 5 },
        {
          id: 129,
          name: "Altria Pendragon (Archer)",
          className: "Archer",
          rarity: 5,
        },
      ],
    };

    const manyBanners: TimelineSearchEntry[] = [
      laterFiveStar,
      fourStarBanner,
      twoDaysLater,
      ...Array.from({ length: 42 }, (_, index) => ({
        ...laterFiveStar,
        key: `banner:extra:${index}`,
        name: `Extra Pickup ${index}`,
        startsAt: new Date(Date.UTC(2027, 7, 1 + index)),
        endsAt: new Date(Date.UTC(2027, 7, 5 + index)),
      })),
    ];
    response.data = { results: manyBanners, hasMore: false };

    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "artoria", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-10-11"
        timeZone="Pacific/Auckland"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        pullSnapshotForEntry={() => ({
          total: 350,
          multis: 31,
          singles: 9,
          sq: 960,
          tickets: 0,
          fragments: 0,
          fragmentsCounted: true,
          activeNow: false,
        })}
      />,
    );

    // ★4 SR match uses SR odds (no false 330-pull pity) and renders ★4 Lancer badge
    expect(html).toContain('class="timeline-rarity-tag" data-rarity="4">★4');
    expect(html).toContain("<span>Lancer</span>");
    expect(html).toContain("% NP1 SR");
    // Exact sub-month rerun (2 days) instead of ~1 mo
    expect(html).toContain("Next rerun in 2d");
    // Matched Servants sorted by soonest pickup (Altria Alter Feb 15 before Altria Saber Jun 1)
    expect(html.indexOf("Altria Pendragon (Alter)")).toBeLessThan(
      html.indexOf("Altria Pendragon<"),
    );
    // Multi-servant matches expose in-pane Filter button with class-disambiguated aria-label and distinct Clear button
    expect(html).toContain(">Filter<");
    expect(html).toContain(
      'aria-label="Filter banners to Altria Pendragon (Alter) (Lancer)"',
    );
    expect(html).toContain(
      'aria-label="Filter banners to Altria Pendragon (Saber)"',
    );
    expect(html).toContain(
      'aria-label="Filter banners to Altria Pendragon (Archer)"',
    );
    expect(html).toContain(
      'aria-label="Altria Pendragon (Saber) profile (opens in a new tab)"',
    );
    expect(html).toContain(
      'aria-label="Copy link to Altria Pendragon (Saber) upcoming banners"',
    );
    expect(html).toContain(
      'aria-label="Altria Pendragon (Saber) - Atlas Academy (opens in a new tab)"',
    );
    expect(html).not.toContain("(Archer) (Archer)");
    expect(html).toContain(">Clear<");
    // Exact count (45 results) with progressive Show N more banners button
    expect(html).toContain("45 results");
    expect(html).toContain("BANNERS (45)");
    expect(html).toContain("Show 5 more banners");
  });

  it("matches Edit plan strictly by pickup key and renders title-matched preview servants at primary scale", () => {
    const voyagerEntry: TimelineSearchEntry = {
      key: "banner:evoc-voyager",
      wishlistKey: "campaign:evocation-9",
      kind: "BANNER",
      name: "Evocation Festival Part 9: Voyager",
      startsAt: new Date("2027-01-28T04:00:00.000Z"),
      endsAt: new Date("2027-02-04T03:59:59.000Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      status: "PROJECTED",
      servants: [
        {
          id: 281,
          name: "Voyager",
          className: "Foreigner",
          rarity: 5,
          thumbnailUrl: "https://example.test/voyager.png",
        },
      ],
    };
    const tairaEntry: TimelineSearchEntry = {
      key: "banner:evoc-taira",
      wishlistKey: "campaign:evocation-9",
      kind: "BANNER",
      name: "Evocation Festival Part 9: Taira no Kagekiyo",
      startsAt: new Date("2027-01-29T04:00:00.000Z"),
      endsAt: new Date("2027-02-05T03:59:59.000Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      status: "PROJECTED",
      servants: [
        {
          id: 303,
          name: "Taira-no-Kagekiyo",
          className: "Avenger",
          rarity: 5,
          thumbnailUrl: "https://example.test/taira.png",
        },
        {
          id: 304,
          name: "Kiichi Hogen",
          className: "Assassin",
          rarity: 4,
          thumbnailUrl: "https://example.test/kiichi.png",
        },
      ],
    };
    response.data = { results: [voyagerEntry, tairaEntry], hasMore: false };

    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "Evocation Festival Part 9", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-12-21"
        timeZone="Pacific/Auckland"
        plannedBannerKeys={new Set(["banner:evoc-voyager"])}
        onSelect={vi.fn()}
        onPlan={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain(
      'aria-label="Edit summon plan on Evocation Festival Part 9: Voyager"',
    );
    expect(html).toContain(
      'aria-label="Plan summons on Evocation Festival Part 9: Taira no Kagekiyo"',
    );
    // Title-matched lead preview servants render at primary scale (no data-other="true")
    expect(html).not.toContain('data-other="true"');
    // Banner result row servant tiles are in-app jump buttons, not target="_blank" links
    expect(html).toContain(
      'aria-label="Jump to Evocation Festival Part 9: Voyager (Voyager)"',
    );
    expect(html).not.toContain('href="/servants/301-voyager" target="_blank"');
  });

  it("sorts search result matching and other servants by match tier then rarity descending", () => {
    const multiRarityBanner: TimelineSearchEntry = {
      key: "banner:saber-weekly",
      name: "Saber Weekly Summoning Campaign 1",
      kind: "BANNER",
      status: "PROJECTED",
      startsAt: new Date("2027-01-06T00:00:00Z"),
      endsAt: new Date("2027-01-13T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: [
        { id: 126, name: "Bedivere", className: "Saber", rarity: 3 },
        { id: 215, name: "Sigurd", className: "Saber", rarity: 5 },
        { id: 219, name: "Medb (Saber)", className: "Saber", rarity: 4 },
      ],
    };

    const titleHtml = renderToStaticMarkup(
      <TimelineSearchResult
        entry={multiRarityBanner}
        query="saber weekly"
        now={new Date("2026-12-20T00:00:00Z")}
        timeZone="UTC"
        disabled={false}
        expanded={true}
        onExpandedChange={vi.fn()}
        onSelect={vi.fn()}
        onPlan={vi.fn()}
      />,
    );

    // Title-only match orders others by rarity descending: ★5 Sigurd -> ★4 Medb -> ★3 Bedivere
    expect(titleHtml.indexOf("Sigurd")).toBeLessThan(
      titleHtml.indexOf("Medb (Saber)"),
    );
    expect(titleHtml.indexOf("Medb (Saber)")).toBeLessThan(
      titleHtml.indexOf("Bedivere"),
    );

    // Same-tier servant match orders ★5 ahead of lower-ID ★4
    const sameTierHtml = renderToStaticMarkup(
      <TimelineSearchResult
        entry={{
          ...multiRarityBanner,
          servants: [
            {
              id: 4,
              name: "Altria Pendragon (Lily)",
              className: "Saber",
              rarity: 4,
            },
            {
              id: 200,
              name: "Altria Pendragon (Lancer)",
              className: "Lancer",
              rarity: 5,
            },
          ],
        }}
        query="artoria"
        now={new Date("2026-12-20T00:00:00Z")}
        timeZone="UTC"
        disabled={false}
        expanded={true}
        onExpandedChange={vi.fn()}
        onSelect={vi.fn()}
        onPlan={vi.fn()}
      />,
    );
    expect(sameTierHtml.indexOf("Altria Pendragon (Lancer)")).toBeLessThan(
      sameTierHtml.indexOf("Altria Pendragon (Lily)"),
    );
  });

  it("shows live counts on format filter chips and sorts matched servants with nextPaidBanner tie-break", () => {
    const paidEarly: TimelineSearchEntry = {
      key: "banner:paid-jan",
      name: "New Year Lucky Bag",
      kind: "BANNER",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      status: "PROJECTED",
      startsAt: new Date("2027-01-01T00:00:00Z"),
      endsAt: new Date("2027-01-10T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: [
        { id: 100, name: "Arthur EarlyPaid", className: "Saber", rarity: 5 },
      ],
    };
    const paidLate: TimelineSearchEntry = {
      key: "banner:paid-jul",
      name: "Anniversary Lucky Bag",
      kind: "BANNER",
      format: "LUCKY_BAG",
      paidSqCost: 15,
      status: "PROJECTED",
      startsAt: new Date("2027-07-04T00:00:00Z"),
      endsAt: new Date("2027-07-14T00:00:00Z"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      servants: [
        { id: 99, name: "Arthur LatePaid", className: "Saber", rarity: 5 },
      ],
    };
    response.data = { results: [paidLate, paidEarly], hasMore: false };

    const html = renderToStaticMarkup(
      <TimelineSearchDetails
        state={{ query: "arthur", expanded: [] }}
        onStateChange={vi.fn()}
        scrollPosition={{ current: 0 }}
        scheduleStartDay="2026-12-21"
        timeZone="UTC"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain("All (2)");
    expect(html).toContain("Standard (0)");
    expect(html).toContain("Paid SQ (2)");
    expect(html.indexOf("Arthur EarlyPaid")).toBeLessThan(
      html.indexOf("Arthur LatePaid"),
    );
  });
});
