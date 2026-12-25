import { expect, it, vi } from "vitest";
import { queryYearlyScheduleEntries } from "~/server/services/yearly-schedule";

const { events, banners, counts } = vi.hoisted(() => ({
  events: vi.fn(),
  banners: vi.fn(),
  counts: vi.fn(),
}));
vi.mock("~/server/db", () => ({
  db: {
    event: { findMany: events },
    banner: { findMany: banners },
    bannerServant: { groupBy: counts },
  },
}));

it("loads capped five-star previews and exact counts without sub-pools or rewards", async () => {
  events.mockResolvedValue([]);
  const pools = [
    ["standard", 9],
    ["mega", 363],
    ["paid", 3],
  ] as const;
  banners.mockResolvedValue(
    pools.map(([id, count]) => ({
      id,
      name: id,
      format: id === "paid" ? "LUCKY_BAG" : "STANDARD",
      startsAt: new Date("2027-05-01"),
      endsAt: null,
      startsAtPrecision: "EXACT",
      endsAtPrecision: null,
      status: "PROJECTED",
      sourceRegion: "JP",
      sourceIdentities: [],
      featured: Array.from({ length: Math.min(10, count) }, (_, i) => ({
        servant: { id: i, name: String(i), rarity: 5 },
      })),
    })),
  );
  counts.mockResolvedValue(
    pools.map(([bannerId, count]) => ({ bannerId, _count: { _all: count } })),
  );
  const rows = await queryYearlyScheduleEntries(2027);
  expect(
    rows.map(
      (row) =>
        row.kind === "BANNER" && [
          row.featuredFiveStarCount,
          row.featuredServants.length,
        ],
    ),
  ).toEqual([
    [9, 9],
    [363, 0],
    [3, 0],
  ]);
  expect(events.mock.calls[0]?.[0]).not.toHaveProperty("select.rewardSources");
  expect(events.mock.calls[0]?.[0]).toMatchObject({
    select: {
      dateEvidence: {
        select: { confirmedStartsAt: true, confirmedEndsAt: true },
      },
      curation: {
        select: {
          active: true,
          hidden: true,
        },
      },
    },
  });
  expect(
    (
      events.mock.calls[0]?.[0] as {
        where?: { OR?: unknown[] };
      }
    )?.where?.OR,
  ).not.toContainEqual({ curation: { is: { active: true } } });
  expect(banners.mock.calls[0]?.[0]).not.toHaveProperty("select.summonLineups");
  expect(banners.mock.calls[0]?.[0]).toMatchObject({
    select: {
      featured: {
        take: 10,
        orderBy: [{ servant: { rarity: "desc" } }, { servantId: "asc" }],
      },
    },
  });
  expect(counts).toHaveBeenCalledExactlyOnceWith({
    by: ["bannerId"],
    where: {
      bannerId: { in: ["standard", "mega", "paid"] },
      servant: { rarity: 5 },
    },
    _count: { _all: true },
  });
});
