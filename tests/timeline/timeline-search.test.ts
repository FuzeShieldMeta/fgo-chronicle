import { describe, expect, it } from "vitest";
import {
  getServantDisplayAliases,
  matchServantSearch,
  matchTextSearch,
  normaliseSearchText,
  parseSearchQuery,
  searchMatchTier,
  searchTimelineEntries,
  servantMatchesSearch,
  servantSearchQuery,
  timelineSearchLimits,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import { communityServantSpellings } from "~/shared/community-spellings";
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
    for (const variant of servantSearchAliases.variants) {
      const canonical = normaliseSearchText(variant.name);
      expect(names.some((name) => ` ${name} `.includes(` ${canonical} `))).toBe(
        true,
      );
      expect(variant.aliases.length).toBeGreaterThan(0);
      for (const alias of variant.aliases) {
        const normalised = normaliseSearchText(alias);
        expect(normalised.length).toBeGreaterThanOrEqual(2);
        expect(normalised).not.toBe(canonical);
        expect(seen.has(normalised)).toBe(false);
        seen.add(normalised);
        expect(
          servantMatchesSearch(
            {
              id: 0,
              name: variant.name,
              className: variant.className,
              rarity: variant.rarity ?? 5,
            },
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
    for (const excluded of [
      "Battosai",
      "Shirou Emiya",
      "Shirou Kotomine",
      "Director Olga",
      "JeanNEET",
      "Meta Jeanne",
    ]) {
      expect(seen.has(normaliseSearchText(excluded))).toBe(false);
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
  it("returns all matching results sorted chronologically and preserves the input", () => {
    const entries = Array.from({ length: 41 }, (_, index) => ({
      ...event,
      key: `event:${index}`,
      startsAt: new Date(2026, 10, 41 - index),
    }));
    const original = [...entries];
    const result = searchTimelineEntries(entries, "faerie");
    expect(result.results).toHaveLength(41);
    expect(result.hasMore).toBe(false);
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
    const allMany = searchTimelineEntries(many, "anniversary");
    expect(allMany.results).toHaveLength(45);
    expect(allMany.hasMore).toBe(false);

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

  it("isolates class-specific and rarity-specific variant aliases without false matches", () => {
    const castoriaCaster = {
      id: 284,
      name: "Altria Caster",
      className: "caster",
      rarity: 5,
    };
    const castoriaBerserker = {
      id: 386,
      name: "Altria Caster",
      className: "berserker",
      rarity: 5,
    };
    expect(servantMatchesSearch(castoriaBerserker, "bakatoria")).toBe(true);
    expect(servantMatchesSearch(castoriaBerserker, "zerktoria")).toBe(true);
    expect(servantMatchesSearch(castoriaBerserker, "zerctoria")).toBe(true);
    expect(servantMatchesSearch(castoriaCaster, "bakatoria")).toBe(false);
    expect(servantMatchesSearch(castoriaCaster, "zerktoria")).toBe(false);
    expect(servantMatchesSearch(castoriaCaster, "zerctoria")).toBe(false);
    expect(servantMatchesSearch(castoriaCaster, "castoria")).toBe(true);
    expect(servantMatchesSearch(castoriaBerserker, "castoria")).toBe(true);

    const medbSaber = {
      id: 218,
      name: "Queen Medb",
      className: "saber",
      rarity: 4,
    };
    const medbRider = {
      id: 99,
      name: "Queen Medb",
      className: "rider",
      rarity: 5,
    };
    const knocknarea = {
      id: 391,
      name: "Cnoc na Riabh Yaraan-doo",
      className: "foreigner",
      rarity: 4,
    };
    expect(servantMatchesSearch(medbSaber, "summer medb")).toBe(true);
    expect(servantMatchesSearch(medbRider, "summer medb")).toBe(false);
    expect(servantMatchesSearch(knocknarea, "summer medb")).toBe(false);
    expect(servantMatchesSearch(knocknarea, "knocknarea")).toBe(true);

    const cuCaster = {
      id: 38,
      name: "Cú Chulainn",
      className: "caster",
      rarity: 3,
    };
    const cuLancer = {
      id: 17,
      name: "Cú Chulainn",
      className: "lancer",
      rarity: 3,
    };
    const cuProto = {
      id: 20,
      name: "Cú Chulainn (Prototype)",
      className: "lancer",
      rarity: 3,
    };
    const cuAlter = {
      id: 98,
      name: "Cú Chulainn (Alter)",
      className: "berserker",
      rarity: 5,
    };
    expect(servantMatchesSearch(cuCaster, "cascu")).toBe(true);
    expect(servantMatchesSearch(cuLancer, "cascu")).toBe(false);
    expect(servantMatchesSearch(cuProto, "cascu")).toBe(false);
    expect(servantMatchesSearch(cuAlter, "cascu")).toBe(false);

    const bbFiveStar = {
      id: 220,
      name: "BB",
      className: "moonCancer",
      rarity: 5,
    };
    const bbFourStar = {
      id: 166,
      name: "BB",
      className: "moonCancer",
      rarity: 4,
    };
    const bbUnknownRarity = {
      id: 166,
      name: "BB",
      className: "moonCancer",
    };
    expect(servantMatchesSearch(bbFiveStar, "summer bb")).toBe(true);
    expect(servantMatchesSearch(bbFourStar, "summer bb")).toBe(false);
    expect(servantMatchesSearch(bbUnknownRarity, "summer bb")).toBe(false);

    const variantChecks: Array<{
      query: string;
      match: { name: string; className: string; rarity?: number };
      nonMatch: { name: string; className: string; rarity?: number };
    }> = [
      {
        query: "speresh",
        match: { name: "Ereshkigal", className: "beastEresh" },
        nonMatch: { name: "Ereshkigal", className: "lancer" },
      },
      {
        query: "summer ibuki",
        match: { name: "Ibuki-Douji", className: "berserker" },
        nonMatch: { name: "Ibuki-Douji", className: "saber" },
      },
      {
        query: "summer skadi",
        match: { name: "Scáthach-Skadi", className: "ruler" },
        nonMatch: { name: "Scáthach-Skadi", className: "caster" },
      },
      {
        query: "summer tiamat",
        match: { name: "Larva/Tiamat", className: "archer" },
        nonMatch: { name: "Larva/Tiamat", className: "alterEgo" },
      },
      {
        query: "salter",
        match: { name: "Altria Pendragon (Alter)", className: "saber" },
        nonMatch: { name: "Altria Pendragon (Alter)", className: "lancer" },
      },
      {
        query: "lalter",
        match: { name: "Altria Pendragon (Alter)", className: "lancer" },
        nonMatch: { name: "Altria Pendragon (Alter)", className: "saber" },
      },
      {
        query: "maid alter",
        match: { name: "Altria Pendragon (Alter)", className: "rider" },
        nonMatch: { name: "Altria Pendragon (Alter)", className: "saber" },
      },
      {
        query: "squirtoria",
        match: { name: "Altria Pendragon", className: "archer" },
        nonMatch: { name: "Altria Pendragon", className: "saber" },
      },
      {
        query: "lartoria",
        match: { name: "Altria Pendragon", className: "lancer" },
        nonMatch: { name: "Altria Pendragon", className: "saber" },
      },
      {
        query: "bunnytoria",
        match: { name: "Altria Pendragon", className: "ruler" },
        nonMatch: { name: "Altria Pendragon", className: "saber" },
      },
      {
        query: "void shiki",
        match: { name: "Ryougi Shiki", className: "saber" },
        nonMatch: { name: "Ryougi Shiki", className: "assassin" },
      },
      {
        query: "maou nobu",
        match: { name: "Oda Nobunaga", className: "avenger" },
        nonMatch: { name: "Oda Nobunaga", className: "archer" },
      },
      {
        query: "casgil",
        match: { name: "Gilgamesh", className: "caster" },
        nonMatch: { name: "Gilgamesh", className: "archer" },
      },
    ];

    for (const check of variantChecks) {
      expect(servantMatchesSearch({ id: 1, ...check.match }, check.query)).toBe(
        true,
      );
      expect(
        servantMatchesSearch({ id: 2, ...check.nonMatch }, check.query),
      ).toBe(false);
    }
  });

  it("matches punctuation-heavy, Unicode, and expanded community aliases", () => {
    const cases: Array<[string, string]> = [
      ["Mysterious Executor C.I.E.L", "ciel"],
      ["Kukulcan", "kukulkan"],
      ["Ptolemaîos", "ptolemy"],
      ["Kōnstantînos XI", "constantine"],
      ["Hephaistíon", "hephaestion"],
      ["Aśvatthāman", "ashwatthama"],
      ["Aŋra Mainiiu", "angra mainyu"],
      ["Aŋra Mainiiu", "angra"],
      ["Mysterious Alter Ego Λ", "summer melt"],
      ["Mysterious Alter Ego Λ", "lambda"],
      ["Zhuge Liang (Lord El-Melloi II)", "waver"],
      ["Jeanne d'Arc (Alter)", "jalter"],
      ["Archetype: Earth", "arcueid"],
      ["Aesc the Rain Witch", "tonelico"],
      ['"First Hassan"', "gramps"],
      ["Oberon", "mothman"],
      ["U-Olga Marie", "olga"],
      ["Jade Rabbit", "summer shiki"],
      ["Attila the San(ta)", "altera the san(ta)"],
      ["Attila the San(ta)", "santa altera"],
      ["Attila the San(ta)", "altera santa"],
      ["Brynhild", "brynhildr"],
      ["Brynhild", "bryn"],
      ["Brynhild (Berserker)", "brynhildr"],
      ["Brynhild (Berserker)", "bryn"],
      ["Hai Bà Trưng", "trung sisters"],
      ["Urðr", "urdr"],
      ["Urðr", "urd"],
      ["Abigail Williams", "abby"],
      ["Atalante", "atalanta"],
      ["Atalante", "nyanta"],
      ["Atalante (Alter)", "nyalter"],
      ["Arthur Pendragon (Prototype)", "proto arthur"],
      ["Cú Chulainn (Prototype)", "proto cu"],
      ["Hassan of the Hundred Personas", "hundred faces"],
    ];

    for (const [name, query] of cases) {
      expect(
        servantMatchesSearch({ id: 1, name, className: "saber" }, query),
      ).toBe(true);
    }
  });

  it("resolves display aliases prioritising variant aliases and excluding partial-word families", () => {
    expect(
      getServantDisplayAliases({
        id: 386,
        name: "Altria Caster",
        className: "Berserker",
        rarity: 5,
      }),
    ).toEqual([
      "Bakatoria",
      "Berserktoria",
      "Zerktoria",
      "Zerctoria",
      "Summer Castoria",
      "Castoria",
    ]);

    expect(
      getServantDisplayAliases({
        id: 2,
        name: "Altria Pendragon",
        className: "Saber",
        rarity: 5,
      }),
    ).toEqual([]);

    expect(
      getServantDisplayAliases({
        id: 1,
        name: "U-Olga Marie",
        className: "UnBeast",
        rarity: 5,
      }),
    ).toEqual(["Olga", "Olga Marie"]);

    expect(
      getServantDisplayAliases({
        id: 316,
        name: "Oberon",
        className: "Pretender",
        rarity: 5,
      }),
    ).toEqual(["Mothman"]);

    expect(
      getServantDisplayAliases({
        id: 229,
        name: "Qin Shi Huang",
        className: "Ruler",
        rarity: 5,
      }),
    ).toEqual(["QSH"]);

    expect(
      getServantDisplayAliases({
        id: 166,
        name: "BB",
        className: "Moon Cancer",
        rarity: 4,
      }),
    ).toEqual([]);

    expect(
      getServantDisplayAliases({
        id: 220,
        name: "BB",
        className: "Moon Cancer",
        rarity: 5,
      }),
    ).toEqual(["Summer BB"]);
  });

  it("guarantees every visual community spelling in communityServantSpellings is searchable", () => {
    for (const { official, community } of communityServantSpellings) {
      expect(
        servantMatchesSearch(
          { id: 0, name: official, className: "Saber" },
          community,
        ),
      ).toBe(true);
      expect(
        servantMatchesSearch(
          { id: 0, name: official, className: "Saber" },
          official,
        ),
      ).toBe(true);
    }
  });

  it("collapses dotted acronyms, intra-word apostrophes, and hyphenated compounds without false positives", () => {
    expect(normaliseSearchText("Mysterious Executor C.I.E.L")).toBe(
      "mysterious executor ciel",
    );
    expect(normaliseSearchText("c.i.e.l")).toBe("ciel");
    expect(normaliseSearchText("c.i.e")).toBe("cie");
    expect(normaliseSearchText("B.B.")).toBe("bb");
    expect(normaliseSearchText("M.H.X.A")).toBe("mhxa");
    expect(normaliseSearchText("Dr. Jekyll")).toBe("dr jekyll");
    expect(normaliseSearchText("Lostbelt No.7")).toBe("lostbelt no 7");
    expect(normaliseSearchText("Chevalier d'Eon")).toBe("chevalier deon");
    expect(normaliseSearchText("Jeanne d'Arc")).toBe("jeanne darc");
    expect(normaliseSearchText("Sodom's Beast/Draco")).toBe(
      "sodoms beast draco",
    );

    const ciel = {
      id: 416,
      name: "Mysterious Executor C.I.E.L",
      className: "Moon Cancer",
      rarity: 5,
    };
    const deon = {
      id: 10,
      name: "Chevalier d'Eon",
      className: "Saber",
      rarity: 4,
    };
    const donQuixote = {
      id: 345,
      name: "Don Quixote",
      className: "Lancer",
      rarity: 4,
    };
    const nero = {
      id: 5,
      name: "Nero Claudius",
      className: "Saber",
      rarity: 4,
    };
    const bb = { id: 166, name: "BB", className: "Moon Cancer", rarity: 4 };
    const bbSummer = {
      id: 220,
      name: "BB (Summer)",
      className: "Moon Cancer",
      rarity: 5,
    };
    const bbDubai = {
      id: 417,
      name: "BB Dubai",
      className: "Moon Cancer",
      rarity: 5,
    };
    const babbage = {
      id: 80,
      name: "Charles Babbage",
      className: "Caster",
      rarity: 3,
    };
    const abigail = {
      id: 195,
      name: "Abigail Williams",
      className: "Foreigner",
      rarity: 5,
    };
    const jeanne = {
      id: 59,
      name: "Jeanne d'Arc",
      className: "Ruler",
      rarity: 5,
    };
    const archetype = {
      id: 351,
      name: "Archetype: Earth",
      className: "Moon Cancer",
      rarity: 5,
    };
    const uOlga = {
      id: 444,
      name: "U-Olga Marie",
      className: "UnBeast",
      rarity: 5,
    };
    const mhx = {
      id: 86,
      name: "Mysterious Heroine X",
      className: "Assassin",
      rarity: 5,
    };
    const mhxx = {
      id: 224,
      name: "Mysterious Heroine XX",
      className: "Foreigner",
      rarity: 4,
    };
    const alexander = {
      id: 26,
      name: "Alexander",
      className: "Rider",
      rarity: 3,
    };
    const altriaCaster = {
      id: 284,
      name: "Altria Caster",
      className: "Caster",
      rarity: 5,
    };
    const altriaLancer = {
      id: 119,
      name: "Altria Pendragon (Lancer)",
      className: "Lancer",
      rarity: 5,
    };

    // Dotted acronyms: c.i.e.l / c.i.e / ciel
    expect(matchServantSearch(ciel, "c.i.e.l")).toBe(searchMatchTier.exact);
    expect(matchServantSearch(ciel, "ciel")).toBe(searchMatchTier.exact);
    expect(matchServantSearch(ciel, "c.i.e")).toBe(searchMatchTier.prefix);
    expect(servantMatchesSearch(deon, "c.i.e.l")).toBe(false);
    expect(servantMatchesSearch(donQuixote, "c.i.e.l")).toBe(false);
    expect(servantMatchesSearch(nero, "c.i.e.l")).toBe(false);

    // Dotted 2-char acronym: b.b. / bb
    expect(matchServantSearch(bb, "b.b.")).toBe(searchMatchTier.exact);
    expect(matchServantSearch(bbSummer, "b.b.")).toBe(
      searchMatchTier.wholeWord,
    );
    expect(matchServantSearch(bbDubai, "bb")).toBe(searchMatchTier.wholeWord);
    expect(servantMatchesSearch(babbage, "b.b.")).toBe(false);
    expect(servantMatchesSearch(babbage, "bb")).toBe(false);
    expect(servantMatchesSearch(abigail, "b.b.")).toBe(false);

    // Intra-word apostrophes
    expect(servantMatchesSearch(deon, "d'eon")).toBe(true);
    expect(servantMatchesSearch(deon, "deon")).toBe(true);
    expect(servantMatchesSearch(jeanne, "d'arc")).toBe(true);
    expect(servantMatchesSearch(jeanne, "darc")).toBe(true);
    expect(servantMatchesSearch(archetype, "d'arc")).toBe(false);

    // Hyphenated compounds
    expect(servantMatchesSearch(uOlga, "u-olga")).toBe(true);
    expect(servantMatchesSearch(uOlga, "u olga")).toBe(true);
    expect(servantMatchesSearch(uOlga, "uolga")).toBe(true);

    // Length-aware 1-char trailing vs non-final tokens
    expect(servantMatchesSearch(mhx, "heroine x")).toBe(true);
    expect(servantMatchesSearch(mhxx, "heroine x")).toBe(true);
    expect(servantMatchesSearch(alexander, "heroine x")).toBe(false);
    expect(servantMatchesSearch(donQuixote, "heroine x")).toBe(false);
    expect(servantMatchesSearch(ciel, "heroine x")).toBe(false);

    expect(servantMatchesSearch(altriaCaster, "artoria c")).toBe(true);
    expect(servantMatchesSearch(altriaLancer, "artoria c")).toBe(false);

    // Non-final 1-char token exact whole-word match & out-of-order titles
    expect(
      matchTextSearch(
        "Ordeal Call I Clear Support Campaign",
        "ordeal call i clear",
      ),
    ).toBe(searchMatchTier.wholeWord);
    expect(
      matchTextSearch(
        "Ordeal Call II Clear Support Campaign",
        "ordeal call i clear",
      ),
    ).toBe(searchMatchTier.none);
    expect(
      matchTextSearch(
        "Ordeal Call IV Clear Support Campaign",
        "ordeal call i clear",
      ),
    ).toBe(searchMatchTier.none);
    expect(matchTextSearch("New Year Campaign 2027", "2027 new year")).toBe(
      searchMatchTier.wholeWord,
    );

    // Relevance tier ordering: Ordeal Call I ranks ahead of Ordeal Call II
    expect(matchTextSearch("Ordeal Call I", "ordeal call i")).toBeLessThan(
      matchTextSearch("Ordeal Call II", "ordeal call i"),
    );

    // Explicit inPageMinimumQueryCharacters support for in-page filters
    expect(
      parseSearchQuery("b", {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      })?.tokens,
    ).toEqual(["b"]);
    expect(parseSearchQuery("b")).toBeNull();
  });
});
