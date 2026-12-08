import {
  beforeEach,
  afterEach,
  afterAll,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { syncBannerFamilyTiming } from "~/server/services/banner-family-timing-sync";
import { bannerAnchorSourceFactsHash } from "~/server/services/banner-family-timing-reference";
import { curatorSourceAuthority } from "~/server/services/global-source-authority";
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable catalogue database required");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const prefix = "catalogue-timing-qa-",
  actor = prefix + "curator";
const sourceStart = new Date("2024-01-01T09:00:00Z"),
  reference = new Date("2026-01-01T04:00:00Z"),
  moved = new Date("2026-01-02T04:00:00Z"),
  sourceEnd = new Date("2024-01-09T14:59:00Z"),
  oldEnd = new Date("2026-01-10T03:59:00Z");
const where = { id: { startsWith: prefix } };
async function clean() {
  if (!db) return;
  await db.$executeRawUnsafe(
    'ALTER TABLE "CuratorChange" DROP CONSTRAINT IF EXISTS catalogue_qa_failure',
  );
  await db.curatorChange.deleteMany({ where: { actorId: actor } });
  await db.bannerSourcePublication.deleteMany({
    where: { bannerId: { startsWith: prefix } },
  });
  await db.bannerSourceIdentity.deleteMany({
    where: { bannerId: { startsWith: prefix } },
  });
  await db.banner.deleteMany({ where });
  await db.bannerFamilyTimingAnchor.deleteMany({
    where: { familyId: { startsWith: prefix } },
  });
  await db.event.deleteMany({ where });
  await db.eventFamily.deleteMany({ where });
}
async function seed(families: number, members = 1) {
  const indexes = Array.from({ length: families }, (_, i) =>
    String(i).padStart(5, "0"),
  );
  const eventRows = indexes.map((i) => ({
    id: prefix + "event-" + i,
    sourceKey: prefix + "source-event-" + i,
    familyId: prefix + "family-" + i,
    name: "Synthetic catalogue anchor",
    type: "MAIN_EVENT" as const,
    startsAt: moved,
    startsAtPrecision: "EXACT" as const,
    endsAt: oldEnd,
    endsAtPrecision: "EXACT" as const,
    status: "PROJECTED" as const,
    sourceRegion: "JP",
    sourceUrl: "https://api.atlasacademy.io/nice/JP/event/1",
    sourceStartsAt: sourceStart,
    sourceStartsAtPrecision: "EXACT" as const,
  }));
  await db!.eventFamily.createMany({
    data: indexes.map((i) => ({
      id: prefix + "family-" + i,
      sourceKey: prefix + "source-family-" + i,
      name: "Synthetic catalogue family",
    })),
  });
  await db!.event.createMany({ data: eventRows });
  const bannerRows = eventRows.flatMap((e) =>
    Array.from({ length: members }, (_, j) => ({
      id: prefix + "banner-" + e.id.slice(-5) + "-" + j,
      sourceKey: prefix + "source-banner-" + e.id.slice(-5) + "-" + j,
      familyId: e.familyId,
      name: "Synthetic catalogue pickup",
      startsAt: reference,
      startsAtPrecision: "EXACT" as const,
      endsAt: oldEnd,
      endsAtPrecision: "EXACT" as const,
      status: "PROJECTED" as const,
      sourceRegion: "JP_PROJECTED",
      sourceUrl: "https://news.fate-go.jp/2024/qa_pu/",
    })),
  );
  await db!.banner.createMany({ data: bannerRows });
  await db!.bannerSourceIdentity.createMany({
    data: bannerRows.map((b) => ({
      sourceKey: "publisher:JP:pickup:" + b.id,
      bannerId: b.id,
      sourceUrl: b.sourceUrl,
      articleContentHash: "a".repeat(64),
      periodEvidenceHash: "b".repeat(64),
    })),
  });
  await db!.bannerFamilyTimingAnchor.createMany({
    data: eventRows.map((e) => ({
      familyId: e.familyId,
      anchorEventId: e.id,
      jpResetDay: new Date("2024-01-01T00:00:00Z"),
      naResetDay: new Date("2026-01-01T00:00:00Z"),
      factsHash: "d".repeat(64),
      sourceUrl: e.sourceUrl,
      sourceFactsHash: bannerAnchorSourceFactsHash(e),
      referenceStartsAt: reference,
    })),
  });
  await db!.bannerSourcePublication.createMany({
    data: bannerRows.map((b) => ({
      bannerId: b.id,
      sourceKey: "publisher:JP:pickup:" + b.id,
      ownedFields: ["SOURCE", "TIMING"],
      articleContentHash: "a".repeat(64),
      periodEvidenceHash: "b".repeat(64),
      publishedContentHash: "c".repeat(64),
      timingAnchorFamilyId: b.familyId,
      timingAnchorRevision: 1,
      sourceStartsAt: sourceStart,
      sourceEndsAt: sourceEnd,
      appliedAnchorStartsAt: reference,
    })),
  });
}
describe.skipIf(!db)("catalogue timing reconciliation", () => {
  beforeEach(async () => {
    await clean();
    await db!.user.upsert({
      where: { id: actor },
      create: { id: actor, isCurator: true },
      update: { isCurator: true },
    });
  });
  afterEach(clean);
  afterAll(async () => {
    if (db) {
      await db.user.deleteMany({ where: { id: actor } });
      await db.$disconnect();
    }
  });
  it("covers more than one thousand families with no duplicates, skipped records or dry-run writes", async () => {
    await seed(1001);
    const authority = curatorSourceAuthority(actor);
    expect(await syncBannerFamilyTiming(db!, authority, true)).toMatchObject({
      status: "success",
      examined: 1001,
      changed: 1001,
      unchanged: 0,
      held: [],
    });
    expect(
      await db!.banner.count({ where: { ...where, startsAt: reference } }),
    ).toBe(1001);
    expect(await db!.curatorChange.count({ where: { actorId: actor } })).toBe(
      0,
    );
    expect(await syncBannerFamilyTiming(db!, authority, false)).toMatchObject({
      status: "success",
      examined: 1001,
      changed: 1001,
      unchanged: 0,
      held: [],
    });
    expect(
      await db!.banner.count({ where: { ...where, startsAt: moved } }),
    ).toBe(1001);
    const audits = await db!.curatorChange.findMany({
      where: { actorId: actor },
      select: { targetId: true },
    });
    expect(new Set(audits.map((a) => a.targetId)).size).toBe(1001);
    expect(audits).toHaveLength(1001);
    expect(await syncBannerFamilyTiming(db!, authority, false)).toMatchObject({
      status: "success",
      examined: 1001,
      changed: 0,
      unchanged: 1001,
      held: [],
    });
    expect(await db!.curatorChange.count({ where: { actorId: actor } })).toBe(
      1001,
    );
  }, 30000);
  it("splits a page by member count while retaining each complete family transaction", async () => {
    await seed(2, 600);
    expect(
      await syncBannerFamilyTiming(db!, curatorSourceAuthority(actor), false),
    ).toMatchObject({
      status: "success",
      examined: 1200,
      changed: 1200,
      held: [],
    });
    expect(
      await db!.banner.count({ where: { ...where, startsAt: moved } }),
    ).toBe(1200);
  }, 30000);
  it("retains committed progress if reading the next catalogue page fails", async () => {
    await seed(26);
    const original = db!.bannerFamilyTimingAnchor.findMany.bind(
      db!.bannerFamilyTimingAnchor,
    );
    let pages = 0;
    const spy = vi
      .spyOn(db!.bannerFamilyTimingAnchor, "findMany")
      .mockImplementation((args) => {
        if (args?.select && "_count" in args.select && ++pages === 2)
          throw new Error("Synthetic next-page failure");
        return original(args);
      });
    try {
      expect(
        await syncBannerFamilyTiming(db!, curatorSourceAuthority(actor), false),
      ).toMatchObject({
        status: "failed",
        examined: 25,
        changed: 25,
        failedBatch: { familyIds: [], afterFamilyId: prefix + "family-00024" },
      });
    } finally {
      spy.mockRestore();
    }
    expect(
      await db!.banner.count({ where: { ...where, startsAt: moved } }),
    ).toBe(25);
    expect(
      await syncBannerFamilyTiming(db!, curatorSourceAuthority(actor), false),
    ).toMatchObject({
      status: "success",
      changed: 1,
      unchanged: 25,
      examined: 26,
    });
  });
  it("retains committed counts when a later page fails and safely completes on retry", async () => {
    await seed(26);
    const authority = curatorSourceAuthority(actor),
      last = prefix + "banner-00025-0";
    await db!.$executeRawUnsafe(
      `ALTER TABLE "CuratorChange" ADD CONSTRAINT catalogue_qa_failure CHECK ("action" <> 'REBASE_JP_BANNER_FAMILY_TIMING' OR "targetId" <> '${last}')`,
    );
    try {
      expect(await syncBannerFamilyTiming(db!, authority, false)).toMatchObject(
        {
          status: "failed",
          examined: 25,
          changed: 25,
          unchanged: 0,
          failedBatch: {
            familyIds: [prefix + "family-00025"],
            afterFamilyId: prefix + "family-00024",
          },
        },
      );
      expect(
        await db!.banner.count({ where: { ...where, startsAt: moved } }),
      ).toBe(25);
      expect(
        (await db!.banner.findUniqueOrThrow({ where: { id: last } })).startsAt,
      ).toEqual(reference);
      expect(
        (
          await db!.bannerSourcePublication.findUniqueOrThrow({
            where: { bannerId: last },
          })
        ).revision,
      ).toBe(1);
    } finally {
      await db!.$executeRawUnsafe(
        'ALTER TABLE "CuratorChange" DROP CONSTRAINT catalogue_qa_failure',
      );
    }
    expect(await syncBannerFamilyTiming(db!, authority, false)).toMatchObject({
      status: "success",
      examined: 26,
      changed: 1,
      unchanged: 25,
      held: [],
    });
    expect(await db!.curatorChange.count({ where: { actorId: actor } })).toBe(
      26,
    );
  });
});
