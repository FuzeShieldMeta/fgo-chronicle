import { describe, expect, it } from "vitest";

import {
  loadWishlist,
  saveWishlist,
  setWishlistTier,
  wishlistItemSchema,
  type WishlistItem,
} from "~/app/timeline/_lib/wishlist";

function createStorage(initial: Record<string, string> = {}): Storage {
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

describe("wishlist persistence and tier management", () => {
  it("validates wishlist items with Zod and handles missing/corrupt/blocked storage", () => {
    expect(
      wishlistItemSchema.parse({
        key: "banner:1",
        name: "Pickup",
        startsAtIso: "2027-07-04T04:00:00.000Z",
        tier: "MUST_PULL",
      }),
    ).toMatchObject({ key: "banner:1", tier: "MUST_PULL" });

    expect(loadWishlist(undefined)).toEqual([]);
    expect(loadWishlist(createStorage())).toEqual([]);
    expect(
      loadWishlist(createStorage({ "fgo-chronicle:wishlist:v1": "{bad-json" })),
    ).toEqual([]);
    expect(
      loadWishlist(
        createStorage({
          "fgo-chronicle:wishlist:v1": JSON.stringify({ notAnArray: true }),
        }),
      ),
    ).toEqual([]);

    const mixed = createStorage({
      "fgo-chronicle:wishlist:v1": JSON.stringify([
        null,
        { key: "bad-tier", name: "X", startsAtIso: "2027-01-01", tier: "NOPE" },
        {
          key: "banner:ok",
          name: "Valid",
          startsAtIso: "2027-02-01T00:00:00Z",
          tier: "MAYBE",
        },
      ]),
    });
    expect(loadWishlist(mixed)).toEqual([
      {
        key: "banner:ok",
        name: "Valid",
        startsAtIso: "2027-02-01T00:00:00Z",
        tier: "MAYBE",
      },
    ]);

    expect(() => saveWishlist(undefined, [])).not.toThrow();
    const blocked: Storage = {
      length: 0,
      clear: () => undefined,
      getItem: () => {
        throw new Error("blocked");
      },
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadWishlist(blocked)).toEqual([]);
    expect(() => saveWishlist(blocked, [])).not.toThrow();
  });

  it("adds, updates, sorts chronologically, saves, and removes wishlist entries", () => {
    const store = createStorage();
    let list: WishlistItem[] = [];
    list = setWishlistTier(
      list,
      {
        key: "banner:b",
        name: "Later",
        startsAtIso: "2027-08-01T00:00:00Z",
      },
      "MAYBE",
    );
    list = setWishlistTier(
      list,
      {
        key: "banner:a",
        name: "Earlier",
        startsAtIso: "2027-05-01T00:00:00Z",
      },
      "MUST_PULL",
    );
    expect(list.map((i) => i.key)).toEqual(["banner:a", "banner:b"]);

    list = setWishlistTier(
      list,
      {
        key: "banner:b",
        name: "Later",
        startsAtIso: "2027-08-01T00:00:00Z",
      },
      "MUST_PULL",
    );
    expect(list[1]?.tier).toBe("MUST_PULL");

    saveWishlist(store, list);
    expect(loadWishlist(store)).toEqual(list);

    list = setWishlistTier(
      list,
      {
        key: "banner:a",
        name: "Earlier",
        startsAtIso: "2027-05-01T00:00:00Z",
      },
      null,
    );
    expect(list.map((i) => i.key)).toEqual(["banner:b"]);
  });

  it("normalises and deduplicates legacy double-prefixed campaign wishlist keys", () => {
    const store = createStorage({
      "fgo-chronicle:wishlist:v1": JSON.stringify([
        {
          key: "campaign:campaign:event:abc123",
          name: "Old Search Key",
          startsAtIso: "2027-03-01T00:00:00Z",
          tier: "MAYBE",
        },
        {
          key: "campaign:event:abc123",
          name: "Canonical Key",
          startsAtIso: "2027-03-01T00:00:00Z",
          tier: "MUST_PULL",
        },
        {
          key: "campaign:publisher:NA:campaign:newyear",
          name: "NA Campaign",
          startsAtIso: "2027-01-01T00:00:00Z",
          tier: "MUST_PULL",
        },
      ]),
    });
    expect(loadWishlist(store)).toEqual([
      {
        key: "campaign:event:abc123",
        name: "Canonical Key",
        startsAtIso: "2027-03-01T00:00:00Z",
        tier: "MUST_PULL",
      },
      {
        key: "publisher:NA:campaign:newyear",
        name: "NA Campaign",
        startsAtIso: "2027-01-01T00:00:00Z",
        tier: "MUST_PULL",
      },
    ]);
  });
});
