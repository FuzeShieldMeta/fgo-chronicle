import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  TimelineEntryDetails,
  TimelineDetailsPlaceholder,
  TimelineIncomeDetails,
} from "~/app/timeline/_components/timeline-entry-details";
import {
  buildIncomeLedger,
  type IncomeContribution,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  createRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import {
  createDefaultPlayerForecastProfile,
  forecastResourceTypes,
} from "~/app/timeline/_lib/player-forecast";

const query = vi.hoisted(
  (): {
    data: Record<string, unknown> | undefined;
    isLoading: boolean;
    isFetching: boolean;
    isError: boolean;
    refetch: ReturnType<typeof vi.fn>;
  } => ({
    data: {},
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
);
vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: (input: { id: string }) => ({
          ...query,
          data: query.data ? { id: input.id, ...query.data } : undefined,
        }),
      },
    },
  },
}));
beforeEach(() => {
  query.data = undefined;
  query.isLoading = false;
  query.isFetching = false;
  query.isError = false;
  query.refetch.mockReset();
});
const reward: IncomeContribution = {
  id: "optional",
  amount: 2,
  itemType: "HOLY_GRAIL",
  expectedAt: new Date("2026-09-10T12:00:00Z"),
  nature: "CONDITIONAL",
  defaultIncluded: false,
  eligibility: "Complete the optional challenge.",
  reviewedAt: null,
  rewardSource: {
    id: "source",
    name: "Challenge",
    type: "QUEST_CLEAR",
    status: "PROJECTED",
    evidenceUrl: "https://example.com",
    event: null,
  },
};
const entry = {
  id: "event",
  campaignKey: null,
  campaignName: null,
  key: "event:event",
  name: "Campaign",
  kind: "EVENT",
  category: "EVENT",
  type: "CAMPAIGN",
  status: "PROJECTED",
  startsAt: new Date("2026-09-10T12:00:00Z"),
  endsAt: null,
  startsAtPrecision: "DATE_ONLY",
  endsAtPrecision: null,
  sourceRegion: "JP",
  sourceUrl: null,
  sourceStartsAt: null,
  sourceEndsAt: null,
  projectionMethod: null,
  lastSyncedAt: null,
  updatedAt: new Date(),
  family: null,
  confidence: null,
  sourceLastCheckedAt: null,
  dateConfirmation: {
    status: "PROJECTED",
    startsAt: "PROJECTED",
    endsAt: "PROJECTED",
  },
  globalSourceUrl: null,
  globalRetrievedAt: null,
  hasLottery: false,
  hasRaid: false,
} as const;
function renderViews(included?: boolean, defaultIncluded = false) {
  const preferences =
    included === undefined
      ? createRewardPreferences()
      : setRewardInclusion(createRewardPreferences(), reward.id, included);
  const sourceReward = { ...reward, defaultIncluded };
  const cell = buildIncomeLedger(
    ["2026-09-10"],
    [sourceReward],
    null,
    "UTC",
    preferences,
  ).get("2026-09-10:HOLY_GRAIL")!;
  query.data = {
    kind: "EVENT",
    family: null,
    relatedEntries: [],
    rewardSources: [{ ...reward.rewardSource, rewards: [sourceReward] }],
  };
  return [
    renderToStaticMarkup(
      <TimelineIncomeDetails
        cell={cell}
        rewardPreferences={preferences}
        profile={null}
        onSetRewardInclusion={vi.fn()}
        onOpenProfile={vi.fn()}
        onClose={vi.fn()}
      />,
    ),
    renderToStaticMarkup(
      <TimelineEntryDetails
        entry={entry}
        timeZone="UTC"
        rewardPreferences={preferences}
        onSetRewardInclusion={vi.fn()}
        onClose={vi.fn()}
      />,
    ),
  ];
}
describe("reward decision sidebars", () => {
  function detailsView() {
    return renderToStaticMarkup(
      <TimelineEntryDetails
        entry={entry}
        timeZone="UTC"
        rewardPreferences={createRewardPreferences()}
        onSetRewardInclusion={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  }
  it("shows initial loading without claiming that rewards are absent", () => {
    query.isLoading = true;
    query.isFetching = true;
    const html = detailsView();
    expect(html).toContain('data-state="loading" role="status"');
    expect(html).toContain("Loading details…");
    expect(html).not.toContain("Reward amounts are not available");
  });
  it("keeps current data visible during a refresh and a refresh failure", () => {
    query.data = {
      kind: "EVENT",
      family: null,
      rewardSources: [
        {
          id: "source",
          name: "Still visible",
          type: "QUEST_CLEAR",
          rewards: [],
        },
      ],
      relatedEntries: [],
    };
    query.isFetching = true;
    expect(detailsView()).toContain("Updating details…");
    expect(detailsView()).toContain("Still visible");
    query.isFetching = false;
    query.isError = true;
    expect(detailsView()).toContain("Showing the last loaded details");
    expect(detailsView()).toContain("Still visible");
    expect(detailsView()).toContain("Retry details");
  });
  it("rejects another entry's cached rewards, sources and artwork", () => {
    query.data = {
      id: "other-event",
      kind: "EVENT",
      family: { name: "Wrong artwork" },
      rewardSources: [{ name: "Wrong reward" }],
      relatedEntries: [],
      sourceUrl: "https://example.com/wrong",
    };
    const html = detailsView();
    expect(html).toContain("Loading details…");
    expect(html).not.toContain("Wrong reward");
    expect(html).not.toContain("Wrong artwork");
    expect(html).not.toContain("example.com/wrong");
  });
  it("separates fetch failure from loaded empty rewards", () => {
    query.isError = true;
    expect(detailsView()).toContain("Retry details");
    expect(detailsView()).not.toContain("Reward amounts are not available");
    query.isError = false;
    query.data = {
      kind: "EVENT",
      family: null,
      rewardSources: [],
      relatedEntries: [],
    };
    expect(detailsView()).toContain(
      "Reward data is not available for this event",
    );
    expect(detailsView()).not.toContain("Retry details");
  });
  it.each(forecastResourceTypes)(
    "formats large %s amounts without changing ledger values",
    (itemType) => {
      const preferences = createRewardPreferences();
      const profile = createDefaultPlayerForecastProfile("2026-09-09");
      const cell = buildIncomeLedger(
        ["2026-09-10"],
        [{ ...reward, itemType, amount: 12345, defaultIncluded: true }],
        profile,
        "UTC",
        preferences,
      ).get(`2026-09-10:${itemType}`)!;
      const before = JSON.stringify(cell);
      const html = renderToStaticMarkup(
        <TimelineIncomeDetails
          cell={cell}
          profile={profile}
          rewardPreferences={preferences}
          onSetRewardInclusion={vi.fn()}
          onOpenProfile={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(html).toContain(
        'class="timeline-detail-facts timeline-resource-facts"',
      );
      expect(html).toContain("Income</dt><dd>+12,345</dd>");
      expect(html).toContain("Forecast closing balance</dt><dd>12,345</dd>");
      expect(JSON.stringify(cell)).toBe(before);
    },
  );
  it("labels an unresolved choice separately from a deliberate exclusion", () => {
    const [pending, pendingEvent] = renderViews();
    expect(pending).toContain("1 reward needs your choice and is not counted");
    expect(pending).not.toContain("1 excluded reward is not counted");
    expect(pendingEvent).toContain("Needs choice");
    const [excluded] = renderViews(false);
    expect(excluded).toContain("1 excluded reward is not counted");
    expect(excluded).not.toContain("1 reward needs your choice");
  });
  it("offers a return action only when opened from search", () => {
    query.data = {
      kind: "EVENT",
      family: null,
      relatedEntries: [],
      rewardSources: [],
    };
    const props = {
      entry,
      timeZone: "UTC",
      rewardPreferences: createRewardPreferences(),
      onSetRewardInclusion: vi.fn(),
      onClose: vi.fn(),
    };
    const fromSearch = renderToStaticMarkup(
      <TimelineEntryDetails {...props} onBackToSearch={vi.fn()} />,
    );
    const actions = /<div class="timeline-entry-actions">(.*?)<\/div>/.exec(
      fromSearch,
    )?.[1];
    expect(actions).toContain('class="timeline-search-back"');
    expect(actions).toContain('class="timeline-close-button"');
    expect(fromSearch.match(/class="timeline-close-button"/g)).toHaveLength(1);
    const direct = renderToStaticMarkup(<TimelineEntryDetails {...props} />);
    expect(direct).not.toContain("Back to results");
    expect(direct).toContain("timeline-panel-header");
    expect(direct).toContain('class="timeline-close-button"');
  });
  it.each(["EVENT"] as const)(
    "keeps the %s title, status and dates ahead of artwork",
    (kind) => {
      const name =
        "A long campaign title with a very long unbroken identifier ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      query.data = {
        kind,
        family: {
          name: "Campaign artwork",
          artworkUrl: `https://exampleproject.supabase.co/storage/v1/object/public/servant-thumbnails/banners/${"a".repeat(64)}.webp`,
          artworkReviewedAt: new Date("2026-10-16T00:00:00Z"),
          artworkAlt: "Campaign banner",
        },
        rewardSources: [],
        featured: [],
        relatedEntries: [],
      };
      const html = renderToStaticMarkup(
        <TimelineEntryDetails
          entry={{ ...entry, name }}
          timeZone="UTC"
          rewardPreferences={createRewardPreferences()}
          onSetRewardInclusion={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(html).toContain(
        'class="timeline-panel-header timeline-entry-header"',
      );
      expect(html).toContain(
        `<h2 id="timeline-details-heading" tabindex="-1">${name}</h2>`,
      );
      expect(html).toContain('aria-label="Close schedule details"');
      expect(html).toContain(
        'class="timeline-detail-facts timeline-entry-facts"',
      );
      expect(html).toContain('data-status="PROJECTED"');
      expect(html.indexOf("<dt>Status</dt>")).toBeLessThan(
        html.indexOf("<dt>Starts</dt>"),
      );
      expect(html.indexOf("<dt>Ends</dt>")).toBeLessThan(
        html.indexOf('<figure class="timeline-artwork-card">'),
      );
      expect(html).toContain('alt="Campaign banner"');
      if (kind === "EVENT") expect(html).toContain(" · Projected");
    },
  );

  it("renders related events and banners as native buttons and marks the current entry", () => {
    query.data = {
      kind: "EVENT",
      family: null,
      rewardSources: [],
      relatedEntries: [
        entry,
        {
          ...entry,
          key: "banner:related",
          name: "Related banner",
          category: "SUMMONING_CAMPAIGN",
        },
      ],
    };
    const html = renderToStaticMarkup(
      <TimelineEntryDetails
        entry={entry}
        timeZone="UTC"
        rewardPreferences={createRewardPreferences()}
        onSetRewardInclusion={vi.fn()}
        onSelectRelated={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain(
      'class="timeline-related-entry-button" disabled="" aria-current="true"',
    );
    expect(html).toContain(
      'class="timeline-related-entry-button"><span>Related banner</span>',
    );
    expect(html).toContain("Summoning Campaign");
    expect(html).toContain('id="timeline-details-heading" tabindex="-1"');
  });

  it("does not expose an active related-entry control without a navigation handler", () => {
    query.data = {
      kind: "EVENT",
      family: null,
      rewardSources: [],
      relatedEntries: [{ ...entry, key: "event:other", name: "Other event" }],
    };
    const html = renderToStaticMarkup(
      <TimelineEntryDetails
        entry={entry}
        timeZone="UTC"
        rewardPreferences={createRewardPreferences()}
        onSetRewardInclusion={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain('class="timeline-related-entry-button" disabled=""');
  });

  it("groups provenance in a closed native disclosure while keeping dates and status outside", () => {
    query.data = {
      kind: "EVENT",
      family: null,
      rewardSources: [],
      relatedEntries: [],
      sourceUrl: "https://example.com/wiki",
      globalSourceUrl: "https://example.com/global",
    };
    const html = renderToStaticMarkup(
      <TimelineEntryDetails
        entry={entry}
        timeZone="UTC"
        rewardPreferences={createRewardPreferences()}
        onSetRewardInclusion={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const [visible, sources] = html.split('<details class="timeline-sources">');
    expect(sources).toContain("<summary>Sources</summary>");
    expect(sources).toContain("<dt>Region</dt><dd>Japan</dd>");
    expect(sources).toContain('href="https://example.com/wiki"');
    expect(sources).toContain('href="https://example.com/global"');
    expect(sources).toContain('rel="noopener noreferrer"');
    expect(visible).not.toContain("<dt>Region</dt>");
    expect(visible).toContain("<dt>Status</dt>");
    expect(visible).toContain("<dt>Starts</dt>");
    expect(visible).toContain("<dt>Ends</dt>");
    expect(html).not.toContain('<details class="timeline-sources" open');
  });

  it("retains the region when no source links are available", () => {
    const html = renderViews()[1]!;
    expect(html).toContain(
      '<details class="timeline-sources"><summary>Sources</summary>',
    );
    expect(html).toContain("<dt>Region</dt><dd>Japan</dd>");
    expect(html).not.toContain("View source</a>");
  });

  it("marks unresolved optional rewards and keeps evidence review separate", () => {
    for (const html of renderViews()) {
      expect(html).toContain('data-needs-decision="true"');
      expect(html).toContain("Unreviewed");
      expect(html).toContain("Complete the optional challenge.");
      expect(html).toContain('aria-pressed="false"');
    }
    expect(renderViews()[1]).toContain("<caption>Event totals</caption>");
    expect(
      renderViews()[1]!.replace(/<span[^>]*>|<\/span>|<img[^>]*>/gu, ""),
    ).toContain('<th scope="row">Holy Grails</th><td>0</td><td>2</td>');
    expect(
      renderViews(true)[1]!.replace(/<span[^>]*>|<\/span>|<img[^>]*>/gu, ""),
    ).toContain('<th scope="row">Holy Grails</th><td>2</td><td>0</td>');
  });
  it.each([true, false])(
    "resolves a %s choice consistently in both sidebars",
    (choice) => {
      for (const html of renderViews(choice)) {
        expect(html).not.toContain('data-needs-decision="true"');
        expect(html).toContain(choice ? "Included" : "Excluded");
        expect(html).toContain('aria-pressed="true"');
        expect(html).toContain("Unreviewed");
      }
    },
  );
  it("does not highlight rewards included by default", () => {
    for (const html of renderViews(undefined, true)) {
      expect(html).not.toContain('data-needs-decision="true"');
      expect(html).toContain("Included");
    }
  });
});

it("shows automatic mode separately from manual choices in both views", () => {
  for (const html of renderViews()) {
    expect(html).toMatch(/aria-pressed="true"[^>]*>Use automatic<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Include<\/button>/);
  }
  for (const html of renderViews(false)) {
    expect(html).toMatch(/aria-pressed="true"[^>]*>Exclude<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Use automatic<\/button>/);
  }
});

it("shows income, summon spending, and net change in resource details", () => {
  const cell: IncomeLedgerCell = {
    key: "2026-09-10:SAINT_QUARTZ",
    day: "2026-09-10",
    itemType: "SAINT_QUARTZ",
    delta: -27,
    closingBalance: 73,
    incomeDelta: 3,
    sessionDelta: -30,
    hasUnresolvedConditional: false,
    contributions: [
      {
        ...reward,
        itemType: "SAINT_QUARTZ",
        amount: 3,
        included: true,
        inclusionResolved: true,
      },
    ],
    sessionChanges: [
      {
        id: "session:summon-spend:quartz",
        sessionId: "session",
        day: "2026-09-10",
        itemType: "SAINT_QUARTZ",
        amount: -30,
        kind: "SUMMON_SPEND",
        status: "PLANNED",
        bannerName: "Pickup summon",
        targetName: "Target Servant",
        createdAt: "2026-09-01T00:00:00.000Z",
      },
    ],
  };
  const html = renderToStaticMarkup(
    <TimelineIncomeDetails
      cell={cell}
      rewardPreferences={createRewardPreferences()}
      profile={null}
      onSetRewardInclusion={vi.fn()}
      onOpenProfile={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  expect(html).toContain("Income</dt><dd>+3");
  expect(html).toContain("Summon spending</dt><dd>−30");
  expect(html).toContain("Net change</dt><dd>−27");
  expect(html).toContain("Target Servant");
});

it("introduces the planner and offers to add balances when none are saved", () => {
  const html = renderToStaticMarkup(
    <TimelineDetailsPlaceholder profile={null} onOpenProfile={vi.fn()} />,
  );

  expect(html).toContain("Global schedule planner");
  expect(html).toContain("Starting balances");
  expect(html).toContain(">Add balances</button>");
  expect(html).not.toContain(">View balances</button>");
});
