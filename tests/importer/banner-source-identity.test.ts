import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import { jpBannerIdentityTargetHash } from "~/server/services/jp-banner-identity";
import { importBannerDataset } from "~/server/services/banner-import";
import { getCuratorRevision } from "~/server/api/routers/timeline";
import { saveBannerVisibility } from "~/server/services/curator-banner-visibility";
import {
  previewBannerSourceIdentities,
  registerBannerSourceIdentities,
} from "~/server/services/banner-source-identity";

const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error(
    "Identity integration requires the disposable local database.",
  );
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const actorId = "identity-qa-curator";
const servantId = 996010;
const alias = "publisher:JP:pickup:identity-qa";
const sourceUrls = [
  "https://news.fate-go.jp/2025/identity_qa_a/",
  "https://news.fate-go.jp/2025/identity_qa_b/",
];
const baseline = bannerDatasetSchema.parse({
  banners: ["Identity QA A", "Identity QA B"].map((name) => ({
    name,
    startDate: "2027-01-01",
    endDate: "2027-01-15",
    status: "PROJECTED",
    sourceSchedule: "JP",
    servants: [
      { id: servantId, name: "架空", class: "Rider", soloRateUp: true },
    ],
  })),
});
let report: Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
let server: PrismaClient;

function proposal(target = 0, sourceKey = alias, source = 0) {
  const inspection = report.articles.find(
    (article) => article.url === sourceUrls[source],
  )!.inspection!;
  return {
    version: 1,
    mappings: [
      {
        sourceKey,
        sourceUrl: sourceUrls[source]!,
        articleContentHash: inspection.contentHash,
        periodEvidenceHash:
          inspection.pickupEvidence!.windows[0]!.periodEvidenceHash,
        targetSourceKey: bannerSourceKey(baseline.banners[target]!),
        targetContentHash: jpBannerIdentityTargetHash(
          baseline.banners[target]!,
        ),
      },
    ],
  };
}
async function acceptance(target = 0, sourceKey = alias, source = 0) {
  const map = proposal(target, sourceKey, source);
  const preview = await previewBannerSourceIdentities(
    db!,
    report,
    baseline,
    map,
  );
  expect(preview.mappings[0]!.registrationStatus).toBe("READY_TO_REGISTER");
  return {
    version: 1,
    reason: "Reviewed source evidence",
    bindings: [
      {
        ...map.mappings[0]!,
        bannerId: preview.mappings[0]!.bannerId!,
        expectedDatabaseFingerprint: preview.mappings[0]!.databaseFingerprint!,
      },
    ],
  };
}
async function targetBanner() {
  return db!.banner.findUniqueOrThrow({
    where: { sourceKey: bannerSourceKey(baseline.banners[0]!) },
    include: {
      featured: true,
      summonLineups: { include: { featured: true } },
      dateOverlay: true,
      family: true,
    },
  });
}
async function cleanup() {
  await db!
    .$executeRaw`ALTER TABLE "CuratorChange" DROP CONSTRAINT IF EXISTS "identity_qa_audit_failure"`;
  await db!.bannerSourceIdentity.deleteMany({
    where: { sourceKey: { startsWith: alias } },
  });
  await db!.curatorChange.deleteMany({ where: { actorId } });
  await db!.bannerDateOverlay.deleteMany({
    where: { anchorEventId: "identity-qa-anchor" },
  });
  await db!.banner.deleteMany({
    where: {
      sourceKey: { in: [...baseline.banners.map(bannerSourceKey), alias] },
    },
  });
  await db!.eventFamily.deleteMany({ where: { id: "identity-qa-family" } });
  await db!.globalEventCandidate.deleteMany({
    where: { id: "identity-qa-candidate" },
  });
  await db!.event.deleteMany({ where: { id: "identity-qa-anchor" } });
  await db!.servant.deleteMany({ where: { id: servantId } });
  await db!.user.deleteMany({ where: { id: actorId } });
}
const exact = {
  sourceKey: alias,
  sourceUrl: sourceUrls[0],
  name: "Identity QA Exact",
  startsAt: "2027-01-01T09:00:00Z",
  endsAt: null,
  timePrecision: "EXACT",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: baseline.banners[0]!.servants,
};

describe.skipIf(!db)("audited banner source identities in PostgreSQL", () => {
  beforeAll(async () => {
    report = await inventoryJpBannerAnnouncements(
      { articleUrls: sourceUrls, resolveServants: true, projectNa: true },
      {
        fetchFn: async (input) => {
          const source =
            input instanceof Request ? input.url : input.toString();
          if (source.includes("api.atlasacademy.io"))
            return Response.json([
              {
                collectionNo: servantId,
                name: "架空",
                originalName: "架空",
                rarity: 5,
                className: "rider",
              },
            ]);
          return new Response(
            '<div class="article"><h2 class="title">キャンペーンピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年1月1日 18:00～1月15日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>',
            { headers: { "content-type": "text/html" } },
          );
        },
      },
    );
    // Exercise a non-superuser application role with explicit grants and RLS
    // bypass, rather than proving registration only with a local DB superuser.
    await db!.$executeRawUnsafe(
      "CREATE ROLE identity_qa_server LOGIN PASSWORD 'identity-qa-only' BYPASSRLS",
    );
    await db!.$executeRawUnsafe(
      "GRANT USAGE ON SCHEMA public TO identity_qa_server",
    );
    await db!.$executeRawUnsafe(
      "GRANT SELECT ON ALL TABLES IN SCHEMA public TO identity_qa_server",
    );
    await db!.$executeRawUnsafe(
      'GRANT UPDATE ON "User", "Banner" TO identity_qa_server',
    );
    await db!.$executeRawUnsafe(
      'GRANT INSERT ON "BannerSourceIdentity", "CuratorChange" TO identity_qa_server',
    );
    const connection = new URL(url!);
    connection.username = "identity_qa_server";
    connection.password = "identity-qa-only";
    server = new PrismaClient({
      datasourceUrl: connection.toString(),
      log: [],
    });
  });
  beforeEach(async () => {
    await cleanup();
    await db!.user.create({ data: { id: actorId, isCurator: true } });
    await importBannerDataset(db!, baseline);
  });
  afterEach(cleanup);
  afterAll(async () => {
    await server?.$disconnect();
    if (db) {
      await db.$executeRawUnsafe("DROP OWNED BY identity_qa_server");
      await db.$executeRawUnsafe("DROP ROLE identity_qa_server");
      await db.$disconnect();
    }
  });

  it("binds without changing banner, family, visibility or lineup references; repeat is a no-op", async () => {
    const banner = await targetBanner();
    await db!.eventFamily.create({
      data: {
        id: "identity-qa-family",
        sourceKey: "identity-qa-family",
        name: "QA family",
      },
    });
    await db!.banner.update({
      where: { id: banner.id },
      data: { familyId: "identity-qa-family", hidden: true },
    });
    await db!.summonLineup.create({
      data: {
        bannerId: banner.id,
        sourceKey: "identity-qa-lineup",
        name: "QA lineup",
        startsAt: banner.startsAt,
        sourceRegion: "JP",
        evidenceUrl: sourceUrls[0]!,
        featured: { create: { servantId, soloRateUp: true } },
      },
    });
    const before = await targetBanner();
    const input = await acceptance();
    expect(
      await registerBannerSourceIdentities(
        server,
        actorId,
        report,
        baseline,
        input,
      ),
    ).toEqual({ registered: 1, unchanged: 0, publicationAllowed: false });
    const identity = await db!.bannerSourceIdentity.findUniqueOrThrow({
      where: { sourceKey: alias },
    });
    expect(identity.bannerId).toBe(before.id);
    expect(await targetBanner()).toEqual(before);
    expect(
      await registerBannerSourceIdentities(
        server,
        actorId,
        report,
        baseline,
        input,
      ),
    ).toEqual({ registered: 0, unchanged: 1, publicationAllowed: false });
    expect(
      await db!.bannerSourceIdentity.findUnique({
        where: { sourceKey: alias },
      }),
    ).toEqual(identity);
    expect(await db!.curatorChange.count({ where: { actorId } })).toBe(1);
    expect(await targetBanner()).toEqual(before);
  });

  it("does not advance the public schedule revision for an identity-only audit", async () => {
    const before = await getCuratorRevision(db!);
    await registerBannerSourceIdentities(
      db!,
      actorId,
      report,
      baseline,
      await acceptance(),
    );
    expect(await getCuratorRevision(db!)).toBe(before);
    const banner = await targetBanner();
    await saveBannerVisibility(db!, actorId, {
      bannerId: banner.id,
      hidden: true,
      expectedUpdatedAt: banner.updatedAt,
      reason: "Hide reviewed duplicate",
    });
    expect(await getCuratorRevision(db!)).toBe(before + 1);
  });

  it("does not grant announcement ownership: ordinary sheet updates still use the original ID", async () => {
    const before = await targetBanner();
    await registerBannerSourceIdentities(
      db!,
      actorId,
      report,
      baseline,
      await acceptance(),
    );
    const changed = structuredClone(baseline);
    changed.banners[0]!.servants[0]!.soloRateUp = false;
    await importBannerDataset(db!, changed);
    expect(await targetBanner()).toMatchObject({
      id: before.id,
      sourceKey: before.sourceKey,
      featured: [{ servantId, soloRateUp: false }],
    });
    expect(
      await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
    ).toBe(1);
  });

  it.each(["membership", "lineup", "overlay", "family"])(
    "rejects a stale %s snapshot even without a base-row timestamp change",
    async (kind) => {
      const input = await acceptance();
      const banner = await targetBanner();
      if (kind === "membership")
        await db!.bannerServant.update({
          where: { bannerId_servantId: { bannerId: banner.id, servantId } },
          data: { soloRateUp: false },
        });
      if (kind === "lineup")
        await db!.summonLineup.create({
          data: {
            bannerId: banner.id,
            sourceKey: "identity-qa-lineup",
            name: "New lineup",
            startsAt: banner.startsAt,
            sourceRegion: "JP",
            evidenceUrl: sourceUrls[0]!,
          },
        });
      if (kind === "overlay") {
        await db!.event.create({
          data: {
            id: "identity-qa-anchor",
            sourceKey: "identity-qa-anchor",
            name: "QA Global anchor",
            type: "CAMPAIGN",
            startsAt: banner.startsAt,
            status: "OFFICIAL",
            sourceRegion: "NA",
          },
        });
        await db!.globalEventCandidate.create({
          data: {
            id: "identity-qa-candidate",
            sourceKind: "PUBLISHER_ANNOUNCEMENT",
            sourceRecordId: "identity-qa-candidate",
            sourceUrl: sourceUrls[0]!,
            retrievedAt: new Date(),
            contentHash: `sha256:${"a".repeat(64)}`,
            assessmentHash: "b".repeat(64),
            name: "QA source",
            reasons: [],
            snapshot: {},
          },
        });
        await db!.bannerDateOverlay.create({
          data: {
            bannerId: banner.id,
            anchorEventId: "identity-qa-anchor",
            candidateId: "identity-qa-candidate",
            startsAt: banner.startsAt,
            endsAt: banner.endsAt,
            startsAtPrecision: "EXACT",
            endsAtPrecision: "EXACT",
            startStatus: "OFFICIAL",
            endStatus: "OFFICIAL",
            sourceUrl: sourceUrls[0]!,
            retrievedAt: new Date(),
          },
        });
      }
      if (kind === "family") {
        await db!.eventFamily.create({
          data: {
            id: "identity-qa-family",
            sourceKey: "identity-qa-family",
            name: "QA family",
          },
        });
        await db!
          .$executeRaw`UPDATE "Banner" SET "familyId"='identity-qa-family' WHERE "id"=${banner.id}`;
      }
      expect((await targetBanner()).updatedAt).toEqual(banner.updatedAt);
      await expect(
        registerBannerSourceIdentities(db!, actorId, report, baseline, input),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(
        await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
      ).toBe(0);
    },
  );

  it("holds a source identity that is already another banner's base key", async () => {
    const input = await acceptance();
    await importBannerDataset(db!, { banners: [exact] });
    await expect(
      registerBannerSourceIdentities(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
    ).toBe(0);
  });

  it("prevents a generic publisher insert under a registered alias", async () => {
    await registerBannerSourceIdentities(
      db!,
      actorId,
      report,
      baseline,
      await acceptance(),
    );
    await expect(
      importBannerDataset(db!, { banners: [exact] }),
    ).rejects.toThrow("already bound");
    expect(
      await db!.banner.findUnique({ where: { sourceKey: alias } }),
    ).toBeNull();
  });

  it("allows an identity matching the same banner's existing base key", async () => {
    await importBannerDataset(db!, { banners: [exact] });
    const ownBaseline = bannerDatasetSchema.parse({ banners: [exact] });
    const map = proposal();
    map.mappings[0]!.targetSourceKey = alias;
    map.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      ownBaseline.banners[0]!,
    );
    const preview = await previewBannerSourceIdentities(
      db!,
      report,
      ownBaseline,
      map,
    );
    expect(preview.mappings[0]!.registrationStatus).toBe("READY_TO_REGISTER");
    await registerBannerSourceIdentities(db!, actorId, report, ownBaseline, {
      version: 1,
      reason: "Same existing source key",
      bindings: [
        {
          ...map.mappings[0]!,
          bannerId: preview.mappings[0]!.bannerId!,
          expectedDatabaseFingerprint:
            preview.mappings[0]!.databaseFingerprint!,
        },
      ],
    });
    expect((await importBannerDataset(db!, ownBaseline)).changedBanners).toBe(
      0,
    );
  });

  it("holds changed evidence for an accepted identity without refreshing or replacing it", async () => {
    const input = await acceptance();
    await registerBannerSourceIdentities(db!, actorId, report, baseline, input);
    const before = await db!.bannerSourceIdentity.findUniqueOrThrow({
      where: { sourceKey: alias },
    });
    const changed = structuredClone(report);
    changed.articles[0]!.inspection!.contentHash = "c".repeat(64);
    input.bindings[0]!.articleContentHash = "c".repeat(64);
    await expect(
      registerBannerSourceIdentities(db!, actorId, changed, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerSourceIdentity.findUnique({
        where: { sourceKey: alias },
      }),
    ).toEqual(before);
    expect(await db!.curatorChange.count({ where: { actorId } })).toBe(1);
  });

  it("enforces hash constraints and restricts deletion of a referenced banner", async () => {
    const input = await acceptance();
    const binding = input.bindings[0]!;
    await expect(
      db!.bannerSourceIdentity.create({
        data: {
          sourceKey: binding.sourceKey,
          bannerId: binding.bannerId,
          sourceUrl: binding.sourceUrl,
          articleContentHash: "invalid",
          periodEvidenceHash: binding.periodEvidenceHash,
        },
      }),
    ).rejects.toThrow();
    await registerBannerSourceIdentities(db!, actorId, report, baseline, input);
    await expect(
      db!.banner.delete({ where: { id: binding.bannerId } }),
    ).rejects.toThrow();
    expect(
      await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
    ).toBe(1);
  });

  it("serializes concurrent different-target registrations without reassigning the winner", async () => {
    const [first, second] = await Promise.all([acceptance(0), acceptance(1)]);
    const results = await Promise.allSettled([
      registerBannerSourceIdentities(db!, actorId, report, baseline, first),
      registerBannerSourceIdentities(db!, actorId, report, baseline, second),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect(await db!.curatorChange.count({ where: { actorId } })).toBe(1);
  });

  it("serializes registration against a competing generic insert in the shared namespace", async () => {
    const input = await acceptance();
    const results = await Promise.allSettled([
      registerBannerSourceIdentities(db!, actorId, report, baseline, input),
      importBannerDataset(db!, { banners: [exact] }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect(
      (await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } })) +
        (await db!.banner.count({ where: { sourceKey: alias } })),
    ).toBe(1);
  });

  it("rolls back the entire bounded batch when one reviewed target changed", async () => {
    const first = await acceptance(0),
      second = await acceptance(1, `${alias}-b`, 1);
    await db!.banner.update({
      where: { id: second.bindings[0]!.bannerId },
      data: { hidden: true },
    });
    await expect(
      registerBannerSourceIdentities(db!, actorId, report, baseline, {
        ...first,
        bindings: [...first.bindings, ...second.bindings],
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerSourceIdentity.count({
        where: { sourceKey: { startsWith: alias } },
      }),
    ).toBe(0);
    expect(await db!.curatorChange.count({ where: { actorId } })).toBe(0);
  });

  it("rolls back registration when its audit write fails", async () => {
    const input = await acceptance();
    await db!
      .$executeRaw`ALTER TABLE "CuratorChange" ADD CONSTRAINT "identity_qa_audit_failure" CHECK ("action" <> 'BIND_SOURCE_IDENTITY') NOT VALID`;
    await expect(
      registerBannerSourceIdentities(db!, actorId, report, baseline, input),
    ).rejects.toThrow();
    expect(
      await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
    ).toBe(0);
  });

  it("rechecks curator access and fresh source evidence before writing", async () => {
    const input = await acceptance();
    await db!.user.update({
      where: { id: actorId },
      data: { isCurator: false },
    });
    await expect(
      registerBannerSourceIdentities(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const changed = structuredClone(report);
    changed.articles[0]!.inspection!.contentHash = "0".repeat(64);
    await expect(
      registerBannerSourceIdentities(db!, actorId, changed, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerSourceIdentity.count({ where: { sourceKey: alias } }),
    ).toBe(0);
  });

  it.each(["anon", "authenticated"])(
    "denies %s access to binding data",
    async (role) => {
      await registerBannerSourceIdentities(
        db!,
        actorId,
        report,
        baseline,
        await acceptance(),
      );
      await expect(
        db!.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
          return tx.bannerSourceIdentity.findMany();
        }),
      ).rejects.toThrow();
    },
  );

  it.each(["anon", "authenticated"])(
    "keeps RLS effective if %s receives table grants",
    async (role) => {
      const input = await acceptance();
      await registerBannerSourceIdentities(
        db!,
        actorId,
        report,
        baseline,
        input,
      );
      const binding = input.bindings[0]!;
      await expect(
        db!.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(
            `GRANT SELECT, INSERT ON "BannerSourceIdentity" TO ${role}`,
          );
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
          expect(await tx.bannerSourceIdentity.findMany()).toEqual([]);
          return tx.bannerSourceIdentity.create({
            data: {
              sourceKey: `${alias}-api-denied`,
              bannerId: binding.bannerId,
              sourceUrl: binding.sourceUrl,
              articleContentHash: binding.articleContentHash,
              periodEvidenceHash: binding.periodEvidenceHash,
            },
          });
        }),
      ).rejects.toThrow("row-level security");
    },
  );
});
