import { describe, expect, it, vi } from "vitest";
import {
  numberedBannerOccurrences,
  preferEnglishCampaignName,
  publicBannerLabel,
  verifiedBannerCampaign,
  weeklyJpCampaignLabel,
} from "~/server/services/banner-campaign";
import { timelineRouter } from "~/server/api/routers/timeline";
const binding = {
  sourceKey: "binding",
  campaignKey: "campaign",
  sourceUrl: "https://example.test/source",
  articleContentHash: "registered",
};
const base = {
  family: { id: "family" },
  sourceRegion: "JP_PROJECTED",
  sourceUrl: binding.sourceUrl,
  startsAtPrecision: "DATE_ONLY" as const,
  endsAtPrecision: "DATE_ONLY" as const,
  endsAt: new Date("2026-11-10"),
  _count: { summonLineups: 0 },
  sourceIdentities: [binding],
  sourcePublication: {
    sourceKey: "binding",
    articleContentHash: "accepted",
    ownedFields: ["ROSTER"],
  },
};
describe("source-backed grouping without inferred format", () => {
  it.each(["JP_PROJECTED", "NA"])(
    "does not couple accepted membership to field ownership or clock precision in %s",
    (sourceRegion) => {
      expect(verifiedBannerCampaign({ ...base, sourceRegion })).toBe(
        "campaign",
      );
      expect(
        verifiedBannerCampaign({
          ...base,
          sourceRegion,
          sourcePublication: null,
        }),
      ).toBe("campaign");
      expect(
        verifiedBannerCampaign({
          ...base,
          sourceRegion,
          sourcePublication: { ...base.sourcePublication, sourceKey: "other" },
        }),
      ).toBeNull();
    },
  );
  it.each([
    "Moon Festival Banner 1",
    "Moon Festival Summoning Campaign",
    "Moon Festival 有償限定召喚",
    "Moon Festival Paid Banner 1",
  ])("does not infer compatible membership from %s", async (name) => {
    const row = {
      ...base,
      id: "legacy",
      name,
      sourceIdentities: [],
      sourcePublication: null,
      startsAt: new Date("2026-11-02"),
      status: "PROJECTED",
      updatedAt: new Date(),
      featured: [],
    };
    const database = {
      event: { findMany: vi.fn().mockResolvedValue([]) },
      banner: { findMany: vi.fn().mockResolvedValue([row]) },
    };
    const caller = timelineRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    const rows = await caller.list({
      from: new Date("2026-11-02"),
      to: new Date("2026-11-03"),
    });
    expect(rows[0]).toMatchObject({ campaignKey: null });
    expect(database.banner.findMany).toHaveBeenCalledTimes(
      name === "Moon Festival Banner 1" ? 2 : 1,
    );
  });
});

it("expands a numbered series across windows and uses its one accepted campaign key", async () => {
  const first = {
    ...base,
    id: "first",
    name: "Moon Festival Rerun Banner 1",
    startsAt: new Date("2026-11-02"),
    status: "PROJECTED",
    updatedAt: new Date(),
    featured: [],
    sourceIdentities: [],
    sourcePublication: null,
  };
  const second = {
    ...first,
    ...base,
    id: "second",
    name: "Moon Festival Rerun Banner 2",
    startsAt: new Date("2026-11-05"),
    sourceIdentities: [{ ...binding, campaign: { name: "月の祭り" } }],
  };
  const database = {
    event: { findMany: vi.fn().mockResolvedValue([]) },
    banner: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([first])
        .mockResolvedValueOnce([first, second]),
    },
  };
  const rows = await timelineRouter
    .createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    })
    .list({ from: new Date("2026-11-02"), to: new Date("2026-11-03") });
  expect(rows).toMatchObject([
    {
      id: "first",
      campaignKey: "campaign",
      campaignName: "Moon Festival Rerun",
    },
    {
      id: "second",
      campaignKey: "campaign",
      campaignName: "Moon Festival Rerun",
    },
  ]);
  expect(
    rows.map(({ startsAt }) => startsAt.toISOString().slice(0, 10)),
  ).toEqual(["2026-11-02", "2026-11-05"]);
  const aggregate = {
    ...second,
    id: "aggregate",
    name: "Moon Festival Summoning Campaign",
    sourceIdentities: [{ ...second.sourceIdentities[0]!, aggregate: true }],
  };
  database.banner.findMany
    .mockResolvedValueOnce([first])
    .mockResolvedValueOnce([first, second, aggregate]);
  const withAggregate = await timelineRouter
    .createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    })
    .list({ from: new Date("2026-11-02"), to: new Date("2026-11-03") });
  expect(
    new Set(
      withAggregate.map(({ kind, ...entry }) =>
        kind === "BANNER" && "campaignName" in entry
          ? entry.campaignName
          : null,
      ),
    ),
  ).toEqual(new Set(["Moon Festival Summoning Campaign"]));
});

it("keeps disjoint occurrences, editions, and competing accepted campaigns separate", () => {
  const member = (
    id: string,
    number: number,
    startsAt: string,
    endsAt: string,
    suffix = "",
  ) => ({
    ...base,
    id,
    name: `Moon Festival Banner ${number}${suffix}`,
    status: "PROJECTED",
    startsAt: new Date(startsAt),
    endsAt: new Date(endsAt),
  });
  const a = member("a", 1, "2026-11-02", "2026-11-10");
  const b = member("b", 2, "2026-11-05", "2026-11-10");
  const c = member("c", 2, "2026-12-12", "2026-12-18");
  const d = member("d", 3, "2026-11-05", "2026-11-10", " (EN)");
  expect([
    ...numberedBannerOccurrences([a, b, c, d], new Map()).keys(),
  ]).toEqual(["a", "b"]);
  expect(
    numberedBannerOccurrences(
      [a, b],
      new Map([
        ["a", "first"],
        ["b", "second"],
      ]),
    ).size,
  ).toBe(0);
  expect(
    preferEnglishCampaignName(
      "【期間限定】セイバーピックアップ1召喚",
      "Saber Weekly Summoning Campaign 1",
    ),
  ).toBe("Saber Weekly Summoning Campaign 1");
});

it("labels known weekly formats using the shared catalogue class names", () => {
  expect(
    weeklyJpCampaignLabel(
      "【期間限定】「【週替り】セイバーピックアップ２召喚」！",
    ),
  ).toBe("Saber Weekly Summoning Campaign 2");
  expect(
    weeklyJpCampaignLabel(
      "【期間限定】「【週替り】プリテンダー＆ビーストピックアップ召喚」！",
    ),
  ).toBe("Pretender & Beast Weekly Summoning Campaign");
  const different = "【期間限定】「【週替り】エクストラピックアップ召喚」！";
  expect(weeklyJpCampaignLabel(different)).toBe(different);
});

it("uses the English roster for projected JP labels, including unknown rarity", () => {
  const source = {
    name: "セイバーピックアップ召喚",
    status: "PROJECTED",
    sourceRegion: "JP_PROJECTED",
    sourceUrl: "https://news.fate-go.jp/2025/saber_pu/",
  };
  const roster = [
    { name: "Bedivere", rarity: null },
    { name: "Sigurd", rarity: 5 },
  ];
  expect(publicBannerLabel(source, roster)).toBe("Sigurd / Bedivere");
  expect(publicBannerLabel({ ...source, status: "CURATED" }, roster)).toBe(
    source.name,
  );
  expect(
    publicBannerLabel(source, [{ name: "ベディヴィエール", rarity: 3 }]),
  ).toBe(source.name);
});

it("shifts projected JP years, preserves English prefixes, and translates Grand Duel templates in publicBannerLabel", () => {
  const base = {
    status: "PROJECTED",
    sourceRegion: "JP_PROJECTED",
    sourceUrl: "https://news.fate-go.jp/2025/aoko_pu/",
    startsAt: new Date("2027-01-04T00:00:00Z"),
    sourceStartsAt: new Date("2025-01-01T00:00:00Z"),
  };
  const aokoRoster = [
    { name: "Mysterious Heroine XX", rarity: 4 },
    { name: "Aozaki Aoko", rarity: 5 },
  ];

  expect(
    publicBannerLabel(
      { ...base, name: "New Year Campaign 2025: Aozaki Aoko" },
      aokoRoster,
    ),
  ).toBe("New Year Campaign 2027: Aozaki Aoko");

  expect(
    publicBannerLabel(
      {
        ...base,
        name: "Foreigner Weekly Summoning Campaign: 蒼崎青子 / 謎のヒロインXX",
      },
      aokoRoster,
    ),
  ).toBe(
    "Foreigner Weekly Summoning Campaign: Aozaki Aoko / Mysterious Heroine XX",
  );

  expect(
    publicBannerLabel(
      {
        ...base,
        name: "【追記・更新】【期間限定】『「冠位戴冠戦：Extra」ピックアップ召喚』！: 蒼崎青子 / 謎のヒロインXX",
      },
      aokoRoster,
    ),
  ).toBe(
    "Grand Duel: Extra Pickup Summon: Aozaki Aoko / Mysterious Heroine XX",
  );

  expect(
    publicBannerLabel(
      {
        ...base,
        name: "期間限定ピックアップ召喚",
        campaignName: "New Year Campaign 2025",
      },
      aokoRoster,
    ),
  ).toBe("New Year Campaign 2027: Aozaki Aoko / Mysterious Heroine XX");
});
