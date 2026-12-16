import { describe, expect, it } from "vitest";

import {
  buildIncomeLedger,
  findEarliestAffordableSummonDay,
  forecastBalancesOnDay,
  type IncomeContribution,
} from "~/app/timeline/_lib/income-ledger";
import {
  createDefaultPlayerForecastProfile,
  type PlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import { storyChapters } from "~/app/timeline/_lib/story-progress";
import {
  createSummonSession,
  type SummonSession,
} from "~/app/timeline/_lib/summon-session";

function contribution(
  overrides: Partial<IncomeContribution> = {},
): IncomeContribution {
  return {
    id: "reward",
    itemType: "SAINT_QUARTZ",
    amount: 3,
    expectedAt: new Date("2026-09-06T04:00:00Z"),
    nature: "DETERMINISTIC",
    eligibility: null,
    defaultIncluded: true,
    reviewedAt: new Date("2026-09-01T00:00:00Z"),
    rewardSource: {
      id: "source",
      name: "Login bonus",
      type: "LOGIN_BONUS",
      status: "OFFICIAL",
      evidenceUrl: "https://example.com/reward",
      event: null,
    },
    ...overrides,
  };
}

const profile: PlayerForecastProfile = {
  version: 2,
  snapshot: {
    effectiveDate: "2026-09-05",
    balances: {
      SAINT_QUARTZ: 100,
      SUMMON_TICKET: 10,
      SAINT_QUARTZ_FRAGMENT: 4,
      HOLY_GRAIL: 2,
      CRYSTALLIZED_LORE: 8,
    },
  },
  cumulativeLoginCount: 120,
  consecutiveLoginDay: 7,
  includeMonthlyManaPrismTickets: true,
  includeWeeklyMasterMissions: true,
};

function summonSession(overrides: Partial<SummonSession> = {}): SummonSession {
  return {
    ...createSummonSession(
      {
        day: "2026-09-06",
        status: "PLANNED",
        banner: {
          id: "banner",
          name: "Pickup summon",
          lineupKey: "banner:lineup",
        },
        target: {
          servantId: 1,
          name: "Target Servant",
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
          tickets: 0,
          fragmentsConverted: 0,
        },
        result: null,
      },
      { id: "session", now: "2026-09-01T00:00:00.000Z" },
    ),
    ...overrides,
  };
}

describe("buildIncomeLedger", () => {
  it.each(["Pacific/Auckland", "America/Los_Angeles", "UTC"])(
    "keeps date-only rewards on their labelled day in %s",
    (timeZone) => {
      const ledger = buildIncomeLedger(
        ["2026-11-30", "2026-12-01"],
        [
          contribution({
            expectedAt: new Date("2026-11-30T14:59:00Z"),
            expectedAtPrecision: "DATE_ONLY",
          }),
        ],
        null,
        timeZone,
      );
      expect(
        ledger
          .get("2026-11-30:SAINT_QUARTZ")
          ?.contributions.some((row) => row.id === "reward"),
      ).toBe(true);
      expect(
        ledger
          .get("2026-12-01:SAINT_QUARTZ")
          ?.contributions.some((row) => row.id === "reward"),
      ).not.toBe(true);
    },
  );
  it("still converts exact official rewards to the player's local day", () => {
    const ledger = buildIncomeLedger(
      ["2026-10-31", "2026-11-01"],
      [
        contribution({
          expectedAt: new Date("2026-11-01T03:59:00Z"),
          expectedAtPrecision: "EXACT",
        }),
      ],
      null,
      "America/Los_Angeles",
    );
    expect(
      ledger
        .get("2026-10-31:SAINT_QUARTZ")
        ?.contributions.some((row) => row.id === "reward"),
    ).toBe(true);
  });
  it("groups contributions and calculates balances after the snapshot date", () => {
    const days = ["2026-09-05", "2026-09-06", "2026-09-07"];
    const ledger = buildIncomeLedger(
      days,
      [contribution(), contribution({ id: "ticket", amount: 2 })],
      profile,
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 5,
      closingBalance: 105,
    });
  });

  it("uses the default zero balance when no snapshot exists", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-06"],
      [contribution()],
      null,
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 3,
      closingBalance: 0,
    });
  });

  it("does not include a conditional source that is disabled by default", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-06"],
      [contribution({ nature: "CONDITIONAL", defaultIncluded: false })],
      null,
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 0,
      hasUnresolvedConditional: true,
      contributions: [
        expect.objectContaining({
          included: false,
          inclusionResolved: false,
        }),
      ],
    });
  });

  it("does not flag a conditional reward that is included by default", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-06"],
      [contribution({ nature: "CONDITIONAL", defaultIncluded: true })],
      null,
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 3,
      hasUnresolvedConditional: false,
      contributions: [
        expect.objectContaining({ included: true, inclusionResolved: true }),
      ],
    });
  });

  it("lets the player include a conditional reward excluded by default", () => {
    const preferences = setRewardInclusion(
      createRewardPreferences(),
      "reward",
      true,
    );
    const ledger = buildIncomeLedger(
      ["2026-09-06"],
      [contribution({ nature: "CONDITIONAL", defaultIncluded: false })],
      null,
      "Pacific/Auckland",
      preferences,
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 3,
      hasUnresolvedConditional: false,
      contributions: [
        expect.objectContaining({ included: true, inclusionResolved: true }),
      ],
    });
  });

  it("lets the player exclude a conditional reward included by default", () => {
    const preferences = setRewardInclusion(
      createRewardPreferences(),
      "reward",
      false,
    );
    const ledger = buildIncomeLedger(
      ["2026-09-06"],
      [contribution({ nature: "CONDITIONAL", defaultIncluded: true })],
      null,
      "Pacific/Auckland",
      preferences,
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: 0,
      hasUnresolvedConditional: false,
      contributions: [
        expect.objectContaining({ included: false, inclusionResolved: true }),
      ],
    });
  });

  it("waits for login day 100 when the current count is below 100", () => {
    const days = calendarDays("2026-09-01", "2026-09-20");
    const ledger = buildIncomeLedger(
      days,
      [],
      {
        ...profile,
        snapshot: { ...profile.snapshot, effectiveDate: days[0]! },
        cumulativeLoginCount: 90,
      },
      "Pacific/Auckland",
    );

    expect(
      ledger
        .get("2026-09-10:SAINT_QUARTZ")
        ?.contributions.some(({ rewardSource }) =>
          rewardSource.id.includes("login-milestone"),
        ),
    ).toBe(false);
    expect(ledger.get("2026-09-11:SAINT_QUARTZ")).toMatchObject({
      delta: 30,
    });
  });

  it("counts the next total-login milestone after day 100", () => {
    const days = calendarDays("2026-09-01", "2026-10-31");
    const ledger = buildIncomeLedger(
      days,
      [],
      {
        ...profile,
        snapshot: { ...profile.snapshot, effectiveDate: days[0]! },
        cumulativeLoginCount: 100,
      },
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-10-21:SAINT_QUARTZ")).toMatchObject({
      delta: 30,
    });
  });

  it("derives consecutive login rewards and identifies the assumption", () => {
    const days = calendarDays("2026-09-01", "2026-09-08");
    const ledger = buildIncomeLedger(
      days,
      [],
      {
        ...profile,
        snapshot: { ...profile.snapshot, effectiveDate: days[0]! },
        cumulativeLoginCount: 99,
        consecutiveLoginDay: null,
      },
      "Pacific/Auckland",
    );

    const ticket = ledger.get("2026-09-07:SUMMON_TICKET");
    expect(ticket).toMatchObject({ delta: 1 });
    expect(ticket?.contributions[0]?.assumption).toContain("estimated");
  });

  it("adds weekly Master Mission fragments on the Sunday calendar date across timezones", () => {
    const days = calendarDays("2026-09-04", "2026-09-07");
    const ledger = buildIncomeLedger(days, [], profile, "Pacific/Auckland");

    expect(ledger.get("2026-09-06:SAINT_QUARTZ_FRAGMENT")).toMatchObject({
      delta: 21,
    });
    expect(ledger.get("2026-09-07:SAINT_QUARTZ_FRAGMENT")).toBeUndefined();
  });

  it("adds all monthly Mana Prism tickets without merging campaign tickets", () => {
    const days = calendarDays("2026-09-30", "2026-10-02");
    const ledger = buildIncomeLedger(
      days,
      [
        contribution({
          id: "anniversary-shop",
          itemType: "SUMMON_TICKET",
          amount: 10,
          expectedAt: new Date("2026-10-01T00:00:00.000Z"),
        }),
      ],
      profile,
      "Pacific/Auckland",
    );

    const cell = ledger.get("2026-10-01:SUMMON_TICKET");
    expect(cell?.delta).toBe(15);
    expect(cell?.contributions.map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        "anniversary-shop",
        "recurring-v1:monthly-mana-prism-tickets:2026-10-01",
      ]),
    );
  });

  it("excludes monthly Mana Prism tickets when the setting is disabled", () => {
    const days = calendarDays("2026-09-30", "2026-10-02");
    const ledger = buildIncomeLedger(
      days,
      [],
      { ...profile, includeMonthlyManaPrismTickets: false },
      "Pacific/Auckland",
    );

    expect(ledger.get("2026-10-01:SUMMON_TICKET")).toBeUndefined();
  });

  it("deducts a summon session from the selected day onward", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-05", "2026-09-06", "2026-09-07"],
      [],
      profile,
      "Pacific/Auckland",
      createRewardPreferences(),
      storyChapters,
      [summonSession()],
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: -30,
      closingBalance: 70,
      sessionDelta: -30,
      sessionChanges: [
        expect.objectContaining({
          sessionId: "session",
          kind: "SUMMON_SPEND",
          status: "PLANNED",
        }),
      ],
    });
  });

  it("applies a session on the profile snapshot day", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-05", "2026-09-06"],
      [],
      profile,
      "Pacific/Auckland",
      createRewardPreferences(),
      storyChapters,
      [summonSession({ day: "2026-09-05" })],
    );

    expect(ledger.get("2026-09-05:SAINT_QUARTZ")).toMatchObject({
      delta: -30,
      closingBalance: 70,
    });
  });

  it.each(["PLANNED", "SPENT"] as const)(
    "carries past %s plan spending after its date leaves the visible window exactly once",
    (status) => {
      const days = ["2026-09-07", "2026-09-08"];
      const session = summonSession({
        status,
        spending: {
          multis: 1,
          quartzSingles: 0,
          tickets: 2,
          fragmentsConverted: 7,
        },
      });
      const baseline = buildIncomeLedger(days, [], profile, "UTC");
      const ledger = buildIncomeLedger(
        days,
        [],
        profile,
        "UTC",
        createRewardPreferences(),
        storyChapters,
        [session],
      );
      for (const day of days) {
        const before = forecastBalancesOnDay(baseline, profile, days[0]!, day);
        const after = forecastBalancesOnDay(ledger, profile, days[0]!, day);
        expect(after.SAINT_QUARTZ).toBe(before.SAINT_QUARTZ - 29);
        expect(after.SUMMON_TICKET).toBe(before.SUMMON_TICKET - 2);
        expect(after.SAINT_QUARTZ_FRAGMENT).toBe(
          before.SAINT_QUARTZ_FRAGMENT - 7,
        );
      }
      const firstCell = ledger.get(`${days[0]}:SAINT_QUARTZ`)!;
      expect(firstCell.sessionDelta).toBe(0);
      expect(firstCell.sessionChanges).toEqual([]);
      expect(profile.snapshot.balances.SAINT_QUARTZ).toBe(100);
    },
  );

  it("does not reapply past plans superseded by a newer balance snapshot", () => {
    const currentProfile = {
      ...profile,
      snapshot: { ...profile.snapshot, effectiveDate: "2026-09-07" },
    };
    const days = ["2026-09-07", "2026-09-08"];
    const baseline = buildIncomeLedger(days, [], currentProfile, "UTC");
    const ledger = buildIncomeLedger(
      days,
      [],
      currentProfile,
      "UTC",
      createRewardPreferences(),
      storyChapters,
      [summonSession()],
    );
    expect(
      forecastBalancesOnDay(ledger, currentProfile, days[0]!, days[1]!),
    ).toEqual(
      forecastBalancesOnDay(baseline, currentProfile, days[0]!, days[1]!),
    );
  });

  it.each(["UTC", "Pacific/Auckland", "America/Los_Angeles"])(
    "preserves all balances and login dates when the visible start advances in %s",
    (timeZone) => {
      const savedProfile = {
        ...profile,
        cumulativeLoginCount: 149,
        consecutiveLoginDay: 6,
      };
      const originalProfile = JSON.stringify(savedProfile);
      const source = [
        contribution({ id: "earlier-sq", amount: 50 }),
        contribution({
          id: "earlier-tickets",
          itemType: "SUMMON_TICKET",
          amount: 3,
          expectedAt: new Date("2026-09-07T00:00:00Z"),
          expectedAtPrecision: "DATE_ONLY",
        }),
        contribution({ id: "excluded", amount: 999, nature: "CONDITIONAL" }),
      ];
      const preferences = setRewardInclusion(
        createRewardPreferences(),
        "excluded",
        false,
      );
      const sessions = [
        summonSession({
          spending: {
            multis: 1,
            quartzSingles: 0,
            tickets: 2,
            fragmentsConverted: 7,
          },
        }),
      ];
      const original = buildIncomeLedger(
        calendarDays("2026-09-05", "2026-10-05"),
        source,
        savedProfile,
        timeZone,
        preferences,
        storyChapters,
        sessions,
      );
      for (const firstDay of ["2026-09-07", "2026-09-20", "2026-10-01"]) {
        const rolled = buildIncomeLedger(
          calendarDays(firstDay, "2026-10-05"),
          source,
          savedProfile,
          timeZone,
          preferences,
          storyChapters,
          sessions,
        );
        for (const day of calendarDays(firstDay, "2026-10-05")) {
          expect(
            forecastBalancesOnDay(rolled, savedProfile, firstDay, day),
          ).toEqual(
            forecastBalancesOnDay(original, savedProfile, "2026-09-05", day),
          );
        }
        expect([...rolled.values()].every((cell) => cell.day >= firstDay)).toBe(
          true,
        );
        for (const cell of rolled.values()) {
          expect(cell.sessionDelta).toBe(
            original.get(cell.key)?.sessionDelta ?? 0,
          );
          expect(cell.incomeDelta).toBe(
            original.get(cell.key)?.incomeDelta ?? 0,
          );
        }
      }
      expect(JSON.stringify(savedProfile)).toBe(originalProfile);
    },
  );

  it("keeps the reproduced 121 SQ balance instead of dropping to 70 SQ after rollover", () => {
    const saved = createDefaultPlayerForecastProfile("2026-10-17");
    saved.snapshot.balances.SAINT_QUARTZ = 100;
    const rewards = [
      contribution({
        amount: 50,
        expectedAt: new Date("2026-10-18T04:00:00Z"),
      }),
    ];
    const sessions = [summonSession({ day: "2026-10-18" })];
    for (const first of ["2026-10-17", "2026-10-19"]) {
      const ledger = buildIncomeLedger(
        calendarDays(first, "2026-10-19"),
        rewards,
        saved,
        "UTC",
        createRewardPreferences(),
        storyChapters,
        sessions,
      );
      expect(
        forecastBalancesOnDay(ledger, saved, first, "2026-10-19").SAINT_QUARTZ,
      ).toBe(121);
    }
  });

  it("does not count rewards already covered by the snapshot or expose historical tiles", () => {
    const days = ["2026-09-07", "2026-09-08"];
    const baseline = buildIncomeLedger(days, [], profile, "UTC");
    const ledger = buildIncomeLedger(
      days,
      [
        contribution({
          expectedAt: new Date("2026-09-05T12:00:00Z"),
          amount: 999,
        }),
      ],
      profile,
      "UTC",
    );
    expect(forecastBalancesOnDay(ledger, profile, days[0]!, days[1]!)).toEqual(
      forecastBalancesOnDay(baseline, profile, days[0]!, days[1]!),
    );
    expect([...ledger.values()].some((cell) => cell.day === "2026-09-05")).toBe(
      false,
    );
    expect(buildIncomeLedger([], [], profile, "UTC").size).toBe(0);
  });

  it("keeps recorded spending while ignoring a muted future plan", () => {
    const from = "2026-09-05";
    const profile = createDefaultPlayerForecastProfile(from);
    profile.snapshot.balances.SAINT_QUARTZ = 90;
    const days = calendarDays(from, "2026-09-07");
    const ledger = buildIncomeLedger(
      days,
      [],
      profile,
      "UTC",
      createRewardPreferences(),
      storyChapters,
      [
        summonSession({ id: "excluded", muted: true }),
        summonSession({
          id: "recorded",
          day: "2026-09-07",
          status: "SPENT",
          muted: true,
        }),
      ],
    );
    expect(
      forecastBalancesOnDay(ledger, profile, from, "2026-09-06").SAINT_QUARTZ,
    ).toBe(90);
    const noPlans = buildIncomeLedger(days, [], profile, "UTC");
    const endingBalance = (cells: typeof ledger) =>
      forecastBalancesOnDay(cells, profile, from, "2026-09-07").SAINT_QUARTZ;
    expect(endingBalance(ledger)).toBe(endingBalance(noPlans) - 30);
  });

  it("converts fragments before same-day Quartz spending", () => {
    const converted = summonSession({
      spending: {
        multis: 1,
        quartzSingles: 0,
        tickets: 2,
        fragmentsConverted: 21,
      },
    });
    const ledger = buildIncomeLedger(
      ["2026-09-05", "2026-09-06"],
      [],
      profile,
      "Pacific/Auckland",
      createRewardPreferences(),
      storyChapters,
      [converted],
    );

    expect(ledger.get("2026-09-06:SAINT_QUARTZ")).toMatchObject({
      delta: -27,
      closingBalance: 73,
    });
    expect(ledger.get("2026-09-06:SAINT_QUARTZ_FRAGMENT")).toMatchObject({
      incomeDelta: 21,
      sessionDelta: -21,
      delta: 0,
      closingBalance: 4,
    });
    expect(ledger.get("2026-09-06:SUMMON_TICKET")).toMatchObject({
      delta: -2,
      closingBalance: 8,
    });
  });

  it("combines same-day sessions in creation order", () => {
    const ledger = buildIncomeLedger(
      ["2026-09-05", "2026-09-06"],
      [],
      profile,
      "Pacific/Auckland",
      createRewardPreferences(),
      storyChapters,
      [
        summonSession({ id: "later", createdAt: "2026-09-02T00:00:00.000Z" }),
        summonSession({ id: "earlier" }),
      ],
    );
    const cell = ledger.get("2026-09-06:SAINT_QUARTZ");

    expect(cell).toMatchObject({ delta: -60, closingBalance: 40 });
    expect(cell?.sessionChanges.map(({ sessionId }) => sessionId)).toEqual([
      "earlier",
      "later",
    ]);
  });

  it("returns the latest forecast balances on a day without changes", () => {
    const days = ["2026-09-05", "2026-09-06", "2026-09-07"];
    const ledger = buildIncomeLedger(
      days,
      [],
      profile,
      "Pacific/Auckland",
      createRewardPreferences(),
      storyChapters,
      [summonSession()],
    );

    expect(
      forecastBalancesOnDay(ledger, profile, days[0]!, "2026-09-07"),
    ).toMatchObject({ SAINT_QUARTZ: 71, SUMMON_TICKET: 10 });
  });

  it("finds the first future day that can cover a summon plan", () => {
    const days = ["2026-09-05", "2026-09-06", "2026-09-07"];
    const emptyProfile: PlayerForecastProfile = {
      ...profile,
      snapshot: {
        effectiveDate: days[0]!,
        balances: {
          ...profile.snapshot.balances,
          SAINT_QUARTZ: 0,
          SUMMON_TICKET: 0,
          SAINT_QUARTZ_FRAGMENT: 0,
        },
      },
      includeWeeklyMasterMissions: false,
    };
    const ledger = buildIncomeLedger(
      days,
      [
        contribution({
          amount: 30,
          expectedAt: new Date("2026-09-07T04:00:00Z"),
        }),
      ],
      emptyProfile,
      "UTC",
      createRewardPreferences(),
      storyChapters,
      [],
    );

    expect(
      findEarliestAffordableSummonDay(
        ledger,
        emptyProfile,
        days[0]!,
        days,
        days[0]!,
        {
          multis: 1,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
          startingBonusCount: 0,
        },
      ),
    ).toBe("2026-09-07");
  });

  it("uses automatic fragment conversion when checking affordability", () => {
    const days = ["2026-09-05"];
    const conversionProfile: PlayerForecastProfile = {
      ...profile,
      snapshot: {
        effectiveDate: days[0]!,
        balances: {
          ...profile.snapshot.balances,
          SAINT_QUARTZ: 26,
          SAINT_QUARTZ_FRAGMENT: 28,
        },
      },
    };
    const ledger = buildIncomeLedger(
      days,
      [],
      conversionProfile,
      "UTC",
      createRewardPreferences(),
      storyChapters,
      [],
    );

    expect(
      findEarliestAffordableSummonDay(
        ledger,
        conversionProfile,
        days[0]!,
        days,
        days[0]!,
        {
          multis: 1,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
          startingBonusCount: 0,
          autoConvertFragments: true,
        },
      ),
    ).toBe(days[0]);
  });

  it("restores an edited session before checking affordability", () => {
    const days = ["2026-09-05"];
    const existing = summonSession({
      day: days[0],
      spending: {
        multis: 3,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
    });
    const ledger = buildIncomeLedger(
      days,
      [],
      profile,
      "UTC",
      createRewardPreferences(),
      storyChapters,
      [existing],
    );

    expect(
      findEarliestAffordableSummonDay(
        ledger,
        profile,
        days[0]!,
        days,
        days[0]!,
        {
          multis: 3,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
          startingBonusCount: 0,
        },
        existing,
      ),
    ).toBe(days[0]);
  });

  it("produces identical recurring income totals across negative-UTC, UTC, and positive-UTC timezones", () => {
    const boundaryProfile = {
      ...createDefaultPlayerForecastProfile("2026-12-31"),
      cumulativeLoginCount: 149,
      consecutiveLoginDay: 6,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
    };
    const days = calendarDays("2026-12-31", "2027-01-10");
    const timeZones = [
      "America/Los_Angeles",
      "America/New_York",
      "UTC",
      "Asia/Tokyo",
      "Pacific/Auckland",
    ] as const;

    const results = timeZones.map((tz) => {
      const ledger = buildIncomeLedger(days, [], boundaryProfile, tz);
      return {
        jan1Tickets: ledger.get("2027-01-01:SUMMON_TICKET")?.incomeDelta ?? 0,
        jan1Sq: ledger.get("2027-01-01:SAINT_QUARTZ")?.incomeDelta ?? 0,
        sundayFragments:
          ledger.get("2027-01-03:SAINT_QUARTZ_FRAGMENT")?.incomeDelta ?? 0,
        mondayFragments:
          ledger.get("2027-01-04:SAINT_QUARTZ_FRAGMENT")?.incomeDelta ?? 0,
        finalBalances: forecastBalancesOnDay(
          ledger,
          boundaryProfile,
          "2026-12-31",
          "2027-01-10",
        ),
      };
    });

    for (const r of results) {
      expect(r.jan1Tickets).toBe(6);
      expect(r.jan1Sq).toBe(30);
      expect(r.sundayFragments).toBe(21);
      expect(r.mondayFragments).toBe(0);
      expect(r.finalBalances).toEqual(results[0]!.finalBalances);
    }
  });
});
