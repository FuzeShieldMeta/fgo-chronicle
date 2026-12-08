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
import {
  previewBannerSourceIdentities,
  registerBannerSourceIdentities,
} from "~/server/services/banner-source-identity";
import {
  bannerPublicationFieldsSchema,
  bannerPublicationAcceptanceSchema,
  previewBannerSourcePublication,
  publishBannerSourceValues,
} from "~/server/services/banner-source-publication";
import { bannerRouter } from "~/server/api/routers/banner";
import { getCuratorRevision } from "~/server/api/routers/timeline";

const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable publication database required.");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const actorId = "publication-qa-curator",
  servantId = 996020;
const alias = "publisher:JP:pickup:publication-qa";
const sourceUrls = [
  "https://news.fate-go.jp/2025/publication_qa_a/",
  "https://news.fate-go.jp/2025/publication_qa_b/",
];
const expectedPickupName = "架空ピックアップ召喚";
const baseline = bannerDatasetSchema.parse({
  banners: ["Publication QA A", "Publication QA B"].map((name) => ({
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
type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
let report: Report, server: PrismaClient;

async function sourceReport(note = "") {
  return inventoryJpBannerAnnouncements(
    { articleUrls: sourceUrls, resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : input.toString();
        if (address.includes("api.atlasacademy.io"))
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
          `<div class="article"><h2 class="title">キャンペーンピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年1月1日 18:00～1月15日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p>${note}</div>`,
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
}
function map(source = report, targets = [0]) {
  return {
    version: 1,
    mappings: targets.map((index) => {
      const inspection = source.articles.find(
        (article) => article.url === sourceUrls[index],
      )!.inspection!;
      return {
        sourceKey: `${alias}-${index}`,
        sourceUrl: sourceUrls[index]!,
        articleContentHash: inspection.contentHash,
        periodEvidenceHash:
          inspection.pickupEvidence!.windows[0]!.periodEvidenceHash,
        targetSourceKey: bannerSourceKey(baseline.banners[index]!),
        targetContentHash: jpBannerIdentityTargetHash(baseline.banners[index]!),
      };
    }),
  };
}
async function review(
  fields: string[] = ["NAME", "SOURCE"],
  source = report,
  targets = [0],
) {
  const proposal = map(source, targets);
  const preview = await previewBannerSourcePublication(
    db!,
    source,
    baseline,
    proposal,
    fields,
  );
  return {
    version: 1,
    reason: "Reviewed publication values",
    bindings: preview.mappings.map((row, index) => ({
      ...proposal.mappings[index]!,
      bannerId: row.bannerId!,
      expectedDatabaseFingerprint: row.databaseFingerprint!,
      fields,
      expectedPublicationRevision: row.publicationRevision,
    })),
  };
}
async function firstBanner() {
  return db!.banner.findUniqueOrThrow({
    where: { sourceKey: bannerSourceKey(baseline.banners[0]!) },
    include: {
      featured: true,
      summonLineups: { include: { featured: true } },
      dateOverlay: true,
    },
  });
}
async function cleanup() {
  await db!
    .$executeRaw`ALTER TABLE "CuratorChange" DROP CONSTRAINT IF EXISTS "publication_qa_audit_failure"`;
  await db!.bannerSourcePublication.deleteMany({
    where: { sourceKey: { startsWith: alias } },
  });
  await db!.bannerSourceIdentity.deleteMany({
    where: { sourceKey: { startsWith: alias } },
  });
  await db!.curatorChange.deleteMany({ where: { actorId } });
  await db!.bannerDateOverlay.deleteMany({
    where: { anchorEventId: "publication-qa-anchor" },
  });
  await db!.banner.deleteMany({
    where: { sourceKey: { in: baseline.banners.map(bannerSourceKey) } },
  });
  await db!.globalEventCandidate.deleteMany({
    where: { id: "publication-qa-candidate" },
  });
  await db!.event.deleteMany({ where: { id: "publication-qa-anchor" } });
  await db!.servant.deleteMany({ where: { id: servantId } });
  await db!.user.deleteMany({ where: { id: actorId } });
}

describe("publication input contracts", () => {
  const valid = {
    version: 1,
    reason: "Reviewed source values",
    bindings: [
      {
        sourceKey: `${alias}-0`,
        sourceUrl: sourceUrls[0],
        articleContentHash: "a".repeat(64),
        periodEvidenceHash: "b".repeat(64),
        targetSourceKey: "publication qa a:2027-01-01:2027-01-15",
        targetContentHash: "c".repeat(64),
        bannerId: "reviewed-banner",
        expectedDatabaseFingerprint: "d".repeat(64),
        fields: ["NAME"],
        expectedPublicationRevision: null as number | null,
      },
    ],
  };

  it("normalizes selection order without granting timing or roster readiness", () => {
    expect(bannerPublicationFieldsSchema.parse(["SOURCE", "NAME"])).toEqual([
      "NAME",
      "SOURCE",
    ]);
    expect(bannerPublicationFieldsSchema.parse(["TIMING", "ROSTER"])).toEqual([
      "ROSTER",
      "TIMING",
    ]);
  });

  it.each([[], ["NAME", "NAME"], ["NOT_A_FIELD"]])(
    "rejects an invalid field selection: %j",
    (...fields) => {
      expect(bannerPublicationFieldsSchema.safeParse(fields).success).toBe(
        false,
      );
    },
  );

  it("accepts no previous publication or a positive revision", () => {
    expect(
      bannerPublicationAcceptanceSchema.parse(valid).bindings[0]!
        .expectedPublicationRevision,
    ).toBeNull();
    const next = structuredClone(valid);
    next.bindings[0]!.expectedPublicationRevision = 1;
    expect(
      bannerPublicationAcceptanceSchema.parse(next).bindings[0]!
        .expectedPublicationRevision,
    ).toBe(1);
  });

  it.each([0, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an invalid expected revision: %s",
    (revision) => {
      const input = structuredClone(valid);
      input.bindings[0]!.expectedPublicationRevision = revision;
      expect(bannerPublicationAcceptanceSchema.safeParse(input).success).toBe(
        false,
      );
    },
  );
});

describe.skipIf(!db)("reviewed announcement field handoff", () => {
  beforeAll(async () => {
    report = await sourceReport();
    await db!.$executeRawUnsafe(
      "CREATE ROLE publication_qa_server LOGIN PASSWORD 'publication-qa-only' BYPASSRLS",
    );
    await db!.$executeRawUnsafe(
      "GRANT USAGE ON SCHEMA public TO publication_qa_server",
    );
    await db!.$executeRawUnsafe(
      "GRANT SELECT ON ALL TABLES IN SCHEMA public TO publication_qa_server",
    );
    await db!.$executeRawUnsafe(
      'GRANT UPDATE ON "User", "Banner", "BannerSourcePublication" TO publication_qa_server',
    );
    await db!.$executeRawUnsafe(
      'GRANT INSERT ON "BannerSourcePublication", "CuratorChange" TO publication_qa_server',
    );
    const connection = new URL(url!);
    connection.username = "publication_qa_server";
    connection.password = "publication-qa-only";
    server = new PrismaClient({
      datasourceUrl: connection.toString(),
      log: [],
    });
  });
  beforeEach(async () => {
    await cleanup();
    await db!.user.create({ data: { id: actorId, isCurator: true } });
    await importBannerDataset(db!, baseline);
    const banner = await firstBanner();
    await db!.summonLineup.create({
      data: {
        bannerId: banner.id,
        sourceKey: "publication-qa-lineup",
        name: "Preserved lineup",
        startsAt: banner.startsAt,
        sourceRegion: "JP",
        evidenceUrl: sourceUrls[0]!,
        featured: { create: { servantId, soloRateUp: true } },
      },
    });
    const proposal = map(report, [0, 1]);
    const snapshot = await previewBannerSourceIdentities(
      db!,
      report,
      baseline,
      proposal,
    );
    await registerBannerSourceIdentities(db!, actorId, report, baseline, {
      version: 1,
      reason: "Reviewed source identities",
      bindings: snapshot.mappings.map((row, index) => ({
        ...proposal.mappings[index]!,
        bannerId: row.bannerId!,
        expectedDatabaseFingerprint: row.databaseFingerprint!,
      })),
    });
  });
  afterEach(cleanup);
  afterAll(async () => {
    await server?.$disconnect();
    if (db) {
      await db.$executeRawUnsafe("DROP OWNED BY publication_qa_server");
      await db.$executeRawUnsafe("DROP ROLE publication_qa_server");
      await db.$disconnect();
    }
  });

  it("publishes reviewed values by existing ID and exposes them through the public reader", async () => {
    const before = await firstBanner(),
      revision = await getCuratorRevision(db!);
    const input = await review();
    const preview = await previewBannerSourcePublication(
      db!,
      report,
      baseline,
      map(),
      ["SOURCE", "NAME"],
    );
    expect(preview.mappings[0]!.status).toBe("READY_TO_PUBLISH");
    expect(await firstBanner()).toEqual(before);
    expect(
      await publishBannerSourceValues(server, actorId, report, baseline, input),
    ).toEqual({ published: 1, unchanged: 0 });
    const after = await firstBanner();
    expect(after).toMatchObject({
      id: before.id,
      sourceKey: before.sourceKey,
      name: expectedPickupName,
      sourceUrl: sourceUrls[0],
      startsAt: before.startsAt,
      endsAt: before.endsAt,
      hidden: before.hidden,
      familyId: before.familyId,
      featured: before.featured,
      summonLineups: before.summonLineups,
    });
    expect(await getCuratorRevision(db!)).toBe(revision + 1);
    const visible = await bannerRouter
      .createCaller({ db: db!, session: null, headers: new Headers() })
      .upcoming({ from: new Date("2027-01-01"), to: new Date("2027-01-20") });
    const entry = visible.find((item) => item.id === before.id)!;
    expect(entry).toMatchObject({
      name: expectedPickupName,
      sourceUrl: sourceUrls[0],
      sourceKey: before.sourceKey,
    });
    expect(entry).not.toHaveProperty("sourcePublication");
    expect(entry.summonLineups[0]!.id).toBe(before.summonLineups[0]!.id);
  });

  it("makes an identical acceptance retry a no-op without timestamp or audit changes", async () => {
    const input = await review();
    await publishBannerSourceValues(db!, actorId, report, baseline, input);
    const banner = await firstBanner(),
      owner = await db!.bannerSourcePublication.findUnique({
        where: { bannerId: banner.id },
      });
    const audits = await db!.curatorChange.count({ where: { actorId } });
    expect(
      await publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).toEqual({ published: 0, unchanged: 1 });
    expect(await firstBanner()).toEqual(banner);
    expect(
      await db!.bannerSourcePublication.findUnique({
        where: { bannerId: banner.id },
      }),
    ).toEqual(owner);
    expect(await db!.curatorChange.count({ where: { actorId } })).toBe(audits);
  });

  it("does not mistake changed ownership metadata for an unchanged retry", async () => {
    const input = await review();
    await publishBannerSourceValues(db!, actorId, report, baseline, input);
    await db!.bannerSourcePublication.update({
      where: { bannerId: input.bindings[0]!.bannerId },
      data: { ownedFields: ["NAME"] },
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(),
    );
    expect(
      await db!.bannerSourcePublication.findUnique({
        where: { bannerId: input.bindings[0]!.bannerId },
      }),
    ).toMatchObject({ revision: 2, ownedFields: ["NAME", "SOURCE"] });
  });

  it("keeps registration separate from ownership and preserves ordinary sheet behavior before handoff", async () => {
    expect(await db!.bannerSourcePublication.count()).toBe(0);
    const changed = structuredClone(baseline);
    changed.banners[0]!.servants[0]!.soloRateUp = false;
    await importBannerDataset(db!, changed);
    expect((await firstBanner()).featured[0]!.soloRateUp).toBe(false);
  });

  it("prevents sheet replay from restoring old names or source metadata after handoff", async () => {
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(),
    );
    const before = await firstBanner();
    const stale = structuredClone(baseline);
    stale.banners[0]!.status = "CONFIRMED_EN";
    stale.banners[0]!.sourceSchedule = "NA";
    await importBannerDataset(db!, stale);
    expect(await firstBanner()).toEqual(before);
  });

  it("serializes publication against a sheet update without overwriting accepted values", async () => {
    const input = await review();
    const incoming = structuredClone(baseline);
    incoming.banners[0]!.status = "CONFIRMED_EN";
    incoming.banners[0]!.sourceSchedule = "NA";
    const results = await Promise.allSettled([
      publishBannerSourceValues(db!, actorId, report, baseline, input),
      importBannerDataset(db!, incoming),
    ]);
    expect(results[1].status).toBe("fulfilled");
    const banner = await firstBanner();
    if (results[0].status === "fulfilled") {
      expect(banner).toMatchObject({
        sourceUrl: sourceUrls[0],
        status: "PROJECTED",
        sourceRegion: "JP_PROJECTED",
      });
      expect(
        await db!.bannerSourcePublication.findUnique({
          where: { bannerId: banner.id },
        }),
      ).not.toBeNull();
    } else {
      expect(results[0].reason).toMatchObject({ code: "CONFLICT" });
      expect(banner).toMatchObject({
        name: baseline.banners[0]!.name,
        status: "OFFICIAL",
        sourceRegion: "NA",
      });
      expect(
        await db!.bannerSourcePublication.findUnique({
          where: { bannerId: banner.id },
        }),
      ).toBeNull();
    }
  });

  it("protects only accepted groups, leaving unowned source metadata available to the sheet", async () => {
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(["NAME"]),
    );
    const before = await firstBanner();
    const incoming = structuredClone(baseline);
    incoming.banners[0]!.status = "CONFIRMED_EN";
    incoming.banners[0]!.sourceSchedule = "NA";
    await importBannerDataset(db!, incoming);
    expect(await firstBanner()).toMatchObject({
      id: before.id,
      name: before.name,
      status: "OFFICIAL",
      sourceRegion: "NA",
    });
  });

  it.each(["TIMING", "ROSTER"])(
    "holds %s without inventing missing evidence",
    async (field) => {
      const before = await firstBanner();
      const preview = await previewBannerSourcePublication(
        db!,
        report,
        baseline,
        map(),
        [field],
      );
      expect(preview.mappings[0]).toMatchObject({
        status: "HELD",
        fieldPublicationAllowed: false,
      });
      await expect(
        publishBannerSourceValues(
          db!,
          actorId,
          report,
          baseline,
          await review([field]),
        ),
      ).rejects.toMatchObject(
        field === "TIMING" ? { name: "ZodError" } : { code: "CONFLICT" },
      );
      expect(await firstBanner()).toEqual(before);
      expect(await db!.bannerSourcePublication.count()).toBe(0);
    },
  );

  it("cannot publish an unregistered identity or create a replacement banner", async () => {
    const input = await review();
    const before = await firstBanner();
    await db!.bannerSourceIdentity.delete({
      where: { sourceKey: `${alias}-0` },
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await firstBanner()).toEqual(before);
    expect(
      await db!.banner.count({
        where: { sourceKey: { in: baseline.banners.map(bannerSourceKey) } },
      }),
    ).toBe(2);
  });

  it("rejects stale banner state and revoked curator access", async () => {
    const input = await review();
    await db!.banner.update({
      where: { id: input.bindings[0]!.bannerId },
      data: { hidden: true },
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await db!.user.update({
      where: { id: actorId },
      data: { isCurator: false },
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("records new reviewed evidence without rewriting the immutable identity binding", async () => {
    const oldInput = await review();
    await publishBannerSourceValues(db!, actorId, report, baseline, oldInput);
    const binding = await db!.bannerSourceIdentity.findUnique({
      where: { sourceKey: `${alias}-0` },
    });
    const changed = await sourceReport("<p>告知内容の追記です。</p>");
    const next = await review(["NAME", "SOURCE"], changed);
    await publishBannerSourceValues(db!, actorId, changed, baseline, next);
    expect(
      await db!.bannerSourceIdentity.findUnique({
        where: { sourceKey: `${alias}-0` },
      }),
    ).toEqual(binding);
    expect(
      await db!.bannerSourcePublication.findUnique({
        where: { bannerId: next.bindings[0]!.bannerId },
      }),
    ).toMatchObject({
      revision: 2,
      articleContentHash: map(changed).mappings[0]!.articleContentHash,
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, oldInput),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("does not silently relinquish an already-owned field", async () => {
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(),
    );
    await expect(
      publishBannerSourceValues(
        db!,
        actorId,
        report,
        baseline,
        await review(["NAME"]),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("can extend ownership only with a fresh review of all accepted fields", async () => {
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(["SOURCE"]),
    );
    const input = await review(["NAME", "SOURCE"]);
    expect(input.bindings[0]!.expectedPublicationRevision).toBe(1);
    await publishBannerSourceValues(db!, actorId, report, baseline, input);
    expect(
      await db!.bannerSourcePublication.findUnique({
        where: { bannerId: input.bindings[0]!.bannerId },
      }),
    ).toMatchObject({ revision: 2, ownedFields: ["NAME", "SOURCE"] });
    const before = await firstBanner();
    await importBannerDataset(db!, baseline);
    expect(await firstBanner()).toEqual(before);
  });

  it("does not silently transfer publication ownership to another registered alias", async () => {
    await publishBannerSourceValues(
      db!,
      actorId,
      report,
      baseline,
      await review(),
    );
    const proposal = map();
    proposal.mappings[0]!.sourceKey = `${alias}-alternative`;
    const snapshot = await previewBannerSourceIdentities(
      db!,
      report,
      baseline,
      proposal,
    );
    await registerBannerSourceIdentities(db!, actorId, report, baseline, {
      version: 1,
      reason: "Independent alias review",
      bindings: [
        {
          ...proposal.mappings[0]!,
          bannerId: snapshot.mappings[0]!.bannerId!,
          expectedDatabaseFingerprint:
            snapshot.mappings[0]!.databaseFingerprint!,
        },
      ],
    });
    const preview = await previewBannerSourcePublication(
      db!,
      report,
      baseline,
      proposal,
      ["NAME", "SOURCE"],
    );
    expect(preview.mappings[0]!.issues).toContain(
      "PUBLICATION_OWNED_BY_ANOTHER_IDENTITY",
    );
    const input = await review();
    input.bindings[0]!.sourceKey = `${alias}-alternative`;
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerSourcePublication.findUnique({
        where: { bannerId: input.bindings[0]!.bannerId },
      }),
    ).toMatchObject({ sourceKey: `${alias}-0`, revision: 1 });
  });

  it("accepts exactly one competing first publication", async () => {
    const [name, source] = await Promise.all([
      review(["NAME"]),
      review(["SOURCE"]),
    ]);
    const results = await Promise.allSettled([
      publishBannerSourceValues(db!, actorId, report, baseline, name),
      publishBannerSourceValues(db!, actorId, report, baseline, source),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const loser = results.find((result) => result.status === "rejected")!;
    expect(loser.reason).toMatchObject({ code: "CONFLICT" });
    const winner = results.findIndex((result) => result.status === "fulfilled");
    const banner = await firstBanner();
    const owner = await db!.bannerSourcePublication.findUniqueOrThrow({
      where: { bannerId: banner.id },
    });
    expect(owner).toMatchObject({
      revision: 1,
      ownedFields: winner === 0 ? ["NAME"] : ["SOURCE"],
    });
    expect(banner).toMatchObject(
      winner === 0
        ? { name: expectedPickupName, sourceUrl: null }
        : { name: "Publication QA A", sourceUrl: sourceUrls[0] },
    );
    expect(
      await db!.curatorChange.count({
        where: { actorId, action: "PUBLISH_JP_BANNER_SOURCE" },
      }),
    ).toBe(1);
  });

  it("rolls back every row in a batch when a later target is stale", async () => {
    const input = await review(["NAME", "SOURCE"], report, [0, 1]);
    const before = await firstBanner();
    await db!.banner.update({
      where: { id: input.bindings[1]!.bannerId },
      data: { hidden: true },
    });
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await firstBanner()).toEqual(before);
    expect(await db!.bannerSourcePublication.count()).toBe(0);
  });

  it("rolls back ownership and values when audit insertion fails", async () => {
    const input = await review(),
      before = await firstBanner();
    await db!
      .$executeRaw`ALTER TABLE "CuratorChange" ADD CONSTRAINT "publication_qa_audit_failure" CHECK ("action" <> 'PUBLISH_JP_BANNER_SOURCE') NOT VALID`;
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toThrow();
    expect(await firstBanner()).toEqual(before);
    expect(await db!.bannerSourcePublication.count()).toBe(0);
  });

  it("holds official Global overlays without changing their dates", async () => {
    const input = await review(),
      banner = await firstBanner();
    await db!.event.create({
      data: {
        id: "publication-qa-anchor",
        sourceKey: "publication-qa-anchor",
        name: "QA Global event",
        type: "CAMPAIGN",
        startsAt: banner.startsAt,
        status: "OFFICIAL",
        sourceRegion: "NA",
      },
    });
    await db!.globalEventCandidate.create({
      data: {
        id: "publication-qa-candidate",
        sourceKind: "PUBLISHER_ANNOUNCEMENT",
        sourceRecordId: "publication-qa-candidate",
        sourceUrl: sourceUrls[0]!,
        retrievedAt: new Date(),
        contentHash: `sha256:${"a".repeat(64)}`,
        assessmentHash: "b".repeat(64),
        name: "QA source",
        reasons: [],
        snapshot: {},
      },
    });
    const overlay = await db!.bannerDateOverlay.create({
      data: {
        bannerId: banner.id,
        anchorEventId: "publication-qa-anchor",
        candidateId: "publication-qa-candidate",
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
    await expect(
      publishBannerSourceValues(db!, actorId, report, baseline, input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db!.bannerDateOverlay.findUnique({
        where: { bannerId: banner.id },
      }),
    ).toEqual(overlay);
  });

  it("enforces a binding's banner ID at the database boundary", async () => {
    const second = await db!.banner.findUniqueOrThrow({
      where: { sourceKey: bannerSourceKey(baseline.banners[1]!) },
    });
    await expect(
      db!.bannerSourcePublication.create({
        data: {
          bannerId: second.id,
          sourceKey: `${alias}-0`,
          ownedFields: ["NAME"],
          revision: 1,
          articleContentHash: "a".repeat(64),
          periodEvidenceHash: "b".repeat(64),
          publishedContentHash: "c".repeat(64),
        },
      }),
    ).rejects.toThrow();
  });

  it.each(["anon", "authenticated"])(
    "denies %s reads and writes even with temporary table grants",
    async (role) => {
      const input = await review();
      await publishBannerSourceValues(db!, actorId, report, baseline, input);
      const owner = await db!.bannerSourcePublication.findUniqueOrThrow({
        where: { bannerId: input.bindings[0]!.bannerId },
      });
      const second = await db!.banner.findUniqueOrThrow({
        where: { sourceKey: bannerSourceKey(baseline.banners[1]!) },
      });
      await expect(
        db!.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(
            `GRANT SELECT, INSERT, UPDATE ON "BannerSourcePublication" TO ${role}`,
          );
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
          expect(await tx.bannerSourcePublication.findMany()).toEqual([]);
          expect(
            await tx.bannerSourcePublication.updateMany({
              data: { revision: 99 },
            }),
          ).toEqual({ count: 0 });
          return tx.bannerSourcePublication.create({
            data: {
              bannerId: second.id,
              sourceKey: `${alias}-1`,
              ownedFields: ["NAME"],
              revision: 1,
              articleContentHash: owner.articleContentHash,
              periodEvidenceHash: owner.periodEvidenceHash,
              publishedContentHash: owner.publishedContentHash,
            },
          });
        }),
      ).rejects.toThrow("row-level security");
      expect(
        await db!.bannerSourcePublication.findUnique({
          where: { bannerId: owner.bannerId },
        }),
      ).toEqual(owner);
    },
  );
});
