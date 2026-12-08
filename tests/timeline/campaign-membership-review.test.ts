import { expect, it, vi } from "vitest";
import { timelineRouter } from "~/server/api/routers/timeline";
import { groupTimelineCampaigns } from "~/app/timeline/_lib/banner-campaign";

it("keeps independent source-backed campaigns separate within the same family", async () => {
  const make = (id: string) => ({
    id,
    name: `Moon Festival Banner ${id}`,
    family: { id: "family", name: "Moon Festival", curation: null },
    startsAt: new Date("2026-11-02"),
    endsAt: new Date("2026-11-10"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    sourceRegion: "JP_PROJECTED",
    sourceUrl: "https://news.fate-go.jp/2024/test_pu/",
    updatedAt: new Date(),
    _count: { summonLineups: 0 },
    featured: [],
    sourcePublication: {
      sourceKey: `binding-${id}`,
      ownedFields: ["SOURCE"],
      articleContentHash: "accepted",
    },
    sourceIdentities: [
      {
        sourceKey: `binding-${id}`,
        campaignKey: `accepted-${id}`,
        sourceUrl: "https://news.fate-go.jp/2024/test_pu/",
        articleContentHash: "registered",
        campaign: { name: `Accepted campaign ${id}` },
      },
    ],
  });
  const rows = [make("1"), make("2")];
  const event = {
    id: "event",
    familyId: "family",
    sourceKey: "event-source",
    type: "MAIN_EVENT",
    name: "Moon Festival",
    startsAt: new Date("2026-11-01"),
    endsAt: new Date("2026-11-21"),
  };
  const database = {
    event: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([event]),
    },
    banner: { findMany: vi.fn().mockResolvedValue(rows) },
  };
  const caller = timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
  const result = await caller.list({
    from: new Date("2026-11-02"),
    to: new Date("2026-11-03"),
  });
  expect(
    result.map((row) => (row.kind === "BANNER" ? row.campaignKey : null)),
  ).toEqual(["accepted-1", "accepted-2"]);
  expect(groupTimelineCampaigns(result)).toHaveLength(2);
});
