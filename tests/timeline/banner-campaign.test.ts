import { existsSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { verifiedBannerCampaign } from "~/server/services/banner-campaign";
import {
  groupTimelineCampaigns,
  campaignContainsEntry,
  pickupPlanningDay,
  type CampaignPickup,
} from "~/app/timeline/_lib/banner-campaign";
import { timelineRouter } from "~/server/api/routers/timeline";
const url = "https://webview.fate-go.us/2026/1107_test_pu/";
const evidence = {
  startsAtPrecision: "EXACT" as const,
  endsAtPrecision: "EXACT" as const,
  endsAt: new Date("2026-12-01"),
  family: { id: "family" },
  sourceRegion: "NA",
  sourceUrl: url,
  sourcePublication: {
    sourceKey: "source",
    ownedFields: ["NAME", "SOURCE", "TIMING", "ROSTER"],
    articleContentHash: "hash",
  },
  sourceIdentities: [
    { sourceKey: "source", sourceUrl: url, articleContentHash: "hash" },
  ],
  _count: { summonLineups: 0 },
};
function raw(id: string, start = "2026-11-07T12:00Z") {
  return {
    ...evidence,
    id,
    name: `Campaign: ${id}`,
    startsAt: new Date(start),
    endsAt: new Date("2026-12-01T03:59Z"),
    startsAtPrecision: "EXACT" as const,
    endsAtPrecision: "EXACT" as const,
    status: "OFFICIAL" as const,
    updatedAt: new Date("2026-11-11"),
    dateOverlay: null,
    family: {
      id: "family",
      name: "原文",
      curation: null,
      artworkUrl: null,
      artworkSourceUrl: null,
      artworkAlt: null,
      artworkReviewedAt: null,
    },
    featured: [
      {
        servant: {
          id: id === "later" ? 2 : 1,
          name: id === "later" ? "Later" : "Same",
          rarity: 5,
          className: "Caster",
          faceId: null,
          thumbnailPath: null,
          atlasNaAvailable: true,
        },
      },
    ],
  };
}
function pickup(id: string, start?: string): CampaignPickup {
  const row = raw(id, start);
  return {
    id,
    key: `banner:${id}`,
    name: row.name,
    kind: "BANNER",
    category: "SUMMONING_CAMPAIGN",
    confidence: null,
    family: row.family,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    startsAtPrecision: row.startsAtPrecision,
    endsAtPrecision: row.endsAtPrecision,
    status: row.status,
    sourceRegion: row.sourceRegion,
    sourceUrl: row.sourceUrl,
    updatedAt: row.updatedAt,
    campaignKey: verifiedBannerCampaign(evidence),
    campaignName: null,
    featuredServants: row.featured.map((x) => x.servant),
  };
}
describe("source-backed campaign membership", () => {
  it("requires matching accepted source, complete ownership, family and supported pickup format", () => {
    expect(verifiedBannerCampaign(evidence)).toBeTruthy();
    const rejected = [
      { ...evidence, family: null },
      { ...evidence, sourceRegion: "JP_PROJECTED" },
      { ...evidence, sourceUrl: null },
      { ...evidence, sourcePublication: null },
      {
        ...evidence,
        sourcePublication: {
          ...evidence.sourcePublication,
          ownedFields: ["TIMING", "SOURCE"],
        },
      },
      {
        ...evidence,
        sourceIdentities: [
          { ...evidence.sourceIdentities[0]!, articleContentHash: "stale" },
        ],
      },
      {
        ...evidence,
        sourceIdentities: [
          { ...evidence.sourceIdentities[0]!, sourceKey: "other" },
        ],
      },
      { ...evidence, _count: { summonLineups: 1 } },
      { ...evidence, endsAt: null },
      { ...evidence, endsAtPrecision: "DATE_ONLY" as const },
      { ...evidence, sourceIdentities: [] },
    ];
    rejected.forEach((row) => expect(verifiedBannerCampaign(row)).toBeNull());
  });
  it("keeps families and dated notice occurrences distinct", () => {
    expect(
      verifiedBannerCampaign({ ...evidence, family: { id: "other" } }),
    ).not.toBe(verifiedBannerCampaign(evidence));
    const other = "https://webview.fate-go.us/2027/1107_test_pu/";
    expect(
      verifiedBannerCampaign({
        ...evidence,
        sourceUrl: other,
        sourceIdentities: [
          { ...evidence.sourceIdentities[0]!, sourceUrl: other },
        ],
      }),
    ).not.toBe(verifiedBannerCampaign(evidence));
  });
  it("preserves an explicit campaignKey when an NA banner is promoted to an official NA URL", () => {
    const promoted = {
      ...evidence,
      sourceRegion: "NA",
      sourceUrl: "https://webview.fate-go.us/2026/1210_christmas2026_pu/",
      sourcePublication: {
        ...evidence.sourcePublication,
        sourceKey: "publisher:JP:pickup:christmas2024_louhi",
      },
      sourceIdentities: [
        {
          ...evidence.sourceIdentities[0]!,
          sourceKey: "publisher:JP:pickup:christmas2024_louhi",
          sourceUrl: "https://news.fate-go.jp/2024/christmas2024_pu/",
          campaignKey: "campaign:event:pohjola",
        },
      ],
    };
    expect(verifiedBannerCampaign(promoted)).toBe("campaign:event:pohjola");
    // Still rejects non-NA URLs or missing explicit campaignKey when URLs diverge.
    expect(
      verifiedBannerCampaign({
        ...promoted,
        sourceUrl: "https://example.test/not-official/",
      }),
    ).toBeNull();
    expect(
      verifiedBannerCampaign({
        ...promoted,
        sourceIdentities: [
          { ...promoted.sourceIdentities[0]!, campaignKey: null },
        ],
      }),
    ).toBeNull();
  });
});
describe("display grouping preserves actual pickup identity and times", () => {
  it("combines 21 pickups without changing their intervals, removes duplicate portraits by ID, and preserves later starts", () => {
    const input = Array.from({ length: 20 }, (_, i) => pickup(`pickup-${i}`));
    input.push(pickup("later", "2026-11-10T04:00Z"));
    const before = JSON.stringify(input);
    const [group] = groupTimelineCampaigns(input);
    expect(group?.name).toBe("Campaign");
    expect(group?.pickups).toHaveLength(21);
    expect(group?.kind === "BANNER" && group.featuredServants).toHaveLength(2);
    expect(
      group?.pickups?.find((p) => p.id === "later")?.startsAt.toISOString(),
    ).toBe("2026-11-10T04:00:00.000Z");
    expect(JSON.stringify(input)).toBe(before);
  });
  it("keeps a stable overview key on clock corrections and preserves mixed confirmation", () => {
    const a = pickup("a"),
      b = pickup("b");
    const [group] = groupTimelineCampaigns([a, { ...b, status: "PROJECTED" }]);
    const [changed] = groupTimelineCampaigns([
      { ...a, startsAt: new Date("2026-11-12") },
      b,
    ]);
    expect(changed?.key).toBe(group?.key);
    expect(group?.mixedStatus).toBe(true);
    expect(group?.status).toBe("PROJECTED");
  });
  it("does not group legacy weekly/all-servant aggregates by family, names or overlap", () => {
    const a = { ...pickup("a"), campaignKey: null, name: "Weekly 1" },
      b = { ...pickup("b"), campaignKey: null, name: "Weekly 2" };
    expect(groupTimelineCampaigns([a, b])).toEqual([a, b]);
  });
  it("preserves same-name variants with different IDs and avoids merging separate occurrence groups", () => {
    const a = pickup("a"),
      b = pickup("later");
    b.featuredServants = b.featuredServants?.map((s) => ({
      ...s,
      name: "Same",
    }));
    const separate = { ...pickup("other"), campaignKey: "another-occurrence" };
    const result = groupTimelineCampaigns([a, b, separate]);
    expect(result).toHaveLength(2);
    expect(
      result[0]?.kind === "BANNER" &&
        result[0].featuredServants?.map((s) => s.id),
    ).toEqual([1, 2]);
    expect(result[1]).toEqual(separate);
  });
});
describe("public timeline complete campaign membership", () => {
  it("loads a later member outside the requested slice and strips private evidence", async () => {
    const a = raw("a"),
      later = raw("later", "2026-11-25T04:00Z");
    const database = {
      event: { findMany: vi.fn().mockResolvedValue([]) },
      banner: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([a])
          .mockResolvedValueOnce([a, later]),
      },
    };
    const caller = timelineRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    const list = await caller.list({
      from: new Date("2026-11-07"),
      to: new Date("2026-11-08"),
    });
    expect(list.map((x) => x.id)).toEqual(["a", "later"]);
    expect(database.banner.findMany).toHaveBeenCalledTimes(2);
    expect(groupTimelineCampaigns(list)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(
      /articleContentHash|sourceIdentities|sourcePublication|ownedFields/,
    );
  });
  it("keeps filtered list semantics and does not issue a membership query for an unverified aggregate", async () => {
    const aggregate = { ...raw("legacy"), sourcePublication: null };
    const database = {
      event: { findMany: vi.fn().mockResolvedValue([]) },
      banner: { findMany: vi.fn().mockResolvedValue([aggregate]) },
    };
    const caller = timelineRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    const list = await caller.list({
      from: new Date("2026-11-07"),
      to: new Date("2026-11-08"),
      servantId: 1,
    });
    expect(database.banner.findMany).toHaveBeenCalledTimes(1);
    expect(list[0]?.kind === "BANNER" && list[0].campaignKey).toBeNull();
  });
});

it("does not combine separately named series just because one notice and family contain both", () => {
  const a = pickup("a"),
    b = { ...pickup("b"), name: "Another campaign: b" };
  expect(groupTimelineCampaigns([a, b])).toHaveLength(2);
  expect(groupTimelineCampaigns([a, b]).every((row) => !row.pickups)).toBe(
    true,
  );
});

describe("pickup plan days use the actual interval in the player timezone", () => {
  it("does not clamp an ended or beyond-horizon pickup onto an unrelated day", () => {
    expect(
      pickupPlanningDay(pickup("a"), "2026-12-05", "2028-11-11", "UTC"),
    ).toBeNull();
    expect(
      pickupPlanningDay(pickup("a"), "2026-10-01", "2026-10-31", "UTC"),
    ).toBeNull();
    expect(
      pickupPlanningDay(
        pickup("later", "2026-11-25T04:00Z"),
        "2026-11-11",
        "2028-11-11",
        "UTC",
      ),
    ).toBe("2026-11-25");
  });
  it.each([
    ["Pacific/Auckland", "2026-11-07T12:00Z", "2026-11-08"],
    ["America/Los_Angeles", "2026-11-07T04:00Z", "2026-11-06"],
    ["America/Los_Angeles", "2026-07-07T04:00Z", "2026-07-06"],
  ])(
    "projects actual instants to local calendar days in %s",
    (zone, start, day) => {
      expect(
        pickupPlanningDay(pickup("a", start), "2026-01-01", "2028-11-11", zone),
      ).toBe(day);
    },
  );
  it("keeps date-only labels as source dates without inventing timezone clocks", () => {
    expect(
      pickupPlanningDay(
        { ...pickup("a", "2026-11-07"), startsAtPrecision: "DATE_ONLY" },
        "2026-01-01",
        "2028-11-11",
        "America/Los_Angeles",
      ),
    ).toBe("2026-11-07");
  });
});

it("fails back to standalone entries if complete membership exceeds the bounded query", async () => {
  const a = raw("a");
  const database = {
    event: { findMany: vi.fn().mockResolvedValue([]) },
    banner: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([a])
        .mockResolvedValueOnce(
          Array.from({ length: 1001 }, (_, i) => raw(`member-${i}`)),
        ),
    },
  };
  const caller = timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
  const list = await caller.list({
    from: new Date("2026-11-07"),
    to: new Date("2026-11-08"),
  });
  expect(list).toHaveLength(1);
  expect(list[0]?.kind === "BANNER" && list[0].campaignKey).toBeNull();
  expect(database.banner.findMany.mock.calls[1]?.[0]).toMatchObject({
    take: 1001,
    where: { hidden: false },
  });
});

const savedInventoryPath =
  "docs/local/timeline-campaign-review/2026-11-11/database-inventory.json";
it.skipIf(!existsSync(savedInventoryPath))(
  "replays the saved 193-banner inventory: 100 million becomes one 21-pickup overview while All Servants retains 367 identities",
  async () => {
    const { readFile } = await import("node:fs/promises");
    const saved = JSON.parse(
      await readFile(
        "docs/local/timeline-campaign-review/2026-11-11/database-inventory.json",
        "utf8",
      ),
      (_key: string, value: unknown): unknown =>
        typeof value === "string" && /^\d{4}-\d\d-\d\dT.*Z$/u.test(value)
          ? new Date(value)
          : value,
    ) as {
      families: ReturnType<typeof raw>["family"][];
      events: unknown[];
      banners: (ReturnType<typeof raw> & {
        hidden: boolean;
        familyId: string | null;
        summonLineups: unknown[];
      })[];
    };
    const families = new Map(
      saved.families.map((family) => [family.id, family]),
    );
    const rows = saved.banners
      .filter((banner) => !banner.hidden)
      .map((banner) => ({
        ...banner,
        family: banner.familyId
          ? (families.get(banner.familyId) ?? null)
          : null,
        _count: { summonLineups: banner.summonLineups.length },
      }));
    const database = {
      event: { findMany: vi.fn().mockResolvedValue([]) },
      banner: { findMany: vi.fn().mockResolvedValue(rows) },
    };
    const caller = timelineRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    const list = await caller.list({
      from: new Date("2026-10-01"),
      to: new Date("2028-10-01"),
    });
    const display = groupTimelineCampaigns(list);
    const worldwide = display.filter((row) =>
      row.name.startsWith("100 Million"),
    );
    expect(worldwide).toHaveLength(1);
    expect(worldwide[0]?.pickups).toHaveLength(21);
    expect(
      worldwide[0]?.kind === "BANNER" && worldwide[0].featuredServants,
    ).toHaveLength(42);
    const all = display.find(
      (row) => row.name === "All Servants Summoning Campaign",
    );
    expect(all?.kind === "BANNER" && all.featuredServants).toHaveLength(367);
    expect(all?.pickups).toBeUndefined();
    expect(JSON.stringify(list)).not.toMatch(
      /articleContentHash|periodEvidenceHash|sourcePublication/,
    );
  },
);

it("does not expand an old raw window when the effective official dates have moved outside the requested slice", async () => {
  const banner = {
    ...raw("moved"),
    dateOverlay: {
      startsAt: new Date("2027-01-01"),
      endsAt: new Date("2027-01-08"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      startStatus: "OFFICIAL",
      endStatus: "OFFICIAL",
      updatedAt: new Date("2026-11-12"),
    },
  };
  const database = {
    event: { findMany: vi.fn().mockResolvedValue([]) },
    banner: { findMany: vi.fn().mockResolvedValue([banner]) },
  };
  const caller = timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
  expect(
    await caller.list({
      from: new Date("2026-11-07"),
      to: new Date("2026-11-08"),
    }),
  ).toEqual([]);
  expect(database.banner.findMany).toHaveBeenCalledTimes(1);
});

describe("explicit regional campaign membership", () => {
  it("uses explicit JP campaign identity instead of title numbering or a whole family", () => {
    expect(
      verifiedBannerCampaign({
        ...evidence,
        sourceRegion: "JP_PROJECTED",
        sourceIdentities: [
          {
            ...evidence.sourceIdentities[0]!,
            campaignKey: "publisher:JP:campaign:explicit",
          },
        ],
      }),
    ).toBe("publisher:JP:campaign:explicit");
  });
  it("groups pickups with unrelated labels using the accepted parent name", () => {
    const a = {
        ...pickup("a"),
        name: "First source title",
        campaignKey: "explicit",
        campaignName: "Accepted campaign",
      },
      b = {
        ...pickup("b"),
        name: "Second unrelated title",
        campaignKey: "explicit",
        campaignName: "Accepted campaign",
      };
    const grouped = groupTimelineCampaigns([a, b]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      name: "Accepted campaign",
      pickups: [a, b],
    });
  });
});

it("keeps the full displayed day envelope when exact and date-only pickups overlap across timezones", () => {
  const exact = {
    ...pickup("exact", "2026-11-01T02:00Z"),
    endsAt: new Date("2026-11-08T05:00Z"),
  };
  const dateOnly = {
    ...pickup("date-only", "2026-11-01T00:00Z"),
    startsAtPrecision: "DATE_ONLY" as const,
    endsAt: new Date("2026-11-07T00:00Z"),
    endsAtPrecision: "DATE_ONLY" as const,
  };
  const result = groupTimelineCampaigns(
    [dateOnly, exact],
    "America/Los_Angeles",
  )[0]!;
  expect(result.startsAt).toEqual(exact.startsAt);
  expect(result.endsAt).toEqual(dateOnly.endsAt);
  expect(result.endsAtPrecision).toBe("DATE_ONLY");
  expect(result.pickups).toContain(exact);
  expect(result.pickups).toContain(dateOnly);
});

it("resolves preview intervals with the same dates as planning, retaining gaps and unknown deadline limits", async () => {
  const { campaignAvailability } =
    await import("~/app/timeline/_lib/banner-campaign");
  const first = {
    ...pickup("first", "2026-11-01T04:00Z"),
    endsAt: new Date("2026-11-03T03:59Z"),
  };
  const second = {
    ...pickup("second", "2026-11-08T04:00Z"),
    endsAt: new Date("2026-11-10T03:59Z"),
  };
  const unknown = { ...pickup("unknown"), endsAt: null };
  expect(
    campaignAvailability(
      [first, first, second, unknown],
      "America/Los_Angeles",
    ),
  ).toEqual([
    { start: "2026-10-31", end: "2026-11-02", estimated: false },
    { start: "2026-11-07", end: "2026-11-09", estimated: false },
  ]);
  expect(
    pickupPlanningDay(first, "2026-01-01", "2028-01-01", "America/Los_Angeles"),
  ).toBe("2026-10-31");
  expect(
    campaignAvailability(
      [
        {
          ...first,
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: "DATE_ONLY",
          status: "PROJECTED",
        },
      ],
      "Pacific/Auckland",
    ),
  ).toEqual([{ start: "2026-11-01", end: "2026-11-03", estimated: true }]);
});

it("keeps aggregate references addressable without using their broad dates or roster as pickup availability", () => {
  const a = pickup("a", "2026-11-10T04:00Z"),
    b = pickup("later", "2026-11-20T04:00Z");
  const aggregate = {
    ...pickup("legacy", "2026-11-01T04:00Z"),
    campaignAggregate: true,
    endsAt: new Date("2026-12-31T04:00Z"),
  };
  const [group] = groupTimelineCampaigns([aggregate, a, b]);
  expect(group?.pickups?.map((p) => p.id)).toEqual(["a", "later"]);
  expect(group?.aliasKeys).toEqual(["banner:legacy"]);
  expect(group?.startsAt).toEqual(a.startsAt);
  expect(group?.endsAt).toEqual(b.endsAt);
  expect(campaignContainsEntry(group!, "banner:legacy")).toBe(true);
  expect(pickupPlanningDay(b, "2026-11-10", "2026-12-31", "UTC")).toBe(
    "2026-11-20",
  );
});

it("shows verified recurring pickups in separate campaign windows under stable banner IDs", async () => {
  const starts = [new Date("2026-11-07T12:00Z"), new Date("2026-11-25T12:00Z")];
  const ends = [new Date("2026-11-08T03:59Z"), new Date("2026-12-01T03:59Z")];
  const banners = ["a", "later"].map((id) => {
    const sourceKey = `publisher:NA:pickup:${id}`;
    const banner = raw(id);
    return {
      ...banner,
      sourcePublication: { ...banner.sourcePublication, sourceKey },
      sourceIdentities: [
        {
          ...banner.sourceIdentities[0]!,
          sourceKey,
          campaignKey: "publisher:NA:campaign:repeat",
          campaign: { name: "Campaign" },
        },
      ],
      _count: { summonLineups: 2 },
      summonLineups: starts.map((startsAt, index) => ({
        id: `${id}-${index}`,
        sourceKey: `${sourceKey}:window:${index + 1}`,
        startsAt,
        endsAt: ends[index]!,
        featured: [{ servantId: index + 1 }],
      })),
    };
  });
  const database = {
    event: { findMany: vi.fn().mockResolvedValue([]) },
    banner: { findMany: vi.fn().mockResolvedValue(banners) },
  };
  const caller = timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
  const list = await caller.list({
    from: new Date("2026-11-07"),
    to: new Date("2026-12-01"),
  });
  const campaigns = groupTimelineCampaigns(list);
  expect(campaigns.map((row) => [row.startsAt, row.endsAt])).toEqual(
    starts.map((start, index) => [start, ends[index]]),
  );
  expect(campaigns.map((row) => row.pickups?.map(({ id }) => id))).toEqual([
    ["a", "later"],
    ["a", "later"],
  ]);
  expect(new Set(list.map(({ key }) => key)).size).toBe(4);
  const firstBanner = list.find(
    (item) => item.key === "banner:a:a-1" && item.kind === "BANNER",
  );
  expect(
    firstBanner?.kind === "BANNER" ? firstBanner.planLineups : [],
  ).toContainEqual({
    sourceKey: "publisher:NA:pickup:a:window:2",
    startsAt: starts[1],
    endsAt: ends[1],
    servantIds: [2],
  });
  const gap = { from: new Date("2026-11-11"), to: new Date("2026-11-12") };
  expect(await caller.list(gap)).toEqual([]);
  expect(await caller.list({ ...gap, servantId: 1 })).toEqual([]);
});
