import { describe, expect, it } from "vitest";

import {
  advanceLoginCountsForDate,
  clearPlayerForecastProfile,
  createDefaultPlayerForecastProfile,
  emptyForecastBalances,
  loadPlayerForecastProfile,
  parsePlayerForecastProfile,
  playerForecastStorageKey,
  savePlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";

describe("createDefaultPlayerForecastProfile", () => {
  it("starts an anonymous forecast today with zero balances and 100 logins", () => {
    expect(createDefaultPlayerForecastProfile("2026-09-04")).toEqual({
      version: 2,
      snapshot: {
        effectiveDate: "2026-09-04",
        balances: emptyForecastBalances,
      },
      cumulativeLoginCount: 100,
      consecutiveLoginDay: null,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
    });
  });
});

describe("parsePlayerForecastProfile", () => {
  it("accepts the current versioned profile", () => {
    expect(
      parsePlayerForecastProfile({
        version: 2,
        snapshot: {
          effectiveDate: "2026-09-04",
          balances: emptyForecastBalances,
        },
        cumulativeLoginCount: 42,
        consecutiveLoginDay: 4,
        includeMonthlyManaPrismTickets: false,
        includeWeeklyMasterMissions: true,
      }),
    ).not.toBeNull();
  });

  it("rejects unsupported versions and invalid balances", () => {
    expect(parsePlayerForecastProfile({ version: 3 })).toBeNull();
    expect(
      parsePlayerForecastProfile({
        version: 2,
        snapshot: {
          effectiveDate: "2026-09-04",
          balances: { ...emptyForecastBalances, SAINT_QUARTZ: -1 },
        },
        cumulativeLoginCount: 0,
        consecutiveLoginDay: null,
        includeMonthlyManaPrismTickets: true,
        includeWeeklyMasterMissions: true,
      }),
    ).toBeNull();
  });

  it("rejects an invalid consecutive day or non-boolean ticket setting", () => {
    const base = createDefaultPlayerForecastProfile("2026-09-04");
    expect(
      parsePlayerForecastProfile({ ...base, consecutiveLoginDay: 8 }),
    ).toBeNull();
    expect(
      parsePlayerForecastProfile({
        ...base,
        includeMonthlyManaPrismTickets: 1,
      }),
    ).toBeNull();
  });
});

describe("loadPlayerForecastProfile", () => {
  it.each([
    [0, false],
    [3, true],
    [5, true],
  ])(
    "migrates a version 2 monthly quantity of %i to %s",
    (monthlyManaPrismTickets, includeMonthlyManaPrismTickets) => {
      const values = new Map([
        [
          "fgo-chronicle:forecast-profile:v2",
          JSON.stringify({
            version: 2,
            snapshot: {
              effectiveDate: "2026-09-04",
              balances: emptyForecastBalances,
            },
            cumulativeLoginCount: 42,
            consecutiveLoginDay: 4,
            monthlyManaPrismTickets,
            includeWeeklyMasterMissions: true,
          }),
        ],
      ]);
      const storage = {
        getItem: (key: string) => values.get(key) ?? null,
      } as Storage;

      expect(loadPlayerForecastProfile(storage)).toMatchObject({
        version: 2,
        includeMonthlyManaPrismTickets,
      });
    },
  );

  it("prefers a saved current profile", () => {
    const current = createDefaultPlayerForecastProfile("2026-09-04");
    const storage = {
      getItem: (key: string) =>
        key === playerForecastStorageKey ? JSON.stringify(current) : null,
    } as Storage;

    expect(loadPlayerForecastProfile(storage)).toEqual(current);
  });

  it("rejects a corrupt draft monthly ticket quantity", () => {
    const storage = {
      getItem: (key: string) =>
        key === playerForecastStorageKey
          ? JSON.stringify({
              ...createDefaultPlayerForecastProfile("2026-09-04"),
              includeMonthlyManaPrismTickets: undefined,
              monthlyManaPrismTickets: 6,
            })
          : null,
    } as Storage;

    expect(loadPlayerForecastProfile(storage)).toBeNull();
  });
});

describe("playerForecastProfile storage and migrations", () => {
  function memoryStorage(initial: Record<string, string> = {}): Storage {
    const map = new Map(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: (i: number) => [...map.keys()][i] ?? null,
      removeItem: (k: string) => {
        map.delete(k);
      },
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
  }

  it("saves, loads, and clears both v2 and legacy v1 keys", () => {
    const store = memoryStorage({
      "fgo-chronicle:forecast-profile:v1": "legacy",
    });
    const profile = createDefaultPlayerForecastProfile("2027-01-15");
    savePlayerForecastProfile(store, profile);
    expect(loadPlayerForecastProfile(store)).toEqual(profile);
    clearPlayerForecastProfile(store);
    expect(store.getItem(playerForecastStorageKey)).toBeNull();
    expect(store.getItem("fgo-chronicle:forecast-profile:v1")).toBeNull();
  });

  it("transforms storyProgress.mainWarId === 0 to null", () => {
    const profile = parsePlayerForecastProfile({
      ...createDefaultPlayerForecastProfile("2027-01-15"),
      storyProgress: { mainWarId: 0, optionalWarIds: [101] },
    });
    expect(profile?.storyProgress).toEqual({
      mainWarId: null,
      optionalWarIds: [101],
    });
  });

  it("migrates draft v2 and v1 profiles and rejects malformed payloads", () => {
    const base = createDefaultPlayerForecastProfile("2027-01-15");
    const draftV2Zero = memoryStorage({
      [playerForecastStorageKey]: JSON.stringify({
        version: 2,
        snapshot: base.snapshot,
        cumulativeLoginCount: 250,
        consecutiveLoginDay: 3,
        monthlyManaPrismTickets: 0,
        includeWeeklyMasterMissions: false,
      }),
    });
    expect(loadPlayerForecastProfile(draftV2Zero)).toMatchObject({
      includeMonthlyManaPrismTickets: false,
      includeWeeklyMasterMissions: false,
      cumulativeLoginCount: 250,
    });

    const badDraftV2 = memoryStorage({
      [playerForecastStorageKey]: JSON.stringify({
        version: 2,
        snapshot: base.snapshot,
        monthlyManaPrismTickets: 999,
      }),
    });
    expect(loadPlayerForecastProfile(badDraftV2)).toBeNull();

    const v1NullLogins = memoryStorage({
      "fgo-chronicle:forecast-profile:v1": JSON.stringify({
        version: 1,
        snapshot: base.snapshot,
        cumulativeLoginCount: null,
      }),
    });
    expect(loadPlayerForecastProfile(v1NullLogins)).toMatchObject({
      version: 2,
      cumulativeLoginCount: 100,
    });

    const v1WrongVersion = memoryStorage({
      "fgo-chronicle:forecast-profile:v1": JSON.stringify({
        version: 99,
        snapshot: base.snapshot,
      }),
    });
    expect(loadPlayerForecastProfile(v1WrongVersion)).toBeNull();

    const corrupt = memoryStorage({
      [playerForecastStorageKey]: "{broken-json",
    });
    expect(loadPlayerForecastProfile(corrupt)).toBeNull();
    expect(loadPlayerForecastProfile(memoryStorage())).toBeNull();
  });
});

describe("playerForecastProfile remaining migration branches", () => {
  function storeOf(initial: Record<string, string>): Storage {
    const map = new Map(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: (i: number) => [...map.keys()][i] ?? null,
      removeItem: (k: string) => {
        map.delete(k);
      },
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
  }

  it("covers non-zero mainWarId, non-object storage values, wrong v2 version, and non-null v1 logins", () => {
    const base = createDefaultPlayerForecastProfile("2027-01-15");
    const withStory = parsePlayerForecastProfile({
      ...base,
      storyProgress: { mainWarId: 300, optionalWarIds: [] },
    });
    expect(withStory?.storyProgress?.mainWarId).toBe(300);

    expect(
      loadPlayerForecastProfile(
        storeOf({ [playerForecastStorageKey]: "null" }),
      ),
    ).toBeNull();
    expect(
      loadPlayerForecastProfile(
        storeOf({ [playerForecastStorageKey]: JSON.stringify({ version: 1 }) }),
      ),
    ).toBeNull();
    expect(
      loadPlayerForecastProfile(
        storeOf({ "fgo-chronicle:forecast-profile:v1": "null" }),
      ),
    ).toBeNull();
    expect(
      loadPlayerForecastProfile(
        storeOf({
          "fgo-chronicle:forecast-profile:v1": JSON.stringify({
            version: 1,
            snapshot: base.snapshot,
            cumulativeLoginCount: 420,
          }),
        }),
      ),
    ).toMatchObject({ version: 2, cumulativeLoginCount: 420 });
  });

  it("salvages valid v2 profile fields when one balance or optional setting is malformed", () => {
    const salvaged = loadPlayerForecastProfile(
      storeOf({
        [playerForecastStorageKey]: JSON.stringify({
          version: 2,
          snapshot: {
            effectiveDate: "2027-01-15",
            balances: {
              SAINT_QUARTZ: 600,
              SUMMON_TICKET: 25,
              SAINT_QUARTZ_FRAGMENT: -10,
              HOLY_GRAIL: 12,
              CRYSTALLIZED_LORE: 8,
            },
          },
          cumulativeLoginCount: 350,
          consecutiveLoginDay: 99,
          includeMonthlyManaPrismTickets: false,
          includeWeeklyMasterMissions: true,
          autoConvertFragments: true,
          pullDisplay: "invalid-mode",
          reservePulls: 110,
          classicStacking: "bad",
        }),
      }),
    );

    expect(salvaged).toEqual({
      version: 2,
      snapshot: {
        effectiveDate: "2027-01-15",
        balances: {
          SAINT_QUARTZ: 600,
          SUMMON_TICKET: 25,
          SAINT_QUARTZ_FRAGMENT: 0,
          HOLY_GRAIL: 12,
          CRYSTALLIZED_LORE: 8,
        },
      },
      cumulativeLoginCount: 350,
      consecutiveLoginDay: null,
      includeMonthlyManaPrismTickets: false,
      includeWeeklyMasterMissions: true,
      autoConvertFragments: true,
      reservePulls: 110,
    });
  });

  it("advances cumulativeLoginCount and wraps consecutiveLoginDay across elapsed days", () => {
    const base = {
      ...createDefaultPlayerForecastProfile("2026-12-01"),
      cumulativeLoginCount: 980,
      consecutiveLoginDay: 6,
    };

    expect(advanceLoginCountsForDate(base, "2026-12-21")).toEqual({
      cumulativeLoginCount: 1000,
      consecutiveLoginDay: 5,
    });
    expect(advanceLoginCountsForDate(base, "2026-12-04")).toEqual({
      cumulativeLoginCount: 983,
      consecutiveLoginDay: 2,
    });
    expect(advanceLoginCountsForDate(base, "2026-12-01")).toEqual({
      cumulativeLoginCount: 980,
      consecutiveLoginDay: 6,
    });
    expect(
      advanceLoginCountsForDate(
        { ...base, consecutiveLoginDay: null },
        "2026-12-11",
      ),
    ).toEqual({
      cumulativeLoginCount: 990,
      consecutiveLoginDay: null,
    });
  });
});
