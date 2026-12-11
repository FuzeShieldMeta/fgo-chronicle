import { describe, expect, it } from "vitest";
import {
  normaliseSearchText,
  searchTimelineEntries,
  servantMatchesSearch,
  servantSearchQuery,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import { servantSearchAliases } from "~/shared/servant-search-aliases";
import servantNames from "~/data/atlas-servant-names.json";

const event: TimelineSearchEntry = {
  key: "event:one",
  name: "Faerie Sugoroku Insect Cage Game",
  kind: "EVENT",
  startsAt: new Date("2026-10-11T00:00:00Z"),
  endsAt: null,
  startsAtPrecision: "DATE_ONLY",
  endsAtPrecision: null,
  status: "CURATED",
  servants: [],
};
const banner: TimelineSearchEntry = {
  ...event,
  key: "banner:one",
  name: "Pickup summon",
  kind: "BANNER",
  servants: [{ id: 1, name: "Cú Chulainn", className: "Caster" }],
};
describe("timeline search", () => {
  it("shows each matching servant pickup window and still opens the same banner", () => {
    const servant = banner.servants[0]!;
    const other = { id: 3, name: "Altria Pendragon", className: "Saber" };
    const pickup = (
      id: string,
      day: number,
      servants: TimelineSearchEntry["servants"],
    ) => ({
      id,
      startsAt: new Date(Date.UTC(2026, 9, day, 4)),
      endsAt: new Date(Date.UTC(2026, 9, day + 1, 3, 59)),
      servants,
    });
    const first = pickup("first", 12, [servant]);
    const second = pickup("second", 14, [other]);
    const third = pickup("third", 16, [servant]);
    const entry = {
      ...banner,
      servants: [servant, other],
      pickups: [third, second, first],
    };
    const results = searchTimelineEntries([entry], "cu caster").results;
    expect(
      results.map(({ key, resultKey, startsAt, endsAt, servants }) => ({
        key,
        resultKey,
        startsAt,
        endsAt,
        servants,
      })),
    ).toEqual(
      [first, third].map(({ id, ...window }) => ({
        ...window,
        key: banner.key,
        resultKey: `${banner.key}:pickup:${id}`,
      })),
    );
    expect(
      results.every(
        (row) =>
          row.startsAtPrecision === "EXACT" && row.endsAtPrecision === "EXACT",
      ),
    ).toBe(true);
    expect(
      searchTimelineEntries([{ ...entry, pickups: [second] }], "cu caster")
        .results,
    ).toEqual([]);
    expect(
      searchTimelineEntries([entry], "pickup summon").results.map(
        ({ startsAt }) => startsAt,
      ),
    ).toEqual([banner.startsAt]);
  });
  it("finds a localized pickup by its English campaign title and preserved JP title", () => {
    const result = {
      ...banner,
      name: "Sigurd / Bedivere",
      alternativeNames: [
        "Saber Weekly Summoning Campaign 1",
        "セイバーピックアップ召喚",
      ],
    };
    expect(searchTimelineEntries([result], "weekly saber").results).toEqual([
      result,
    ]);
    expect(
      searchTimelineEntries([result], "セイバーピックアップ").results,
    ).toEqual([result]);
  });
  it("matches family aliases, variants and class qualifiers without renaming servants", () => {
    const altria = {
      id: 3,
      name: "Altria Pendragon (Alter)",
      className: "Saber",
    };
    const result = { ...banner, servants: [altria, ...banner.servants] };
    expect(
      searchTimelineEntries([result], "artoria alter saber").results,
    ).toEqual([result]);
    expect(servantMatchesSearch(altria, "ARTURIA")).toBe(true);
    expect(servantMatchesSearch(banner.servants[0]!, "artoria")).toBe(false);
    expect(altria.name).toBe("Altria Pendragon (Alter)");
    expect(servantMatchesSearch(altria, "artoria lancer")).toBe(false);
  });
  it("supports whole-name nicknames and partial aliases", () => {
    const caster = { id: 4, name: "Altria Caster", className: "Caster" };
    expect(servantMatchesSearch(caster, "castoria caster")).toBe(true);
    expect(servantMatchesSearch(caster, "artor")).toBe(true);
    expect(
      servantMatchesSearch(
        { id: 5, name: "Tam Lin Lancelot", className: "Lancer" },
        "melusine",
      ),
    ).toBe(true);
    expect(
      servantMatchesSearch(
        { id: 6, name: "Notaltria", className: "Saber" },
        "artoria",
      ),
    ).toBe(false);
  });
  it("does not apply servant aliases to event names or combine two servants", () => {
    expect(
      searchTimelineEntries([{ ...event, name: "Altria campaign" }], "artoria")
        .results,
    ).toEqual([]);
    const shared = {
      ...banner,
      servants: [
        { id: 3, name: "Altria Pendragon", className: "Saber" },
        ...banner.servants,
      ],
    };
    expect(searchTimelineEntries([shared], "artoria caster").results).toEqual(
      [],
    );
  });
  it("keeps configured aliases nonempty, unique and source names recognisable", () => {
    const seen = new Set<string>();
    const names = Object.values(servantNames.names).map(normaliseSearchText);
    for (const family of servantSearchAliases.families) {
      const canonical = normaliseSearchText(family.name);
      expect(names.some((name) => ` ${name} `.includes(` ${canonical} `))).toBe(
        true,
      );
      expect(family.aliases.length).toBeGreaterThan(0);
      for (const alias of family.aliases) {
        const normalised = normaliseSearchText(alias);
        expect(normalised.length).toBeGreaterThanOrEqual(2);
        expect(normalised).not.toBe(canonical);
        expect(seen.has(normalised)).toBe(false);
        seen.add(normalised);
        expect(
          servantMatchesSearch(
            { id: 0, name: family.name, className: "Saber" },
            alias,
          ),
        ).toBe(true);
      }
    }
    for (const [id, aliases] of Object.entries(servantSearchAliases.servants)) {
      expect(Number.isSafeInteger(Number(id)) && Number(id) > 0).toBe(true);
      expect(aliases.length).toBeGreaterThan(0);
      for (const alias of aliases) {
        const normalised = normaliseSearchText(alias);
        expect(normalised.length).toBeGreaterThanOrEqual(2);
        expect(seen.has(normalised)).toBe(false);
        seen.add(normalised);
      }
    }
  });
  it("normalises accents, punctuation and casing", () => {
    expect(normaliseSearchText("CÚ Chulainn (Caster)")).toBe(
      "cu chulainn caster",
    );
    expect(searchTimelineEntries([event, banner], "cu caster").results).toEqual(
      [banner],
    );
  });
  it("searches displayed event names and banner titles", () => {
    expect(searchTimelineEntries([event, banner], "sugoroku").results).toEqual([
      event,
    ]);
    expect(searchTimelineEntries([event, banner], "pickup").results).toEqual([
      banner,
    ]);
  });
  it("does not invent featured servants or mix tokens from different servants", () => {
    expect(searchTimelineEntries([event, banner], "artoria").results).toEqual(
      [],
    );
    const shared = {
      ...banner,
      servants: [
        ...banner.servants,
        { id: 2, name: "Gareth", className: "Lancer" },
      ],
    };
    expect(searchTimelineEntries([shared], "gareth caster").results).toEqual(
      [],
    );
  });
  it("bounds results, sorts chronologically and preserves the input", () => {
    const entries = Array.from({ length: 41 }, (_, index) => ({
      ...event,
      key: `event:${index}`,
      startsAt: new Date(2026, 10, 41 - index),
    }));
    const original = [...entries];
    const result = searchTimelineEntries(entries, "faerie");
    expect(result.results).toHaveLength(40);
    expect(result.hasMore).toBe(true);
    expect(result.results[0]?.key).toBe("event:40");
    expect(entries).toEqual(original);
  });
  it("does not search empty or one-character queries", () => {
    for (const query of ["", "a", "??"])
      expect(searchTimelineEntries([event], query).results).toEqual([]);
  });
});

describe("timeline-search edge cases", () => {
  it("returns empty results for too-short queries and handles open-ended pickups, alternativeNames, and pagination cap", () => {
    expect(servantMatchesSearch(banner.servants[0]!, "a")).toBe(false);
    expect(searchTimelineEntries([event], "a")).toEqual({
      results: [],
      hasMore: false,
    });

    const openPickup = searchTimelineEntries(
      [
        {
          ...banner,
          pickups: [
            {
              id: "open",
              startsAt: new Date("2026-10-12T00:00:00Z"),
              endsAt: null,
              servants: banner.servants,
            },
          ],
        },
      ],
      "chulainn",
    );
    expect(openPickup.results[0]?.endsAtPrecision).toBeNull();

    const altMatch = searchTimelineEntries(
      [{ ...event, alternativeNames: ["GUDAGUDA Special"] }],
      "gudaguda",
    );
    expect(altMatch.results).toHaveLength(1);

    const many = Array.from({ length: 45 }, (_, i) => ({
      ...event,
      key: `event:many:${i}`,
      name: `Anniversary Special ${i}`,
      startsAt: new Date(Date.UTC(2027, 6, 1 + (i % 20))),
    }));
    const capped = searchTimelineEntries(many, "anniversary");
    expect(capped.results).toHaveLength(40);
    expect(capped.hasMore).toBe(true);

    const exactCap = searchTimelineEntries(many.slice(0, 40), "anniversary");
    expect(exactCap.results).toHaveLength(40);
    expect(exactCap.hasMore).toBe(false);

    expect(searchTimelineEntries([event], "faerie nonexistent")).toEqual({
      results: [],
      hasMore: false,
    });
  });

  it("disambiguates servants with servantSearchQuery without duplicating class names", () => {
    expect(servantSearchQuery({ name: "Lancelot", className: "saber" })).toBe(
      "Lancelot Saber",
    );
    expect(
      servantSearchQuery({ name: "Lancelot", className: "berserker" }),
    ).toBe("Lancelot Berserker");
    expect(
      servantSearchQuery({
        name: "Miyu Edelfelt (Caster)",
        className: "caster",
      }),
    ).toBe("Miyu Edelfelt (Caster)");
    expect(
      servantSearchQuery({ name: "Altria Caster", className: "Caster" }),
    ).toBe("Altria Caster");
    expect(servantSearchQuery({ name: "Aoko Aozaki", className: null })).toBe(
      "Aoko Aozaki",
    );

    const saberLancelot = { id: 10, name: "Lancelot", className: "saber" };
    const berserkerLancelot = {
      id: 11,
      name: "Lancelot",
      className: "berserker",
    };
    const saberQuery = servantSearchQuery(saberLancelot);
    expect(servantMatchesSearch(saberLancelot, saberQuery)).toBe(true);
    expect(servantMatchesSearch(berserkerLancelot, saberQuery)).toBe(false);
  });

  it("deduplicates repeated Lucky Bag pools and identical Lucky Bag entries", () => {
    const aoko = {
      id: 413,
      name: "Aoko Aozaki",
      className: "foreigner",
      rarity: 5,
    };
    const luckyBagBase = {
      key: "banner:gssr-2027",
      name: "New Year 2027 Lucky Bag Summoning Campaign",
      kind: "BANNER" as const,
      status: "PROJECTED" as const,
      format: "LUCKY_BAG" as const,
      paidSqCost: 15,
      startsAt: new Date("2027-01-01T00:00:00Z"),
      endsAt: new Date("2027-01-10T23:59:59Z"),
      startsAtPrecision: "EXACT" as const,
      endsAtPrecision: "EXACT" as const,
      paidPools: [
        {
          id: "pool-1",
          label: "RED · Arts Damage #18",
          slotIndex: null,
          servantIds: [413, 300, 301],
        },
        {
          id: "pool-2",
          label: "RED · Arts Damage #18",
          slotIndex: null,
          servantIds: [413, 300, 301],
        },
      ],
      servants: [aoko],
      pickups: [
        {
          id: "pool-1",
          startsAt: new Date("2027-01-01T00:00:00Z"),
          endsAt: new Date("2027-01-10T23:59:59Z"),
          servants: [aoko],
        },
        {
          id: "pool-2",
          startsAt: new Date("2027-01-01T00:00:00Z"),
          endsAt: new Date("2027-01-10T23:59:59Z"),
          servants: [aoko],
        },
      ],
    };
    const duplicateLuckyBag = {
      ...luckyBagBase,
      key: "banner:gssr-2027-dup",
    };

    const { results } = searchTimelineEntries(
      [luckyBagBase, duplicateLuckyBag],
      "aoko",
    );
    expect(results).toHaveLength(1);
    expect(results[0]?.name).toBe("New Year 2027 Lucky Bag Summoning Campaign");
  });
});
