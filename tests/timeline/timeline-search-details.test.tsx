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
      if (failed) expect(html).toContain("Retry search");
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
  it("shows alias matches with thumbnails and keeps other servants outside the campaign button", () => {
    const html = result("artoria");
    const button = html.slice(
      html.indexOf("<button"),
      html.indexOf("</button>"),
    );
    expect(button).toContain("<strong>Altria Pendragon</strong>");
    expect(button).toContain('width="36"');
    expect(button).toContain('loading="lazy"');
    expect(button).not.toContain("Gareth");
    expect(button).not.toContain("<summary");
    expect(html).toContain("Show 3 other");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("f_1.png");
  });
  it("shows other servants only when expanded, without claiming simultaneous rate ups", () => {
    const html = result("artoria", true);
    expect(html).toContain("Gareth");
    expect(html).toContain("Merlin");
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
  it("renders ServantShareButton in the card footer for matched servants without nested interactive controls", () => {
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
    expect(html).toContain("5★ Saber");
    expect(html).toContain("Next banner:");
    expect(html).toContain("Open banners ↗");
    expect(html).toContain("Atlas ↗");
    expect(html).toContain("Back");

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
    expect(collapsed).toContain(
      "Paid SQ (15) · RED · Arts Damage #18 (1 in 3 · 33.3%)",
    );
    expect(collapsed).toContain("Show 2 other servants");
    expect(collapsed).not.toContain("Show 121 other servants");

    const expanded = result("aoko", true, luckyBag);
    expect(expanded).toContain("Kukulkan");
    expect(expanded).toContain("Archetype: Earth");
    expect(expanded).not.toContain("Other SSR 4");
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
});
