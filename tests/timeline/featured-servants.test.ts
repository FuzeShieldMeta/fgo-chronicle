import { describe, expect, it } from "vitest";

import {
  atlasAcademyServantUrl,
  compareServantsByDisplayName,
  emptyServantRosterFilters,
  fitServantThumbnailGrid,
  fitServantThumbnails,
  fitStackedServantGrid,
  hasServantRosterFilters,
  normaliseServantClassName,
  servantAtlasUrl,
  servantMatchesRosterFilters,
  sortBannerFeaturedTargets,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";

const castoria: FeaturedServant = {
  id: 284,
  name: "Altria Caster",
  rarity: 5,
  className: "caster",
  atlasNaAvailable: true,
};

const oberon: FeaturedServant = {
  id: 316,
  name: "Oberon",
  rarity: 5,
  className: "pretender",
  atlasNaAvailable: false,
};

const lowRarity: FeaturedServant = {
  id: 10,
  name: "Cú Chulainn",
  rarity: 3,
  className: "lancer",
  atlasNaAvailable: true,
};

const unknownRarity: FeaturedServant = {
  id: 5,
  name: "Mystery Servant",
  rarity: null,
};

describe("featured-servants helpers", () => {
  it("normalises servant class names and handles empty/nullish inputs", () => {
    expect(normaliseServantClassName(null)).toBe("");
    expect(normaliseServantClassName(undefined)).toBe("");
    expect(normaliseServantClassName("   ")).toBe("");
    expect(normaliseServantClassName("caster")).toBe("Caster");
    expect(normaliseServantClassName("alterEgo")).toBe("Alter Ego");
  });

  it("detects active roster filters and matches by name, alias, class, and rarity", () => {
    expect(hasServantRosterFilters(emptyServantRosterFilters)).toBe(false);
    expect(
      hasServantRosterFilters({ ...emptyServantRosterFilters, query: "   " }),
    ).toBe(false);
    expect(
      hasServantRosterFilters({ ...emptyServantRosterFilters, query: "cast" }),
    ).toBe(true);
    expect(
      hasServantRosterFilters({
        ...emptyServantRosterFilters,
        className: "Caster",
      }),
    ).toBe(true);
    expect(
      hasServantRosterFilters({ ...emptyServantRosterFilters, rarity: "5" }),
    ).toBe(true);

    expect(
      servantMatchesRosterFilters(castoria, {
        query: "castoria",
        className: "Caster",
        rarity: "5",
      }),
    ).toBe(true);
    expect(
      servantMatchesRosterFilters(lowRarity, {
        query: "cu chulainn",
        className: "Lancer",
        rarity: "3",
      }),
    ).toBe(true);
    expect(
      servantMatchesRosterFilters(castoria, {
        query: "",
        className: "Saber",
        rarity: "",
      }),
    ).toBe(false);
    expect(
      servantMatchesRosterFilters(unknownRarity, {
        query: "",
        className: "Unknown class",
        rarity: "",
      }),
    ).toBe(true);
  });

  it("builds NA vs JP Atlas Academy URLs and sorts by rarity desc then ID asc", () => {
    expect(atlasAcademyServantUrl(284, true)).toBe(
      "https://apps.atlasacademy.io/db/NA/servant/284",
    );
    expect(atlasAcademyServantUrl(316, false)).toBe(
      "https://apps.atlasacademy.io/db/JP/servant/316",
    );
    expect(atlasAcademyServantUrl(99, null)).toBe(
      "https://apps.atlasacademy.io/db/JP/servant/99",
    );
    expect(atlasAcademyServantUrl(99, undefined)).toBe(
      "https://apps.atlasacademy.io/db/JP/servant/99",
    );
    expect(servantAtlasUrl(castoria)).toBe(
      "https://apps.atlasacademy.io/db/NA/servant/284/skill-1",
    );
    expect(servantAtlasUrl(oberon)).toBe(
      "https://apps.atlasacademy.io/db/JP/servant/316/skill-1",
    );
    expect(servantAtlasUrl({ id: 99, atlasNaAvailable: null })).toBe(
      "https://apps.atlasacademy.io/db/JP/servant/99/skill-1",
    );

    const sorted = sortFeaturedServants([
      unknownRarity,
      oberon,
      lowRarity,
      castoria,
    ]);
    expect(sorted.map((s) => s.id)).toEqual([284, 316, 10, 5]);
  });

  it("sorts banner featured targets by rarity desc, solo rate-up first, then servant ID asc", () => {
    const targets = [
      { soloRateUp: false, servant: { id: 316, rarity: 5 } },
      { soloRateUp: true, servant: { id: 10, rarity: 3 } },
      { soloRateUp: true, servant: { id: 284, rarity: 5 } },
      { soloRateUp: false, servant: { id: 150, rarity: 5 } },
      { soloRateUp: false, servant: { id: 5, rarity: null } },
    ];
    expect(sortBannerFeaturedTargets(targets).map((t) => t.servant.id)).toEqual(
      [284, 150, 316, 10, 5],
    );
  });

  it("compares servants by formatted display name with deterministic ID tie-breaker", () => {
    const altria = { id: 2, name: "Altria Pendragon" };
    const astolfo = { id: 94, name: "Astolfo" };
    const dupA = { id: 20, name: "Nero Claudius" };
    const dupB = { id: 5, name: "Nero Claudius" };

    expect(compareServantsByDisplayName(altria, astolfo)).toBeLessThan(0);
    expect(
      compareServantsByDisplayName(altria, astolfo, (name) =>
        name.replace("Altria", "Artoria"),
      ),
    ).toBeLessThan(0);
    expect(compareServantsByDisplayName(dupA, dupB)).toBeGreaterThan(0);
  });
});

describe("thumbnail fitting math", () => {
  it("fits single-row thumbnails with overflow width accounted for", () => {
    expect(
      fitServantThumbnails({
        count: 4,
        freeWidth: 0,
        size: 32,
        gap: 4,
        overflowWidth: 28,
      }),
    ).toBe(0);
    expect(
      fitServantThumbnails({
        count: 4,
        freeWidth: Number.POSITIVE_INFINITY,
        size: 32,
        gap: 4,
        overflowWidth: 28,
      }),
    ).toBe(0);
    // 4 * 32 + 3 * 4 = 140 fits all 4
    expect(
      fitServantThumbnails({
        count: 4,
        freeWidth: 140,
        size: 32,
        gap: 4,
        overflowWidth: 28,
      }),
    ).toBe(4);
    // 139 cannot fit 4; 2 * 32 + 4 + 4 + 28 = 100 <= 139, 3 * 32 + 8 + 4 + 28 = 136 <= 139
    expect(
      fitServantThumbnails({
        count: 4,
        freeWidth: 139,
        size: 32,
        gap: 4,
        overflowWidth: 28,
      }),
    ).toBe(3);
  });

  it("fits multi-row thumbnail grids and rejects degenerate dimensions", () => {
    const empty = { count: 0, size: 0, columns: 0, rows: 0, width: 0 };
    expect(
      fitServantThumbnailGrid({
        count: 0,
        freeWidth: 200,
        availableHeight: 80,
        minSize: 20,
        maxSize: 40,
        gap: 4,
        overflowWidth: 24,
      }),
    ).toEqual(empty);
    expect(
      fitServantThumbnailGrid({
        count: 5,
        freeWidth: 200,
        availableHeight: 15,
        minSize: 20,
        maxSize: 40,
        gap: 4,
        overflowWidth: 24,
      }),
    ).toEqual(empty);

    const allFit = fitServantThumbnailGrid({
      count: 6,
      freeWidth: 150,
      availableHeight: 84,
      minSize: 20,
      maxSize: 40,
      gap: 4,
      overflowWidth: 24,
    });
    expect(allFit.count).toBe(6);
    expect(allFit.size).toBeGreaterThanOrEqual(20);
    expect(allFit.width).toBeLessThanOrEqual(150);

    const truncated = fitServantThumbnailGrid({
      count: 50,
      freeWidth: 150,
      availableHeight: 84,
      minSize: 20,
      claritySize: 24,
      maxSize: 40,
      gap: 4,
      overflowWidth: 24,
    });
    expect(truncated.count).toBeGreaterThan(0);
    expect(truncated.count).toBeLessThan(50);
    expect(truncated.width).toBeLessThanOrEqual(150);
  });

  it("fits stacked uniform portrait grids with square overflow tile", () => {
    expect(
      fitStackedServantGrid({
        count: 5,
        innerWidth: 10,
        availableGridHeight: 80,
        maxSize: 40,
        minSize: 20,
        gap: 4,
      }).visibleCount,
    ).toBe(0);

    const fitsAll = fitStackedServantGrid({
      count: 6,
      innerWidth: 180,
      availableGridHeight: 88,
      maxSize: 40,
      minSize: 20,
      gap: 4,
    });
    expect(fitsAll).toEqual({
      visibleCount: 6,
      overflowCount: 0,
      columns: 4,
      rows: 2,
      size: 40,
      width: 4 * 40 + 3 * 4,
    });

    const withOverflow = fitStackedServantGrid({
      count: 20,
      innerWidth: 180,
      availableGridHeight: 88,
      maxSize: 40,
      minSize: 20,
      gap: 4,
    });
    // capacity = 4 cols * 2 rows = 8 -> 7 visible + 13 overflow
    expect(withOverflow.visibleCount).toBe(7);
    expect(withOverflow.overflowCount).toBe(13);
    expect(withOverflow.columns).toBe(4);
    expect(withOverflow.rows).toBe(2);
  });
});
