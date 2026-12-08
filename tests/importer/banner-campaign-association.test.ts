import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import {
  parseJpBannerArticle,
  inventoryJpBannerAnnouncements,
} from "~/server/services/jp-banner-inventory";
import {
  jpCampaignLinkEvidence,
  previewJpCampaignAssociations,
  applyJpCampaignAssociations,
} from "~/server/services/banner-campaign-association";
import { syncJpAnnouncementBanners } from "~/server/services/jp-banner-initialization";
import { curatorSourceAuthority } from "~/server/services/global-source-authority";
import { bannerAnchorSourceFactsHash } from "~/server/services/banner-family-timing-reference";
const root = "https://news.fate-go.jp/2024/river_festival/";
const urls = [
  "https://news.fate-go.jp/2024/river_first/",
  "https://news.fate-go.jp/2024/river_second/",
];
function reports() {
  const parent = parseJpBannerArticle(
    `<div class="article"><h2 class="title">River Festival</h2><p>Event</p>${urls.map((url) => `<a href="${url}">ピックアップ召喚</a>`).join("")}</div>`,
    root,
  );
  const children = urls.map((url, i) =>
    parseJpBannerArticle(
      `<div class="article"><h2 class="title">River Festival ピックアップ召喚</h2><p>「ピックアップ召喚」期間 2024年11月${15 + i * 2}日 18:00～11月25日 12:59</p><p>聖晶石召喚(有償、無償問わず)</p><a href="${root}">Event</a></div>`,
      url,
    ),
  );
  return [
    {
      status: "succeeded",
      articleFailures: [],
      articles: [parent, ...children].map((inspection) => ({
        url: inspection.url,
        inspection,
      })),
    },
  ] as unknown as Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>[];
}
it("uses reciprocal links and positive summon-format evidence rather than notice suffixes or the absence of paid wording", () => {
  const source = reports();
  expect(
    jpCampaignLinkEvidence(source)[0]?.children.map((child) => child.sourceUrl),
  ).toEqual(urls);
  const oneWay = reports();
  oneWay[0]!.articles[1]!.inspection!.linkedArticles = [];
  expect(jpCampaignLinkEvidence(oneWay)).toEqual([]);
  const unknown = reports();
  unknown[0]!.articles[1]!.inspection!.evidenceBlocks = ["ピックアップ召喚"];
  expect(jpCampaignLinkEvidence(unknown)).toEqual([]);
  const paid = reports();
  paid[0]!.articles[1]!.inspection!.restrictionEvidence = {
    basis: "TITLE_HINT",
    terms: ["有償"],
  };
  expect(jpCampaignLinkEvidence(paid)).toEqual([]);
});
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw Error("Disposable database only");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const actor = "qa-association-actor",
  family = "qa-association-family",
  eventId = "qa-association-event";
async function clean() {
  if (!db) return;
  const parents = await db.bannerSourceIdentity.findMany({
    where: { banner: { familyId: family } },
    select: { campaignKey: true },
  });
  await db.curatorChange.deleteMany({ where: { actorId: actor } });
  await db.bannerSourcePublication.deleteMany({
    where: { banner: { familyId: family } },
  });
  await db.bannerSourceIdentity.deleteMany({
    where: { banner: { familyId: family } },
  });
  await db.banner.deleteMany({ where: { familyId: family } });
  await db.bannerCampaign.deleteMany({
    where: {
      sourceKey: {
        in: parents.flatMap((p) => (p.campaignKey ? [p.campaignKey] : [])),
      },
      pickups: { none: {} },
    },
  });
  await db.bannerFamilyTimingAnchor.deleteMany({ where: { familyId: family } });
  await db.event.deleteMany({ where: { familyId: family } });
  await db.eventFamily.deleteMany({ where: { id: family } });
}
describe.skipIf(!db)("source campaign association persistence", () => {
  beforeEach(async () => {
    await clean();
    await db!.user.upsert({
      where: { id: actor },
      create: { id: actor, isCurator: true },
      update: { isCurator: true },
    });
    await db!.eventFamily.create({
      data: { id: family, sourceKey: family, name: "River Festival" },
    });
    const event = await db!.event.create({
      data: {
        id: eventId,
        familyId: family,
        sourceKey: eventId,
        name: "River Festival",
        type: "MAIN_EVENT",
        startsAtPrecision: "EXACT",
        endsAtPrecision: "EXACT",
        startsAt: new Date("2026-11-13T04:00Z"),
        endsAt: new Date("2026-11-30T03:59Z"),
        status: "PROJECTED",
        sourceRegion: "JP",
        sourceUrl: root,
        sourceStartsAt: new Date("2024-11-13T09:00Z"),
        sourceStartsAtPrecision: "EXACT",
      },
    });
    await db!.bannerFamilyTimingAnchor.create({
      data: {
        familyId: family,
        anchorEventId: eventId,
        jpResetDay: new Date("2024-11-13"),
        naResetDay: new Date("2026-11-13"),
        referenceStartsAt: event.startsAt,
        sourceFactsHash: bannerAnchorSourceFactsHash(event),
        factsHash: "f".repeat(64),
        sourceUrl: root,
      },
    });
    await db!.banner.createMany({
      data: urls.map((_, i) => ({
        id: `qa-association-banner-${i}`,
        sourceKey: `qa-association-banner-${i}`,
        familyId: family,
        name: `River Festival Banner ${i + 1}`,
        startsAt: new Date(`2026-11-${15 + i * 2}T00:00Z`),
        endsAt: new Date("2026-11-25T00:00Z"),
        startsAtPrecision: "DATE_ONLY",
        endsAtPrecision: "DATE_ONLY",
        status: "PROJECTED",
        sourceRegion: "JP_PROJECTED",
      })),
    });
  });
  afterEach(clean);
  afterAll(async () => {
    if (db) {
      await clean();
      await db.user.deleteMany({ where: { id: actor } });
      await db.$disconnect();
    }
  });
  it("associates independently named notices once without changing banners or publication ownership", async () => {
    const source = reports(),
      before = await db!.banner.findMany({
        where: { familyId: family },
        orderBy: { id: "asc" },
      });
    const preview = await previewJpCampaignAssociations(db!, source);
    expect(preview.bindings).toHaveLength(2);
    expect(
      await applyJpCampaignAssociations(
        db!,
        actor,
        source,
        preview.fingerprint,
      ),
    ).toMatchObject({ changed: 2, held: [] });
    expect(
      await db!.banner.findMany({
        where: { familyId: family },
        orderBy: { id: "asc" },
      }),
    ).toEqual(before);
    expect(
      await db!.bannerSourcePublication.count({
        where: { banner: { familyId: family } },
      }),
    ).toBe(0);
    const repeat = await previewJpCampaignAssociations(db!, source);
    expect(
      await applyJpCampaignAssociations(db!, actor, source, repeat.fingerprint),
    ).toMatchObject({ changed: 0, unchanged: 2 });
    expect(
      await db!.curatorChange.count({
        where: { actorId: actor, action: "ASSOCIATE_BANNER_CAMPAIGN" },
      }),
    ).toBe(2);
  });
  it("rejects stale targets and rolls back association when audit insertion fails", async () => {
    const source = reports(),
      p = await previewJpCampaignAssociations(db!, source);
    await db!.banner.update({
      where: { id: "qa-association-banner-0" },
      data: { hidden: true },
    });
    await expect(
      applyJpCampaignAssociations(db!, actor, source, p.fingerprint),
    ).rejects.toThrow("changed");
    expect(
      await db!.bannerSourceIdentity.count({
        where: { banner: { familyId: family } },
      }),
    ).toBe(0);
    await db!.banner.update({
      where: { id: "qa-association-banner-0" },
      data: { hidden: false },
    });
    const fresh = await previewJpCampaignAssociations(db!, source);
    await db!.$executeRawUnsafe(
      `ALTER TABLE "CuratorChange" ADD CONSTRAINT qa_association_audit_failure CHECK ("action" <> 'ASSOCIATE_BANNER_CAMPAIGN' OR "actorId" <> 'qa-association-actor')`,
    );
    try {
      await expect(
        applyJpCampaignAssociations(db!, actor, source, fresh.fingerprint),
      ).rejects.toThrow();
      expect(
        await db!.bannerSourceIdentity.count({
          where: { banner: { familyId: family } },
        }),
      ).toBe(0);
    } finally {
      await db!.$executeRawUnsafe(
        'ALTER TABLE "CuratorChange" DROP CONSTRAINT qa_association_audit_failure',
      );
    }
  });
  it("extends one accepted parent without replacing its identity or taking ownership", async () => {
    const source = reports(),
      children = jpCampaignLinkEvidence(source)[0]!.children;
    await db!.bannerCampaign.create({
      data: {
        sourceKey: "qa-association-parent",
        name: "Accepted English title",
        sourceRegion: "JP",
      },
    });
    await db!.bannerSourceIdentity.create({
      data: {
        sourceKey: "publisher:JP:pickup:qa-association-existing",
        bannerId: "qa-association-banner-0",
        sourceUrl: urls[0]!,
        articleContentHash: children[0]!.articleContentHash,
        periodEvidenceHash: children[0]!.period.evidenceHash,
        campaignKey: "qa-association-parent",
      },
    });
    const before = await db!.bannerSourceIdentity.findUniqueOrThrow({
      where: { sourceKey: "publisher:JP:pickup:qa-association-existing" },
    });
    const preview = await previewJpCampaignAssociations(db!, source);
    expect(
      new Set(preview.bindings.map((binding) => binding.campaignKey)),
    ).toEqual(new Set(["qa-association-parent"]));
    expect(
      await applyJpCampaignAssociations(
        db!,
        actor,
        source,
        preview.fingerprint,
      ),
    ).toMatchObject({ changed: 1, unchanged: 1 });
    expect(
      await db!.bannerSourceIdentity.findUniqueOrThrow({
        where: { sourceKey: before.sourceKey },
      }),
    ).toEqual(before);
  });
  it("reconciles separate imported keys only when the reciprocal occurrence accounts for every member", async () => {
    const source = reports(),
      children = jpCampaignLinkEvidence(source)[0]!.children;
    for (let i = 0; i < 2; i++) {
      await db!.bannerCampaign.upsert({
        where: { sourceKey: `qa-association-parent-${i}` },
        update: {},
        create: {
          sourceKey: `qa-association-parent-${i}`,
          name: `Independent campaign ${i}`,
          sourceRegion: "JP",
        },
      });
      await db!.bannerSourceIdentity.create({
        data: {
          sourceKey: `publisher:JP:pickup:qa-association-${i}`,
          bannerId: `qa-association-banner-${i}`,
          sourceUrl: urls[i]!,
          articleContentHash: children[i]!.articleContentHash,
          periodEvidenceHash: children[i]!.period.evidenceHash,
          campaignKey: `qa-association-parent-${i}`,
        },
      });
    }
    const preview = await previewJpCampaignAssociations(db!, source);
    expect(preview.bindings).toHaveLength(2);
    expect(preview.held).toEqual([]);
    expect(
      await applyJpCampaignAssociations(
        db!,
        actor,
        source,
        preview.fingerprint,
      ),
    ).toMatchObject({ changed: 2 });
    const identities = await db!.bannerSourceIdentity.findMany({
      where: { banner: { familyId: family } },
    });
    expect(new Set(identities.map((i) => i.campaignKey)).size).toBe(1);
  });

  it("does not absorb another occurrence through an already shared campaign key", async () => {
    const source = reports(),
      children = jpCampaignLinkEvidence(source)[0]!.children;
    for (let i = 0; i < 2; i++) {
      const key = `qa-association-parent-${i}`;
      await db!.bannerCampaign.upsert({
        where: { sourceKey: key },
        update: {},
        create: { sourceKey: key, name: `Parent ${i}`, sourceRegion: "JP" },
      });
      await db!.bannerSourceIdentity.create({
        data: {
          sourceKey: `publisher:JP:pickup:qa-association-${i}`,
          bannerId: `qa-association-banner-${i}`,
          sourceUrl: urls[i]!,
          articleContentHash: children[i]!.articleContentHash,
          periodEvidenceHash: children[i]!.period.evidenceHash,
          campaignKey: key,
        },
      });
    }
    await db!.bannerSourceIdentity.create({
      data: {
        sourceKey: "publisher:JP:pickup:qa-association-unverified",
        bannerId: "qa-association-banner-0",
        sourceUrl: "https://news.fate-go.jp/2024/unverified/",
        articleContentHash: "a".repeat(64),
        periodEvidenceHash: "b".repeat(64),
        campaignKey: "qa-association-parent-0",
      },
    });
    const p = await previewJpCampaignAssociations(db!, source);
    expect(p.bindings).toEqual([]);
    expect(p.held).toEqual([
      { sourceUrl: root, reason: "CAMPAIGN_HAS_UNVERIFIED_MEMBERS" },
    ]);
  });
  it("groups accepted event references even when fresh notice links cannot prove the occurrence again", async () => {
    const source = reports(),
      children = jpCampaignLinkEvidence(source)[0]!.children;
    for (let i = 0; i < 2; i++) {
      const key = `publisher:JP:pickup:qa-association-accepted-${i}`;
      await db!.bannerSourceIdentity.create({
        data: {
          sourceKey: key,
          bannerId: `qa-association-banner-${i}`,
          sourceUrl: urls[i]!,
          articleContentHash: children[i]!.articleContentHash,
          periodEvidenceHash: children[i]!.period.evidenceHash,
        },
      });
      await db!.banner.update({
        where: { id: `qa-association-banner-${i}` },
        data: { name: `Translated unrelated label ${i}`, sourceUrl: urls[i] },
      });
      await db!.bannerSourcePublication.create({
        data: {
          bannerId: `qa-association-banner-${i}`,
          sourceKey: key,
          ownedFields: ["SOURCE", "TIMING"],
          articleContentHash: children[i]!.articleContentHash,
          periodEvidenceHash: children[i]!.period.evidenceHash,
          publishedContentHash: "a".repeat(64),
          timingAnchorFamilyId: family,
          timingAnchorRevision: 1,
          sourceStartsAt: new Date(children[i]!.period.startsAt!),
          sourceEndsAt: new Date(children[i]!.period.endsAt!),
          appliedAnchorStartsAt: new Date("2026-11-13T04:00Z"),
        },
      });
    }
    source[0]!.articles[0]!.inspection!.linkedArticles = [];
    const preview = await previewJpCampaignAssociations(db!, source);
    expect(preview.bindings).toHaveLength(2);
    expect(preview.held).toEqual([]);
    await applyJpCampaignAssociations(db!, actor, source, preview.fingerprint);
    expect(
      await db!.bannerCampaign.findUniqueOrThrow({ where: { eventId } }),
    ).toMatchObject({ eventId });
    const before = await db!.banner.findMany({
      where: { familyId: family },
      orderBy: { id: "asc" },
    });
    await db!.bannerSourcePublication.update({
      where: { bannerId: "qa-association-banner-0" },
      data: { timingAnchorRevision: 2 },
    });
    expect(
      (await previewJpCampaignAssociations(db!, source)).bindings,
    ).toHaveLength(0);
    expect(
      await db!.banner.findMany({
        where: { familyId: family },
        orderBy: { id: "asc" },
      }),
    ).toEqual(before);
  });
  it("runs source-first JP sync in dry-run and apply modes using the same saved responses", async () => {
    const documents = new Map(
      reports()[0]!.articles.map((article) => {
        const value = article.inspection!;
        return [
          article.url,
          `<div class="article"><h2 class="title">${value.title}</h2>${value.evidenceBlocks.map((block) => `<p>${block}</p>`).join("")}${value.linkedArticles.map((url) => `<a href="${url}">ピックアップ召喚</a>`).join("")}</div>`,
        ];
      }),
    );
    const collectSources = async () => [
      await inventoryJpBannerAnnouncements(
        { articleUrls: [root, ...urls] },
        {
          fetchFn: async (request) => {
            const key =
              request instanceof Request ? request.url : request.toString();
            const body = documents.get(key);
            if (!body) throw Error("Unexpected request");
            return new Response(body, {
              headers: { "content-type": "text/html" },
            });
          },
        },
      ),
    ];
    const authority = curatorSourceAuthority(actor),
      asOf = new Date("2026-11-13");
    const preview = await syncJpAnnouncementBanners(db!, authority, asOf, {
      collectSources,
      dryRun: true,
    });
    expect(preview.status).toBe("success");
    expect(preview.campaignAssociations).toMatchObject({
      changed: 0,
      wouldChange: 3,
    });
    expect(
      await db!.bannerSourceIdentity.count({
        where: { banner: { familyId: family } },
      }),
    ).toBe(0);
    const applied = await syncJpAnnouncementBanners(db!, authority, asOf, {
      collectSources,
    });
    expect(applied.status).toBe("success");
    expect(applied.campaignAssociations).toMatchObject({ changed: 2 });
  });
});
