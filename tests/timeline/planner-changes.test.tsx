import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { buildPlannerChangeMarkers } from "~/app/timeline/_lib/planner-change-markers";
import {
  createRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";
import type { IncomeContribution } from "~/app/timeline/_lib/income-ledger";
import { PlannerChangesDetails } from "~/app/timeline/_components/planner-changes-details";
import { PersonalChangeMarkers } from "~/app/timeline/_components/personal-change-markers";
import { TimelineIncomeLedger } from "~/app/timeline/_components/timeline-income-ledger";
import { buildIncomeLedger } from "~/app/timeline/_lib/income-ledger";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import {
  createDefaultPlayerForecastProfile,
  forecastResourceTypes,
} from "~/app/timeline/_lib/player-forecast";

const contribution: IncomeContribution = {
  id: "reward",
  amount: 3,
  itemType: "SAINT_QUARTZ",
  expectedAt: new Date("2026-10-16T23:00:00Z"),
  expectedAtPrecision: "EXACT",
  nature: "CONDITIONAL",
  eligibility: null,
  defaultIncluded: false,
  reviewedAt: null,
  rewardSource: {
    id: "source",
    name: "Quest",
    type: "QUEST_CLEAR",
    status: "PROJECTED",
    evidenceUrl: "https://example.com",
    event: { id: "event", name: "Event" },
  },
};
const session = createSummonSession(
  {
    day: "2026-10-17",
    status: "PLANNED",
    banner: { id: "banner", name: "Pickup", lineupKey: "one" },
    target: {
      servantId: 1,
      name: "Target",
      startingNp: 0,
      rate: 0.008,
      rateKind: "STANDARD_PRESET",
      rateEvidenceUrl: null,
      guaranteedEligible: true,
    },
    startingGuaranteedCount: 0,
    startingBonusCount: 0,
    spending: {
      multis: 1,
      quartzSingles: 0,
      tickets: 1,
      fragmentsConverted: 7,
    },
    result: null,
  },
  { id: "session", now: "2026-10-16T00:00:00Z" },
);
const rewardDetails = {
  id: "reward",
  name: "Quest",
  amount: 3,
  itemType: "SAINT_QUARTZ" as const,
  expectedAt: contribution.expectedAt,
  expectedAtPrecision: "EXACT" as const,
  event: {
    key: "event:event",
    name: "Event",
    startsAt: new Date("2026-10-16T00:00:00Z"),
    startsAtPrecision: "EXACT" as const,
  },
};
function markers(
  preferences = createRewardPreferences(),
  sessions = [session],
) {
  const ledgerCells = buildIncomeLedger(
    calendarDays("2026-10-16", "2026-10-20"),
    [contribution],
    null,
    "Pacific/Auckland",
    preferences,
  );
  return buildPlannerChangeMarkers({
    ledgerCells,
    preferences,
    sessions,
    timeZone: "Pacific/Auckland",
  });
}
describe("personal change markers", () => {
  it.each([true, false])(
    "marks an explicit %s choice, not later balance days",
    (included) => {
      const result = markers(
        setRewardInclusion(createRewardPreferences(), "reward", included),
      );
      expect(result.days.get("2026-10-17")).toEqual({
        reward: true,
        summon: true,
      });
      expect(result.days.has("2026-10-18")).toBe(false);
      expect(result.entries.get("event:event")?.reward).toBe(true);
      expect(result.entries.get("banner:banner")?.summon).toBe(true);
      expect(result.cells.get("2026-10-17:SAINT_QUARTZ")).toEqual({
        reward: true,
        summon: true,
      });
      expect(result.cells.get("2026-10-17:SAINT_QUARTZ_FRAGMENT")?.summon).toBe(
        true,
      );
    },
  );
  it("clears reset/deleted choices and derives fresh markers after sync replacement", () => {
    const preferences = setRewardInclusion(
      createRewardPreferences(),
      "reward",
      true,
    );
    const result = markers(setRewardInclusion(preferences, "reward", null), []);
    expect(result.days.size).toBe(0);
    expect(result.entries.size).toBe(0);
  });
  it("moves spent session markers and leaves date-only rewards on their source day", () => {
    const preferences = setRewardInclusion(
      createRewardPreferences(),
      "reward",
      true,
    );
    const ledgerCells = buildIncomeLedger(
      calendarDays("2026-10-16", "2026-10-20"),
      [{ ...contribution, expectedAtPrecision: "DATE_ONLY" }],
      null,
      "Pacific/Auckland",
      preferences,
    );
    const result = buildPlannerChangeMarkers({
      ledgerCells,
      preferences,
      sessions: [{ ...session, day: "2026-10-20", status: "SPENT" }],
      timeZone: "Pacific/Auckland",
    });
    expect(result.days.get("2026-10-16")?.reward).toBe(true);
    expect(result.days.get("2026-10-20")?.summon).toBe(true);
    expect(result.days.has("2026-10-17")).toBe(false);
  });
  it("marks an undated or unloaded reward's event without inventing a day", () => {
    const result = buildPlannerChangeMarkers({
      ledgerCells: new Map(),
      preferences: setRewardInclusion(
        createRewardPreferences(),
        "reward",
        false,
      ),
      sessions: [],
      timeZone: "UTC",
      rewardDetails: [{ ...rewardDetails, expectedAt: null }],
    });
    expect(result.entries.get("event:event")?.reward).toBe(true);
    expect(result.days.size).toBe(0);
    expect(result.cells.size).toBe(0);
  });
  it("has no guessed banner association for an unlinked session", () => {
    const result = markers(createRewardPreferences(), [
      { ...session, banner: { ...session.banner, id: "" } },
    ]);
    expect(result.entries.size).toBe(0);
    expect(result.days.get(session.day)?.summon).toBe(true);
  });
  it("labels both marker shapes without relying on color", () => {
    const html = renderToStaticMarkup(
      <PersonalChangeMarkers marker={{ reward: true, summon: true }} />,
    );
    expect(html).toContain(
      "Saved reward override. Summon plan or recorded spending",
    );
    expect(html).toContain('data-change="reward"');
    expect(html).toContain('data-change="summon"');
  });
  it.each(forecastResourceTypes)(
    "keeps excluded %s rewards marked, even with zero income",
    (itemType) => {
      const preferences = setRewardInclusion(
        createRewardPreferences(),
        "reward",
        false,
      );
      const ledgerCells = buildIncomeLedger(
        ["2026-10-16"],
        [{ ...contribution, itemType, defaultIncluded: true }],
        null,
        "UTC",
        preferences,
      );
      expect(ledgerCells.get(`2026-10-16:${itemType}`)?.delta).toBe(0);
      const result = buildPlannerChangeMarkers({
        ledgerCells,
        preferences,
        sessions: [],
        timeZone: "UTC",
      });
      expect(result.cells.get(`2026-10-16:${itemType}`)?.reward).toBe(true);
      expect(result.days.get("2026-10-16")?.reward).toBe(true);
    },
  );
  it("marks excluded recurring login and monthly tickets without imported reward metadata", () => {
    const days = calendarDays("2026-09-30", "2026-10-10");
    const baseline = buildIncomeLedger(days, [], null, "Pacific/Auckland");
    const tickets = [...baseline.values()]
      .flatMap((cell) => cell.contributions)
      .filter((reward) => reward.itemType === "SUMMON_TICKET");
    expect(
      tickets.some(
        (reward) => reward.rewardSource.type === "MANA_PRISM_EXCHANGE",
      ),
    ).toBe(true);
    expect(
      tickets.some((reward) => reward.rewardSource.type === "LOGIN_BONUS"),
    ).toBe(true);
    let preferences = createRewardPreferences();
    for (const reward of tickets)
      preferences = setRewardInclusion(preferences, reward.id, false);
    const ledgerCells = buildIncomeLedger(
      days,
      [],
      null,
      "Pacific/Auckland",
      preferences,
    );
    const result = buildPlannerChangeMarkers({
      ledgerCells,
      preferences,
      sessions: [],
      timeZone: "Pacific/Auckland",
    });
    for (const cell of ledgerCells.values()) {
      if (cell.itemType !== "SUMMON_TICKET") continue;
      expect(cell.delta).toBe(0);
      expect(result.cells.get(cell.key)?.reward).toBe(true);
      expect(result.days.get(cell.day)?.reward).toBe(true);
    }
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[]}
        preferences={preferences}
        rewards={[]}
        ledgerCells={ledgerCells}
        status="ready"
        timeZone="Pacific/Auckland"
        fromDay={days[0]!}
        throughDay={days.at(-1)!}
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("Monthly Mana Prism exchange");
    expect(html).toContain("Consecutive login reward");
    expect(html).not.toContain("Reward details unavailable");
  });
});
describe("Changes sidebar", () => {
  it.each(["loading", "error"] as const)(
    "uses loaded event rewards while metadata is %s",
    (status) => {
      const preferences = setRewardInclusion(
        createRewardPreferences(),
        "reward",
        false,
      );
      const ledgerCells = buildIncomeLedger(
        ["2026-10-16"],
        [contribution],
        null,
        "UTC",
        preferences,
      );
      const html = renderToStaticMarkup(
        <PlannerChangesDetails
          sessions={[]}
          preferences={preferences}
          rewards={[]}
          ledgerCells={ledgerCells}
          entries={[rewardDetails.event]}
          status={status}
          timeZone="UTC"
          fromDay="2026-10-16"
          throughDay="2028-10-16"
          onRetry={vi.fn()}
          onOpenSession={vi.fn()}
          onOpenReward={vi.fn()}
          onResetReward={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(html).toContain("Quest");
      expect(html.replace(/<[^>]*>/gu, "")).toContain("3 Saint Quartz");
      expect(html).toContain('aria-label="Open Event"');
      expect(html).toContain("Open campaign");
      expect(html).not.toContain("Reference: reward");
    },
  );
  function render(
    rewards = [rewardDetails],
    status: "ready" | "loading" | "error" = "ready",
  ) {
    return renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[session]}
        preferences={setRewardInclusion(
          createRewardPreferences(),
          "reward",
          false,
        )}
        rewards={rewards}
        ledgerCells={new Map()}
        status={status}
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2028-10-16"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  }
  it("groups saved choices, shows actual costs, and offers reset and event navigation", () => {
    const html = render();
    expect(html).toContain("Summons (1)");
    expect(html).toContain("Reward overrides (1)");
    expect(html).toContain("30 SQ · 1 ticket · 7 fragments converted");
    expect(html).toContain("Exclude");
    expect(html).toContain("Reset to default");
    expect(html).toContain('aria-label="Open Event"');
    expect(html).toContain("Open campaign");
    expect(html).not.toContain("activity log");
  });
  it("keeps unresolved saved IDs visible when labels are unavailable or requests fail", () => {
    expect(render([])).toContain("Reward details unavailable");
    expect(render([], "loading")).toContain("Loading reward details");
    expect(render([], "error")).toContain("Your overrides are still saved");
    expect(render([], "error")).toContain("Reference: reward");
    expect(render([], "error")).toContain("Reset to default");
  });
  it("flags saved plans that dip below the pull reserve without going negative", () => {
    const profile = {
      ...createDefaultPlayerForecastProfile("2026-10-16"),
      reservePulls: 50,
      snapshot: {
        ...createDefaultPlayerForecastProfile("2026-10-16").snapshot,
        balances: {
          SAINT_QUARTZ: 60,
          SUMMON_TICKET: 5,
          SAINT_QUARTZ_FRAGMENT: 7,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        },
      },
    };
    const days = calendarDays("2026-10-16", "2026-10-18");
    const ledgerCells = buildIncomeLedger(days, [], profile, "UTC");
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[session]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={ledgerCells}
        forecast={{ ready: true, throughDay: "2026-10-18", profile }}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2026-10-18"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain('data-below-reserve="true"');
    expect(html).toContain("Below reserve");
    expect(html).toContain("below 50 reserve");
    expect(html).toContain('data-spine="below-reserve"');
  });
  it("offers a one-click jump to the next available pickup for unavailable plans", () => {
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[session]}
        unavailableSessionIds={new Set([session.id])}
        nextPickupBySessionId={
          new Map([[session.id, { day: "2026-11-05", name: "Rerun Pickup" }]])
        }
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={new Map()}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2026-12-31"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenNextPickup={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("Next pickup (");
    expect(html).toContain(
      "Jump to next available pickup for Target on 2026-11-05",
    );
  });
  it("shows a Remove button instead of disabled Edit plan for sessions outside the timeline", () => {
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[session]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={new Map()}
        status="ready"
        timeZone="UTC"
        fromDay="2026-11-01"
        throughDay="2026-12-31"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onDeleteSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("Outside the current timeline");
    expect(html).toContain("Remove");
    expect(html).not.toContain("Edit plan");
  });
  it("labels muted plans clearly without duplicate copy and groups footer actions", () => {
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[{ ...session, muted: true }]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={new Map()}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2026-12-31"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain(
      "Excluded from forecast · 12 pulls (1 multi · 1 ticket) planned",
    );
    expect(html).toContain('data-muted="true"');
    expect(html).toContain('data-spine="muted"');
    expect(html).not.toContain("Muted. Excluded from the forecast.");
    expect(html).toContain('class="timeline-plans-footer-actions"');
  });
  it("formats planned roll counts per PullDisplay setting", () => {
    for (const [pullDisplay, expected] of [
      ["hybrid", "12 pulls (1 multi · 1 ticket)"],
      ["total", "12 pulls"],
      ["multis", "1 multi · 1 ticket"],
    ] as const) {
      const html = renderToStaticMarkup(
        <PlannerChangesDetails
          sessions={[session]}
          pullDisplay={pullDisplay}
          preferences={createRewardPreferences()}
          rewards={[]}
          ledgerCells={new Map()}
          status="ready"
          timeZone="UTC"
          fromDay="2026-10-16"
          throughDay="2026-12-31"
          onRetry={vi.fn()}
          onOpenSession={vi.fn()}
          onOpenReward={vi.fn()}
          onResetReward={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(html).toContain(`>${expected}</strong>`);
    }
  });
  it("renders inter-plan saving-gap strips between consecutive active plans and skips muted ones", () => {
    const profile = {
      ...createDefaultPlayerForecastProfile("2026-10-16"),
      includeMonthlyManaPrismTickets: false,
      includeWeeklyMasterMissions: false,
      snapshot: {
        ...createDefaultPlayerForecastProfile("2026-10-16").snapshot,
        balances: {
          SAINT_QUARTZ: 120,
          SUMMON_TICKET: 10,
          SAINT_QUARTZ_FRAGMENT: 0,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        },
      },
    };
    const first = {
      ...session,
      id: "first",
      day: "2026-10-17",
      spending: {
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
    };
    const mutedMiddle = {
      ...session,
      id: "muted-middle",
      day: "2026-10-19",
      muted: true,
    };
    const second = {
      ...session,
      id: "second",
      day: "2026-10-22",
      spending: {
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
    };
    const gift: IncomeContribution = {
      ...contribution,
      id: "between-gift",
      amount: 30,
      defaultIncluded: true,
      nature: "DETERMINISTIC",
      expectedAt: new Date("2026-10-20T00:00:00Z"),
      expectedAtPrecision: "DATE_ONLY",
    };
    const days = calendarDays("2026-10-16", "2026-10-24");
    const ledgerCells = buildIncomeLedger(
      days,
      [gift],
      profile,
      "UTC",
      createRewardPreferences(),
      undefined,
      [first, second],
    );
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[first, mutedMiddle, second]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={ledgerCells}
        forecast={{ ready: true, throughDay: "2026-10-24", profile }}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2026-10-24"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("+5 days between plans");
    expect(html).toContain("+13 pulls earned");
  });
  it("renders wishlist items on the Swiss timeline with Paid SQ spine and featured servant previews", () => {
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[]}
        wishlist={[
          {
            key: "banner:gssr-2027",
            name: "New Year 2027 Lucky Bag Summon",
            startsAtIso: "2027-01-01T00:00:00.000Z",
            tier: "MUST_PULL",
          },
        ]}
        entries={[
          {
            key: "banner:gssr-2027",
            name: "New Year 2027 Lucky Bag Summon",
            startsAt: new Date("2027-01-01T00:00:00.000Z"),
            startsAtPrecision: "EXACT",
            format: "LUCKY_BAG",
            featuredServants: [
              {
                id: 1,
                name: "Altria Pendragon",
                className: "saber",
                rarity: 5,
                atlasNaAvailable: true,
                thumbnailUrl: "https://example.com/saber.png",
              },
            ],
          },
        ]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={new Map()}
        status="ready"
        timeZone="UTC"
        fromDay="2026-12-19"
        throughDay="2028-12-19"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain('data-spine="paid"');
    expect(html).toContain("★ Must-Pull");
    expect(html).toContain("15 Paid SQ");
    expect(html).toContain("Altria Pendragon");
    expect(html).toContain('class="timeline-rarity-tag" data-rarity="5">★5');
    expect(html).toContain("Saber");
  });
  it("preserves Pity ×2 and full affordable year on shortfall plans", () => {
    const profile = {
      ...createDefaultPlayerForecastProfile("2026-10-16"),
      includeMonthlyManaPrismTickets: false,
      includeWeeklyMasterMissions: false,
      snapshot: {
        ...createDefaultPlayerForecastProfile("2026-10-16").snapshot,
        balances: {
          SAINT_QUARTZ: 1500,
          SUMMON_TICKET: 0,
          SAINT_QUARTZ_FRAGMENT: 0,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        },
      },
    };
    const bigSession = {
      ...session,
      id: "big-pity",
      day: "2026-10-17",
      spending: {
        multis: 60,
        quartzSingles: 30,
        tickets: 0,
        fragmentsConverted: 0,
      },
    };
    const laterGift: IncomeContribution = {
      ...contribution,
      id: "later-sq",
      amount: 600,
      defaultIncluded: true,
      nature: "DETERMINISTIC",
      expectedAt: new Date("2026-10-20T00:00:00Z"),
      expectedAtPrecision: "DATE_ONLY",
    };
    const days = calendarDays("2026-10-16", "2026-10-22");
    const ledgerCells = buildIncomeLedger(
      days,
      [laterGift],
      profile,
      "UTC",
      createRewardPreferences(),
      undefined,
      [bigSession],
    );
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[bigSession]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={ledgerCells}
        forecast={{ ready: true, throughDay: "2026-10-22", profile }}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-16"
        throughDay="2026-10-22"
        onRetry={vi.fn()}
        onOpenSession={vi.fn()}
        onOpenReward={vi.fn()}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain(
      '<span class="timeline-plans-metric-neutral">Pity ×2</span>',
    );
    expect(html).not.toContain(
      '<span class="timeline-plans-metric-pity">Pity ×2</span>',
    );
    expect(html).toContain("Shortfall (−390 SQ)");
    expect(html).toContain("Affordable Oct 20, 2026");
    expect(html).toContain(">Rewards</button>");
    expect(html).not.toContain(">Rewards (0)</button>");
  });
  it("strips duplicated bracketed campaign prefixes in reward overrides", () => {
    const dupReward = {
      ...rewardDetails,
      name: "30M Downloads Vol. 2: [30M Downloads Vol. 2] Clear 7 quests",
    };
    const html = render([dupReward]);
    expect(html).toContain("30M Downloads Vol. 2: Clear 7 quests");
    expect(html).not.toContain("[30M Downloads Vol. 2]");
  });

  it("renders banner jump buttons on Summons and Wishlist cards instead of external Atlas servant triggers", () => {
    const html = renderToStaticMarkup(
      <PlannerChangesDetails
        sessions={[session]}
        preferences={createRewardPreferences()}
        rewards={[]}
        ledgerCells={new Map()}
        servants={[
          {
            id: session.target.servantId ?? 1,
            name: session.target.name,
            className: "Caster",
            rarity: 5,
            thumbnailUrl: null,
          },
        ]}
        entries={[
          {
            key: "banner:banner-1",
            name: "Castoria Pickup",
            startsAt: new Date("2026-10-16T00:00:00Z"),
            startsAtPrecision: "DATE_ONLY",
            featuredServants: [
              {
                id: 284,
                name: "Altria Caster",
                className: "Caster",
                rarity: 5,
                thumbnailUrl: null,
              },
            ],
          },
        ]}
        wishlist={[
          {
            key: "banner:banner-1",
            name: "Castoria Pickup",
            startsAtIso: "2026-10-16T00:00:00Z",
            tier: "MUST_PULL",
          },
        ]}
        status="ready"
        timeZone="UTC"
        fromDay="2026-10-01"
        throughDay="2026-10-31"
        onRetry={vi.fn()}
        onOpenSession={vi.fn().mockResolvedValue(undefined)}
        onOpenSessionBanner={vi.fn().mockResolvedValue(undefined)}
        onOpenWishlistItem={vi.fn().mockResolvedValue(undefined)}
        onOpenReward={vi.fn().mockResolvedValue(undefined)}
        onResetReward={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain(
      'aria-label="Jump to Castoria Pickup (Altria Caster)"',
    );
    expect(html).toContain('class="timeline-plans-card-title-btn"');
    expect(html).toContain('class="timeline-plans-wishlist-servant-btn"');
    expect(html).not.toContain('class="timeline-plans-servant-trigger" href=');
    expect(html).toContain('>Atlas <span aria-hidden="true">↗</span></a>');
  });
});

describe("resource change markers", () => {
  it("retains the original optional badge without adding a checkmark badge", () => {
    const days = ["2026-10-16"];
    const cells = buildIncomeLedger(
      days,
      [contribution],
      null,
      "UTC",
      createRewardPreferences(),
    );
    const html = renderToStaticMarkup(
      <TimelineIncomeLedger
        days={days}
        cells={cells}
        selectedKey={null}
        markers={
          new Map([["2026-10-16:SAINT_QUARTZ", { reward: true, summon: true }]])
        }
        onSelect={vi.fn()}
      />,
    );
    expect(html).toContain(
      'class="timeline-income-decision-marker" aria-hidden="true">3?</span>',
    );
    expect(html).toContain("timeline-income-personal-marker");
    expect(html).not.toContain("timeline-income-saved-marker");
    expect(html).not.toContain("✓");
  });
});
