import { describe, expect, it } from "vitest";

import {
  cleanDestinyOrderPicksMap,
  cleanGssrRatings,
  destinyOrderCampaignPicksSchema,
  destinyOrderPicksMapSchema,
  gssrRatingSchema,
  gssrRatingsSchema,
  loadAllDestinyOrderPicks,
  loadDestinyOrderPicks,
  loadGssrRatings,
  saveAllDestinyOrderPicks,
  saveDestinyOrderPicks,
  saveGssrRatings,
} from "~/app/timeline/_lib/paid-planner-state";

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

function createBlockedStorage(): Storage {
  const fail = () => {
    throw new Error("Storage blocked");
  };
  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: () => null,
    removeItem: fail,
    setItem: fail,
  };
}

describe("paid-planner-state schemas", () => {
  it("accepts valid GSSR ratings and rejects non-positive or malformed keys", () => {
    expect(gssrRatingSchema.parse("want")).toBe("want");
    expect(gssrRatingSchema.safeParse("maybe").success).toBe(false);
    expect(gssrRatingsSchema.parse({ "1": "want", "200": "skip" })).toEqual({
      "1": "want",
      "200": "skip",
    });
    expect(gssrRatingsSchema.safeParse({ "0": "want" }).success).toBe(false);
    expect(gssrRatingsSchema.safeParse({ "-5": "okay" }).success).toBe(false);
    expect(gssrRatingsSchema.safeParse({ "01": "want" }).success).toBe(false);
  });

  it("validates Destiny Order campaign picks and maps", () => {
    expect(destinyOrderCampaignPicksSchema.parse({ saber: 1001 })).toEqual({
      saber: 1001,
    });
    expect(
      destinyOrderCampaignPicksSchema.safeParse({ "": 1001 }).success,
    ).toBe(false);
    expect(
      destinyOrderCampaignPicksSchema.safeParse({ saber: 0 }).success,
    ).toBe(false);
    expect(
      destinyOrderPicksMapSchema.parse({ "anniv-2027": { saber: 1001 } }),
    ).toEqual({ "anniv-2027": { saber: 1001 } });
  });
});

describe("cleanGssrRatings", () => {
  it("drops non-object, array, non-positive IDs, and invalid ratings", () => {
    expect(cleanGssrRatings(null)).toEqual({});
    expect(cleanGssrRatings(undefined)).toEqual({});
    expect(cleanGssrRatings(["want"])).toEqual({});
    expect(
      cleanGssrRatings({
        "101": "want",
        "202": "okay",
        "303": "skip",
        "0": "want",
        "-4": "okay",
        "1.5": "want",
        abc: "want",
        "404": "invalid",
      }),
    ).toEqual({
      "101": "want",
      "202": "okay",
      "303": "skip",
    });
  });
});

describe("cleanDestinyOrderPicksMap", () => {
  it("retains only valid positive integer servant IDs and prunes empty campaigns", () => {
    expect(cleanDestinyOrderPicksMap(null)).toEqual({});
    expect(cleanDestinyOrderPicksMap([])).toEqual({});
    expect(
      cleanDestinyOrderPicksMap({
        "": { saber: 1 },
        invalidArray: [1, 2],
        allBad: { saber: 0, archer: -1, lancer: 1.5, rider: "10", "": 5 },
        validCampaign: {
          saber: 1001,
          archer: 0,
          caster: 2002,
        },
      }),
    ).toEqual({
      validCampaign: {
        saber: 1001,
        caster: 2002,
      },
    });
  });
});

describe("paid-planner-state persistence", () => {
  it("round-trips GSSR ratings and recovers from corrupt or blocked storage", () => {
    const store = createMemoryStorage();
    expect(loadGssrRatings(store)).toEqual({});
    saveGssrRatings({ "10": "want", "20": "skip" }, store);
    expect(loadGssrRatings(store)).toEqual({ "10": "want", "20": "skip" });

    store.setItem("fgo-chronicle:gssr-ratings:v1", "{not-json");
    expect(loadGssrRatings(store)).toEqual({});

    const blocked = createBlockedStorage();
    expect(loadGssrRatings(blocked)).toEqual({});
    expect(() => saveGssrRatings({ "10": "okay" }, blocked)).not.toThrow();
  });

  it("round-trips Destiny Order picks per campaign and deletes cleared campaigns", () => {
    const store = createMemoryStorage();
    expect(loadAllDestinyOrderPicks(store)).toEqual({});
    expect(loadDestinyOrderPicks("anniv-2027", store)).toEqual({});

    saveDestinyOrderPicks("anniv-2027", { saber: 1, caster: 2 }, store);
    saveDestinyOrderPicks("anniv-2028", { extra: 3 }, store);
    expect(loadDestinyOrderPicks("anniv-2027", store)).toEqual({
      saber: 1,
      caster: 2,
    });
    expect(loadAllDestinyOrderPicks(store)).toEqual({
      "anniv-2027": { saber: 1, caster: 2 },
      "anniv-2028": { extra: 3 },
    });

    saveDestinyOrderPicks("anniv-2027", {}, store);
    expect(loadDestinyOrderPicks("anniv-2027", store)).toEqual({});
    expect(loadAllDestinyOrderPicks(store)).toEqual({
      "anniv-2028": { extra: 3 },
    });

    store.setItem("fgo-chronicle:destiny-order-picks:v1", "corrupt");
    expect(loadAllDestinyOrderPicks(store)).toEqual({});

    const blocked = createBlockedStorage();
    expect(loadAllDestinyOrderPicks(blocked)).toEqual({});
    expect(() =>
      saveAllDestinyOrderPicks({ c: { saber: 1 } }, blocked),
    ).not.toThrow();
  });

  it("handles undefined storage gracefully in non-browser environments", () => {
    expect(loadGssrRatings()).toEqual({});
    expect(loadAllDestinyOrderPicks()).toEqual({});
    expect(() => saveGssrRatings({ "1": "want" })).not.toThrow();
    expect(() => saveAllDestinyOrderPicks({ c: { saber: 1 } })).not.toThrow();
  });
});
