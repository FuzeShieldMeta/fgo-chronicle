import { beforeEach, afterEach, afterAll, describe, it, expect } from "vitest";
import { type Prisma, PrismaClient } from "../../generated/prisma";
import {
  previewBannerSourceAdoptions,
  adoptBannerSourceIdentities,
  bannerSourceAdoptionMapSchema,
} from "~/server/services/banner-source-identity";
import {
  rosterReport,
  rosterMap,
  rosterCatalogue,
  rosterBody,
  rosterUrl,
} from "./roster-publication-fixture";
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw Error("Disposable DB only");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const actorId = "source-adoption-qa",
  bannerId = "source-adoption-target",
  familyId = "source-adoption-family";
const key = "opaque-legacy-key:already-moved-and-renamed";
const readBanner = () =>
  db!.banner.findUniqueOrThrow({
    where: { id: bannerId },
    include: { featured: true },
  });
async function proposal() {
  const report = await rosterReport();
  const m = rosterMap(report).mappings[0]!;
  const map = {
    version: 1 as const,
    bindings: [
      {
        sourceKey: m.sourceKey,
        sourceUrl: m.sourceUrl,
        articleContentHash: m.articleContentHash,
        periodEvidenceHash: m.periodEvidenceHash,
        rosterReview: m.rosterReview!,
        bannerId,
      },
    ],
  };
  const preview = await previewBannerSourceAdoptions(db!, report, map);
  const input = {
    version: 1,
    reason: "Review explicit source roster against the current database target",
    bindings: [
      {
        ...map.bindings[0],
        expectedDatabaseFingerprint: preview.mappings[0]!.databaseFingerprint!,
      },
    ],
  };
  return { report, map, preview, input };
}
async function clean() {
  await db!.bannerSourceIdentity.deleteMany({
    where: { bannerId: { startsWith: "source-adoption-" } },
  });
  await db!.banner.deleteMany({
    where: { id: { startsWith: "source-adoption-" } },
  });
  await db!.eventFamily.deleteMany({ where: { id: familyId } });
  await db!.curatorChange.deleteMany({ where: { actorId } });
  await db!.user.deleteMany({ where: { id: actorId } });
  await db!.servant.deleteMany({
    where: { id: { in: rosterCatalogue.map((s) => s.collectionNo) } },
  });
}
describe.skipIf(!db)(
  "reviewed database-ID adoption through native registration",
  () => {
    beforeEach(async () => {
      await clean();
      await db!.user.create({ data: { id: actorId, isCurator: true } });
      await db!.eventFamily.create({
        data: { id: familyId, sourceKey: familyId, name: "Moved family" },
      });
      for (const s of rosterCatalogue)
        await db!.servant.create({
          data: {
            id: s.collectionNo,
            name: s.name,
            className: s.className,
            rarity: s.rarity,
          },
        });
      await db!.banner.create({
        data: {
          id: bannerId,
          sourceKey: key,
          familyId,
          name: "Renamed current banner",
          startsAt: new Date("2030-01-01T04:00Z"),
          endsAt: new Date("2030-01-20T03:59Z"),
          status: "PROJECTED",
          sourceRegion: "JP_PROJECTED",
          featured: { create: { servantId: 462 } },
        },
      });
    });
    afterEach(clean);
    afterAll(async () => {
      await db?.$disconnect();
    });
    it("adopts without any sheet key/hash, preserves the public target and player state, and repeats unchanged", async () => {
      const before = await readBanner();
      await db!.plannerState.create({
        data: { userId: actorId, payload: { bannerId, servantId: 462 } },
      });
      const state = await db!.plannerState.findUniqueOrThrow({
        where: { userId: actorId },
      });
      const { report, preview, input } = await proposal();
      expect(preview.mappings[0]).toMatchObject({
        registrationStatus: "READY_TO_REGISTER",
        bannerId,
        targetSourceKey: key,
      });
      expect(
        await adoptBannerSourceIdentities(db!, actorId, report, input),
      ).toEqual({ registered: 1, unchanged: 0, publicationAllowed: false });
      expect(await readBanner()).toEqual(before);
      expect(
        await db!.plannerState.findUniqueOrThrow({
          where: { userId: actorId },
        }),
      ).toEqual(state);
      const audit = await db!.curatorChange.findFirstOrThrow({
        where: { actorId },
      });
      expect(audit).toMatchObject({
        targetId: bannerId,
        action: "BIND_SOURCE_IDENTITY",
      });
      expect(audit.after).toMatchObject({
        bannerId,
        proposedRoster: [
          { servantId: 348 },
          { servantId: 462 },
          { servantId: 463 },
        ],
      });
      expect(
        await adoptBannerSourceIdentities(db!, actorId, report, input),
      ).toEqual({ registered: 0, unchanged: 1, publicationAllowed: false });
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(1);
      expect(await readBanner()).toEqual(before);
    });
    it.each(["name", "hidden", "family", "roster"])(
      "rechecks %s drift after the preview",
      async (field) => {
        const { report, input } = await proposal();
        if (field === "name")
          await db!.banner.update({
            where: { id: bannerId },
            data: { name: "Changed after review" },
          });
        if (field === "hidden")
          await db!.banner.update({
            where: { id: bannerId },
            data: { hidden: true },
          });
        if (field === "family")
          await db!.banner.update({
            where: { id: bannerId },
            data: { familyId: null },
          });
        if (field === "roster")
          await db!.bannerServant.create({ data: { bannerId, servantId: 17 } });
        await expect(
          adoptBannerSourceIdentities(db!, actorId, report, input),
        ).rejects.toMatchObject({ code: "CONFLICT" });
        expect(await db!.bannerSourceIdentity.count()).toBe(0);
        expect(await db!.curatorChange.count({ where: { actorId } })).toBe(0);
      },
    );
    it("keeps public protections and removed servant acknowledgement effective", async () => {
      const { report, map } = await proposal();
      await db!.banner.update({
        where: { id: bannerId },
        data: { status: "OFFICIAL" },
      });
      expect(
        (await previewBannerSourceAdoptions(db!, report, map)).mappings[0]!
          .issues,
      ).toContain("DATABASE_TARGET_NOT_PROJECTED_JP");
      await db!.banner.update({
        where: { id: bannerId },
        data: { status: "PROJECTED" },
      });
      await db!.bannerServant.create({ data: { bannerId, servantId: 17 } });
      expect(
        (await previewBannerSourceAdoptions(db!, report, map)).mappings[0]!
          .issues,
      ).toContain("REMOVED_PLAN_TARGETS_REQUIRE_ACKNOWLEDGEMENT");
      const acknowledged = structuredClone(map);
      acknowledged.bindings[0]!.rosterReview.acknowledgeRemovedTargets = true;
      expect(
        (await previewBannerSourceAdoptions(db!, report, acknowledged))
          .mappings[0]!.registrationStatus,
      ).toBe("READY_TO_REGISTER");
    });
    it("rejects stale source proof, missing targets and duplicate assignments", async () => {
      const { report, map } = await proposal();
      const stale = structuredClone(map);
      stale.bindings[0]!.articleContentHash = "f".repeat(64);
      expect(
        (await previewBannerSourceAdoptions(db!, report, stale)).mappings[0]!
          .issues,
      ).toContain("ARTICLE_CONTENT_CHANGED");
      const missing = structuredClone(map);
      missing.bindings[0]!.bannerId = "does-not-exist";
      const missingPreview = (
        await previewBannerSourceAdoptions(db!, report, missing)
      ).mappings[0]!;
      expect(missingPreview.issues).toContain("DATABASE_TARGET_NOT_FOUND");
      expect(missingPreview).toMatchObject({
        bannerId: null,
        targetSourceKey: null,
        databaseFingerprint: null,
      });
      const duplicate = {
        ...map,
        bindings: [...map.bindings, ...map.bindings],
      };
      expect(
        (
          await previewBannerSourceAdoptions(db!, report, duplicate)
        ).mappings.every((row) => row.registrationStatus === "HELD"),
      ).toBe(true);
      expect(
        bannerSourceAdoptionMapSchema.safeParse({
          ...map,
          bindings: [{ ...map.bindings[0], targetContentHash: "f".repeat(64) }],
        }).success,
      ).toBe(false);
    });
    it("cannot bind an already-registered period through a different key or banner, including a hidden target", async () => {
      const { report, input, map } = await proposal();
      await adoptBannerSourceIdentities(db!, actorId, report, input);
      const other = await db!.banner.create({
        data: {
          id: "source-adoption-other",
          sourceKey: "other-opaque",
          name: "Hidden duplicate",
          startsAt: new Date("2028-01-01"),
          hidden: true,
          status: "PROJECTED",
          sourceRegion: "JP_PROJECTED",
          featured: { create: { servantId: 462 } },
        },
      });
      await db!.banner.update({
        where: { id: bannerId },
        data: { hidden: true },
      });
      const attempt = structuredClone(map);
      attempt.bindings[0]!.sourceKey = "publisher:JP:pickup:another";
      attempt.bindings[0]!.bannerId = other.id;
      expect(
        (await previewBannerSourceAdoptions(db!, report, attempt)).mappings[0]!
          .issues,
      ).toContain("SOURCE_WINDOW_ALREADY_REGISTERED");
      attempt.bindings[0]!.bannerId = bannerId;
      expect(
        (await previewBannerSourceAdoptions(db!, report, attempt)).mappings[0]!
          .issues,
      ).toContain("SOURCE_WINDOW_ALREADY_REGISTERED");
    });
    it("allows only curators and atomically rolls back a multi-target failure", async () => {
      const { report, input } = await proposal();
      await db!.user.update({
        where: { id: actorId },
        data: { isCurator: false },
      });
      await expect(
        adoptBannerSourceIdentities(db!, actorId, report, input),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await db!.user.update({
        where: { id: actorId },
        data: { isCurator: true },
      });
      // Duplicate target/source validation must prevent any partial registration or audit.
      await expect(
        adoptBannerSourceIdentities(db!, actorId, report, {
          ...input,
          bindings: [
            ...input.bindings,
            {
              ...input.bindings[0],
              bannerId: "missing-target",
              sourceKey: "publisher:JP:pickup:second",
            },
          ],
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await db!.bannerSourceIdentity.count()).toBe(0);
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(0);
    });
    it("rolls back the identity insert when the shared audit writer fails", async () => {
      const { report, input } = await proposal();
      const failing = new Proxy(db!, {
        get(target, property): unknown {
          if (property !== "$transaction")
            return Reflect.get(target, property) as unknown;
          return <T>(
            run: (tx: Prisma.TransactionClient) => Promise<T>,
            options: { timeout: number },
          ) =>
            db!.$transaction(async (tx) => {
              const audit = new Proxy(tx.curatorChange, {
                get(model, method): unknown {
                  if (method === "create")
                    return () => {
                      throw Error("Simulated audit storage failure");
                    };
                  return Reflect.get(model, method) as unknown;
                },
              });
              return run(
                new Proxy(tx, {
                  get(client, field): unknown {
                    return field === "curatorChange"
                      ? audit
                      : (Reflect.get(client, field) as unknown);
                  },
                }),
              );
            }, options);
        },
      });
      await expect(
        adoptBannerSourceIdentities(failing, actorId, report, input),
      ).rejects.toThrow("Simulated audit storage failure");
      expect(await db!.bannerSourceIdentity.count()).toBe(0);
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(0);
    });
    it("serialises competing identity keys for the same source period", async () => {
      const { report, input } = await proposal();
      const other = structuredClone(input);
      other.bindings[0]!.sourceKey = "publisher:JP:pickup:competing";
      const results = await Promise.allSettled([
        adoptBannerSourceIdentities(db!, actorId, report, input),
        adoptBannerSourceIdentities(db!, actorId, report, other),
      ]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === "rejected"),
      ).toHaveLength(1);
      expect(await db!.bannerSourceIdentity.count()).toBe(1);
      expect(await db!.curatorChange.count({ where: { actorId } })).toBe(1);
    });

    it("previews and explicitly accepts database-ID adoption through the normal CLI using saved responses", async () => {
      const { report, map, input } = await proposal();
      const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
      const { tmpdir } = await import("node:os");
      const path = await import("node:path");
      const { pathToFileURL } = await import("node:url");
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const directory = await mkdtemp(path.join(tmpdir(), "fgo-adoption-cli-"));
      try {
        const guard = path.join(directory, "saved-http.mjs"),
          mapFile = path.join(directory, "map.json"),
          acceptanceFile = path.join(directory, "accepted.json");
        await writeFile(
          guard,
          `const html = ${JSON.stringify(`<div class="article">${rosterBody}</div>`)};
        const catalogue = ${JSON.stringify(rosterCatalogue)};
        globalThis.fetch = async input => {
          const url = input instanceof Request ? input.url : String(input);
          if (url === ${JSON.stringify(rosterUrl)}) return new Response(html, { headers: {"content-type":"text/html"} });
          if (url === "https://api.atlasacademy.io/export/JP/basic_servant.json") return Response.json(catalogue);
          throw Error("Unexpected source request");
        };`,
        );
        await writeFile(mapFile, JSON.stringify(map));
        await writeFile(acceptanceFile, JSON.stringify(input));
        const args = [
          "--import",
          "tsx",
          "--import",
          pathToFileURL(guard).href,
          "scripts/review-jp-banner-announcements.ts",
          `--adoption-map=${mapFile}`,
          "--resolve-servants",
          `--article=${rosterUrl}`,
        ];
        const exec = promisify(execFile);
        const preview = await exec(process.execPath, args, {
          env: { ...process.env, DATABASE_URL: url! },
          timeout: 15_000,
        });
        const output = JSON.parse(preview.stdout) as {
          databaseAdoptionPreview: {
            mappings: { bannerId: string; registrationStatus: string }[];
          };
        };
        expect(output.databaseAdoptionPreview.mappings[0]).toMatchObject({
          bannerId,
          registrationStatus: "READY_TO_REGISTER",
        });
        expect(await db!.bannerSourceIdentity.count()).toBe(0);
        const applied = await exec(
          process.execPath,
          [
            ...args,
            `--accept-adoptions=${acceptanceFile}`,
            `--actor-id=${actorId}`,
          ],
          { env: { ...process.env, DATABASE_URL: url! }, timeout: 15_000 },
        );
        expect(
          (JSON.parse(applied.stdout) as { identityAdoption: unknown })
            .identityAdoption,
        ).toEqual({ registered: 1, unchanged: 0, publicationAllowed: false });
        expect(
          (await previewBannerSourceAdoptions(db!, report, map)).mappings[0]!
            .registrationStatus,
        ).toBe("ALREADY_REGISTERED");
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  },
);
