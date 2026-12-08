import { beforeEach, afterEach, afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import {
  rosterReport,
  rosterMap,
  rosterBaseline,
  rosterCatalogue,
  rosterBody,
} from "./roster-publication-fixture";
import { importBannerDataset } from "~/server/services/banner-import";
import { bannerSourceKey } from "~/server/services/banner-dataset";
import {
  previewBannerSourceIdentities,
  registerBannerSourceIdentities,
} from "~/server/services/banner-source-identity";
import {
  previewBannerSourcePublication,
  publishBannerSourceValues,
} from "~/server/services/banner-source-publication";
import { bannerRouter } from "~/server/api/routers/banner";
import { getCuratorRevision } from "~/server/api/routers/timeline";
import { plannerStateRouter } from "~/server/api/routers/planner-state";
import { createEmptyPlannerStatePayload } from "~/app/timeline/_lib/planner-state";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";
import { curatorSourceAuthority } from "~/server/services/global-source-authority";
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw Error("Disposable roster database required");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const actorId = "roster-publication-curator";
const key = bannerSourceKey(rosterBaseline.banners[0]!);
const alias = "publisher:JP:pickup:roster-qa";
const fields = ["ROSTER", "SOURCE"];
async function banner() {
  return db!.banner.findUniqueOrThrow({
    where: { sourceKey: key },
    include: {
      featured: { orderBy: { servantId: "asc" } },
      sourcePublication: true,
      summonLineups: true,
    },
  });
}
async function clean() {
  await db!.bannerSourcePublication.deleteMany({ where: { sourceKey: alias } });
  await db!.bannerSourceIdentity.deleteMany({ where: { sourceKey: alias } });
  await db!.curatorChange.deleteMany({ where: { actorId } });
  await db!.banner.deleteMany({ where: { sourceKey: key } });
  await db!.user.deleteMany({ where: { id: actorId } });
  await db!.servant.deleteMany({
    where: { id: { in: rosterCatalogue.map((s) => s.collectionNo) } },
  });
}
async function prepare(acknowledgeRemovedTargets = false, body = rosterBody) {
  const report = await rosterReport(body);
  const map = rosterMap(report);
  map.mappings[0]!.rosterReview!.acknowledgeRemovedTargets =
    acknowledgeRemovedTargets;
  const identity = await previewBannerSourceIdentities(
    db!,
    report,
    rosterBaseline,
    map,
  );
  await registerBannerSourceIdentities(db!, actorId, report, rosterBaseline, {
    version: 1,
    reason: "Reviewed complete source pickup list and legacy target",
    bindings: [
      {
        ...map.mappings[0],
        bannerId: identity.mappings[0]!.bannerId,
        expectedDatabaseFingerprint: identity.mappings[0]!.databaseFingerprint,
      },
    ],
  });
  const preview = await previewBannerSourcePublication(
    db!,
    report,
    rosterBaseline,
    map,
    fields,
  );
  const row = preview.mappings[0]!;
  return {
    report,
    map,
    preview,
    input: {
      version: 1,
      reason: "Reviewed complete source pickup list and standard rate rules",
      bindings: [
        {
          ...map.mappings[0],
          bannerId: row.bannerId,
          expectedDatabaseFingerprint: row.databaseFingerprint,
          fields,
          expectedPublicationRevision: row.publicationRevision,
        },
      ],
    },
  };
}

describe.skipIf(!db)(
  "announcement roster publication through production writers",
  () => {
    beforeEach(async () => {
      await clean();
      await db!.user.create({ data: { id: actorId, isCurator: true } });
      await importBannerDataset(db!, rosterBaseline);
      for (const s of rosterCatalogue)
        await db!.servant.upsert({
          where: { id: s.collectionNo },
          create: {
            id: s.collectionNo,
            name: s.name,
            rarity: s.rarity,
            className: s.className,
          },
          update: { name: s.name, rarity: s.rarity, className: s.className },
        });
    });
    afterEach(clean);
    afterAll(async () => {
      await db?.$disconnect();
    });
    it("publishes the complete source list, survives stale sheet imports and repeats without writes", async () => {
      const before = await banner();
      const p = await prepare();
      expect(p.preview.mappings[0]!.status).toBe("READY_TO_PUBLISH");
      const revision = await getCuratorRevision(db!);
      expect((await banner()).featured).toEqual(before.featured);
      expect(
        await publishBannerSourceValues(
          db!,
          actorId,
          p.report,
          rosterBaseline,
          p.input,
        ),
      ).toEqual({ published: 1, unchanged: 0 });
      expect(await getCuratorRevision(db!)).toBe(revision + 1);
      const applied = await banner();
      const visible = await bannerRouter
        .createCaller({ db: db!, session: null, headers: new Headers() })
        .upcoming({ from: new Date("2028-01-23"), to: new Date("2028-02-14") });
      expect(
        visible
          .find((row) => row.id === before.id)!
          .featured.map((member) => member.servantId)
          .sort((a, b) => a - b),
      ).toEqual([348, 462, 463]);
      expect(visible[0]).not.toHaveProperty("sourcePublication");
      expect(applied.id).toBe(before.id);
      expect(
        applied.featured.map(({ servantId, soloRateUp }) => ({
          servantId,
          soloRateUp,
        })),
      ).toEqual([
        { servantId: 348, soloRateUp: true },
        { servantId: 462, soloRateUp: true },
        { servantId: 463, soloRateUp: true },
      ]);
      const audits = await db!.curatorChange.count({ where: { actorId } });
      expect(
        await publishBannerSourceValues(
          db!,
          actorId,
          p.report,
          rosterBaseline,
          p.input,
        ),
      ).toEqual({ published: 0, unchanged: 1 });
      expect(await banner()).toEqual(applied);
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(
        audits,
      );
      const stale = structuredClone(rosterBaseline);
      Object.assign(stale.banners[0]!.servants[0]!, {
        name: "Incorrect sheet name",
        rarity: 4,
        class: "Lancer",
      });
      stale.banners[0]!.summonLineups = [
        {
          sourceKey: "injected-sheet-lineup",
          name: "Stale sheet lineup",
          startsAt: "2028-01-23T04:00:00Z",
          endsAt: null,
          sourceRegion: "JP",
          evidenceUrl: "https://news.fate-go.jp/2026/roster_qa_pu/",
          servants: [{ servantId: 462, soloRateUp: true }],
        },
      ];
      const imported = await importBannerDataset(db!, stale);
      expect(imported.heldLineupChanges).toEqual([
        {
          bannerId: before.id,
          sourceKey: key,
          reason: "ROSTER_OWNED_LINEUP_REQUIRES_REVIEW",
        },
      ]);
      expect((await banner()).summonLineups).toEqual([]);
      expect((await banner()).featured).toEqual(applied.featured);
      expect((await banner()).id).toBe(before.id);
      expect(
        await db!.servant.findUnique({ where: { id: 462 } }),
      ).toMatchObject({ name: "花咲翁", rarity: 5, className: "caster" });
    });
    it("reports removals and preserves the stored plan target instead of retargeting", async () => {
      const before = await banner();
      await db!.bannerServant.create({
        data: { bannerId: before.id, servantId: 17, soloRateUp: true },
      });
      const payload = createEmptyPlannerStatePayload();
      payload.summonSessions = [
        createSummonSession(
          {
            day: "2028-01-24",
            status: "PLANNED",
            banner: { id: before.id, name: before.name, lineupKey: before.id },
            target: {
              servantId: 17,
              name: "Lancer Cu Chulainn",
              startingNp: 0,
              rate: 0.04,
              rateKind: "STANDARD_PRESET",
              rateEvidenceUrl: null,
              guaranteedEligible: false,
            },
            startingGuaranteedCount: 0,
            startingBonusCount: 0,
            spending: {
              multis: 1,
              quartzSingles: 0,
              tickets: 0,
              fragmentsConverted: 0,
            },
            result: null,
          },
          { id: "existing-plan", now: "2026-11-05T00:00:00.000Z" },
        ),
      ];
      const player = plannerStateRouter.createCaller({
        db: db!,
        headers: new Headers(),
        session: { user: { id: actorId }, expires: "2099-01-01T00:00:00Z" },
      });
      await player.save({ payload, expectedRevision: null });
      const stored = await player.get();
      await expect(prepare()).rejects.toMatchObject({ code: "CONFLICT" });
      const p = await prepare(
        true,
        rosterBody.replace("張角", "クー・フーリン(キャスター)"),
      );
      expect(p.preview.mappings[0]!.removedTargetServantIds).toEqual([17]);
      await publishBannerSourceValues(
        db!,
        actorId,
        p.report,
        rosterBaseline,
        p.input,
      );
      expect((await banner()).featured.map((m) => m.servantId)).toEqual([
        38, 462, 463,
      ]);
      expect(await player.get()).toEqual(stored);
    });
    it("rolls member replacement, owner and audit back when the transaction receipt fails", async () => {
      const p = await prepare();
      const before = await banner();
      const audits = await db!.curatorChange.count({ where: { actorId } });
      await expect(
        publishBannerSourceValues(
          db!,
          actorId,
          p.report,
          rosterBaseline,
          p.input,
          {
            beforeWrite: async () => {
              await Promise.resolve();
            },
            afterWrite: async () => {
              throw Error("receipt unavailable");
            },
          },
        ),
      ).rejects.toThrow("receipt unavailable");
      expect(await banner()).toEqual(before);
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(
        audits,
      );
    });
    it.each(["hidden", "official", "lineup", "catalogue", "target drift"])(
      "holds %s changes since review",
      async (kind) => {
        const p = await prepare();
        const b = await banner();
        if (kind === "hidden")
          await db!.banner.update({
            where: { id: b.id },
            data: { hidden: true },
          });
        if (kind === "official")
          await db!.banner.update({
            where: { id: b.id },
            data: { status: "OFFICIAL" },
          });
        if (kind === "lineup")
          await db!.summonLineup.create({
            data: {
              bannerId: b.id,
              sourceKey: "roster-qa-lineup",
              name: "Existing pickup lineup",
              startsAt: b.startsAt,
              sourceRegion: "JP",
              evidenceUrl: "https://news.fate-go.jp/2026/roster_qa_pu/",
            },
          });
        if (kind === "catalogue")
          await db!.servant.update({ where: { id: 348 }, data: { rarity: 4 } });
        if (kind === "target drift")
          await db!.banner.update({
            where: { id: b.id },
            data: { name: "New target name" },
          });
        const before = await banner();
        await expect(
          publishBannerSourceValues(
            db!,
            actorId,
            p.report,
            rosterBaseline,
            p.input,
          ),
        ).rejects.toMatchObject({ code: "CONFLICT" });
        expect(await banner()).toEqual(before);
      },
    );
    it("does not grant roster adoption to automatic importer authority", async () => {
      const report = await rosterReport();
      const map = rosterMap(report);
      const preview = await previewBannerSourceIdentities(
        db!,
        report,
        rosterBaseline,
        map,
      );
      await expect(
        registerBannerSourceIdentities(
          db!,
          curatorSourceAuthority(actorId),
          report,
          rosterBaseline,
          {
            version: 1,
            reason: "Must require manual review",
            bindings: [
              {
                ...map.mappings[0],
                bannerId: preview.mappings[0]!.bannerId,
                expectedDatabaseFingerprint:
                  preview.mappings[0]!.databaseFingerprint,
              },
            ],
          },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
    it("rejects changed article evidence between review and acceptance", async () => {
      const p = await prepare();
      const drifted = await rosterReport(rosterBody + "<p>Updated notice.</p>");
      const before = await banner();
      await expect(
        publishBannerSourceValues(
          db!,
          actorId,
          drifted,
          rosterBaseline,
          p.input,
        ),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await banner()).toEqual(before);
    });

    it("enforces roster ownership fields in PostgreSQL, including provenance and uniqueness", async () => {
      const p = await prepare();
      await publishBannerSourceValues(
        db!,
        actorId,
        p.report,
        rosterBaseline,
        p.input,
      );
      for (const ownedFields of [
        ["ROSTER"],
        ["ROSTER", "SOURCE", "ROSTER"],
        ["ROSTER", "SOURCE", "UNKNOWN"],
      ]) {
        await expect(
          db!.bannerSourcePublication.update({
            where: { bannerId: p.preview.mappings[0]!.bannerId! },
            data: { ownedFields },
          }),
        ).rejects.toThrow();
      }
      expect((await banner()).sourcePublication!.ownedFields).toEqual([
        "ROSTER",
        "SOURCE",
      ]);
    });
  },
);
