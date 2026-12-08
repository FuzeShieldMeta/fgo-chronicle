import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import {
  normaliseFandomCampaign,
  parseFandomEventHeader,
} from "../../scripts/lib/fandom-campaign-adapter.mjs";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";
import { parseEventDataset } from "../../scripts/lib/event-dataset.mjs";
import { reconcileProjectedJpEvents } from "../../scripts/lib/jp-event-reconciler.mjs";
import { reconcileProjectedFandomEvents } from "../../scripts/lib/fandom-event-reconciler.mjs";
import { saveEventSourcePrecision } from "../../scripts/lib/event-source-precision.mjs";
import {
  buildFandomCoverage,
  FANDOM_UPCOMING_TITLE,
  fandomYearTitle,
} from "../../scripts/lib/fandom-coverage.mjs";

const asOf = new Date("2026-10-28T00:00:00Z");
const generatedAt = "2026-10-28T01:00:00.000Z";
const header = (start: string, end = "") =>
  `{{EventHeaderJP|pagename=Source Precision QA|type=Campaign|start=${start}|end=${end}}}`;
const entry = {
  name: "Source Precision QA",
  type: "CAMPAIGN",
  startsAt: "2025-04-30T00:00:00.000Z",
  endsAt: "2025-05-10T00:00:00.000Z",
};
function fandom(
  wikitext = header("April 30, 2025 18:00", "May 10, 2025 12:59"),
) {
  const normalized = normaliseFandomCampaign(
    {
      pageId: 996040,
      title: "Source Precision QA",
      revisionId: 1,
      revisionTimestamp: generatedAt,
      wikitext,
      contentHash: "source-precision-qa-v1",
      url: "https://fategrandorder.fandom.com/wiki/Source_Precision_QA",
    },
    entry,
    { retrievedAt: generatedAt },
  );
  return parseEventDataset({
    schemaVersion: 1,
    generatedAt,
    review: {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: "Synthetic precision fixture",
    },
    sources: [normalized.source],
    families: [normalized.family],
    events: [normalized.event],
    rewardSources: [],
    issues: normalized.issues,
  });
}
function atlas() {
  return parseEventDataset(
    buildProjectedEventDataset(
      [
        {
          id: 996040,
          type: "eventQuest",
          name: "Source Precision QA",
          originalName: null,
          startedAt: Date.parse("2025-04-30T09:00:00Z") / 1000,
          endedAt: Date.parse("2025-05-10T03:59:59Z") / 1000,
          warIds: [],
          rewards: [],
          missions: [],
          shop: [],
          lotteries: [],
        },
      ],
      { asOf, contentHash: "source-precision-qa-v1", retrievedAt: generatedAt },
    ),
  );
}

describe("original event source precision", () => {
  it("distinguishes explicitly supplied midnight from a date-only value with the same timestamp", () => {
    const exact = parseFandomEventHeader(
      header("January 1, 2025 0:00", "January 2, 2025"),
    )!;
    const dateOnly = parseFandomEventHeader(
      header("January 1, 2025", "January 2, 2025"),
    )!;
    expect(exact).toMatchObject({
      startsAt: "2024-12-31T15:00:00.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "DATE_ONLY",
    });
    expect(dateOnly).toMatchObject({
      startsAt: "2024-12-31T15:00:00.000Z",
      startsAtPrecision: "DATE_ONLY",
    });
  });
  it("retains date-only endpoints while projecting an exact opening", () => {
    expect(
      fandom(header("April 30, 2025 18:00", "May 10, 2025")).events[0],
    ).toMatchObject({
      sourceStartsAt: "2025-04-30T09:00:00.000Z",
      sourceStartsAtPrecision: "EXACT",
      sourceEndsAt: "2025-05-09T15:00:00.000Z",
      sourceEndsAtPrecision: "DATE_ONLY",
      startsAt: "2027-04-30T04:00:00.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "DATE_ONLY",
    });
  });
  it.each(["", header("February 30, 2025 18:00", "invalid")])(
    "keeps missing or invalid header fallbacks date-only: %s",
    (text) => {
      expect(fandom(text).events[0]).toMatchObject({
        sourceStartsAt: entry.startsAt,
        sourceStartsAtPrecision: "DATE_ONLY",
        sourceEndsAt: entry.endsAt,
        sourceEndsAtPrecision: "DATE_ONLY",
      });
    },
  );
  it("does not label a copied fallback end with an exact start's precision", () => {
    const normalized = normaliseFandomCampaign(
      {
        pageId: 996040,
        title: "QA",
        revisionId: 1,
        revisionTimestamp: generatedAt,
        wikitext: header("April 30, 2025 18:00"),
        contentHash: "qa",
        url: "https://fategrandorder.fandom.com/wiki/QA",
      },
      { ...entry, endsAt: "2025-04-30T00:00:00.000Z" },
      { retrievedAt: generatedAt },
    );
    expect(normalized.event).toMatchObject({
      sourceStartsAt: "2025-04-30T09:00:00.000Z",
      sourceEndsAt: "2025-04-30T09:00:00.000Z",
      sourceStartsAtPrecision: "EXACT",
      sourceEndsAtPrecision: "DATE_ONLY",
    });
  });
  it("preserves Atlas second-level source clocks independently of projected precision", () => {
    expect(atlas().events[0]).toMatchObject({
      sourceStartsAt: "2025-04-30T09:00:00.000Z",
      sourceEndsAt: "2025-05-10T03:59:59.000Z",
      sourceStartsAtPrecision: "EXACT",
      sourceEndsAtPrecision: "EXACT",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    });
  });
  it("marks list-only coverage records as date-only when the detail page is missing", async () => {
    const listTitles = [
      fandomYearTitle(2024),
      fandomYearTitle(2025),
      fandomYearTitle(2026),
      FANDOM_UPCOMING_TITLE,
    ];
    const coverage = await buildFandomCoverage([], {
      asOf,
      now: () => new Date(generatedAt),
      fetchCategoryMembers: async () => [],
      fetchRevisions: async (titles: string[]) =>
        titles
          .filter((title) => listTitles.includes(title))
          .map((title) => ({
            pageId: 996050 + listTitles.indexOf(title),
            title,
            revisionId: 1,
            revisionTimestamp: generatedAt,
            wikitext:
              title === fandomYearTitle(2025)
                ? "{{PastEvent|event=Missing Precision QA|start=April 30|end=May 10}}"
                : "",
            contentHash: "synthetic-list-precision",
            url: "https://fategrandorder.fandom.com/wiki/Event_List",
            aliases: [],
          })),
    });
    expect(coverage.dataset.events).toHaveLength(1);
    expect(coverage.dataset.events[0]).toMatchObject({
      sourceStartsAt: "2025-04-30T00:00:00.000Z",
      sourceStartsAtPrecision: "DATE_ONLY",
      sourceEndsAtPrecision: "DATE_ONLY",
    });
  });
  it("leaves legacy precision unknown and rejects precision without a source timestamp", () => {
    const input = atlas();
    Reflect.deleteProperty(input.events[0]!, "sourceStartsAtPrecision");
    Reflect.deleteProperty(input.events[0]!, "sourceEndsAtPrecision");
    expect(parseEventDataset(input).events[0]).toMatchObject({
      sourceStartsAtPrecision: null,
      sourceEndsAtPrecision: null,
    });
    for (const endpoint of ["sourceStartsAt", "sourceEndsAt"] as const) {
      const invalid = atlas();
      invalid.events[0]![endpoint] = null;
      expect(() => parseEventDataset(invalid)).toThrow();
    }
  });
});

const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable source precision database required.");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const datasets = [atlas, fandom];
const keys = datasets.flatMap((make) =>
  make().events.map((event) => event.sourceKey),
);
const familyKeys = datasets.flatMap((make) =>
  make().families.map((family) => family.sourceKey),
);
async function cleanup() {
  if (!db) return;
  await db.event.deleteMany({ where: { sourceKey: { in: keys } } });
  await db.eventFamily.deleteMany({ where: { sourceKey: { in: familyKeys } } });
}
function precisionOnlyInput(input: ReturnType<typeof atlas>) {
  const result = structuredClone(input);
  for (const event of result.events)
    event.projectionMethod = "TWO_CALENDAR_YEARS";
  return result;
}
async function seedLegacy(input: ReturnType<typeof atlas>) {
  const family = input.families[0]!,
    event = input.events[0]!;
  const savedFamily = await db!.eventFamily.create({
    data: { sourceKey: family.sourceKey, name: family.name },
  });
  return db!.event.create({
    data: {
      sourceKey: event.sourceKey,
      familyId: savedFamily.id,
      name: event.name,
      type: event.type,
      startsAt: new Date(event.startsAt),
      startsAtPrecision: event.startsAtPrecision,
      endsAt: new Date(event.endsAt!),
      endsAtPrecision: event.endsAtPrecision,
      status: event.status,
      sourceUrl: event.sourceUrl,
      sourceRegion: event.sourceRegion,
      sourceStartsAt: new Date(event.sourceStartsAt!),
      sourceEndsAt: new Date(event.sourceEndsAt!),
      projectionMethod: "TWO_CALENDAR_YEARS",
      sourceContentHash: event.sourceContentHash,
    },
  });
}
function publicSchedule(event: Awaited<ReturnType<typeof seedLegacy>>) {
  return {
    id: event.id,
    familyId: event.familyId,
    name: event.name,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    startsAtPrecision: event.startsAtPrecision,
    endsAtPrecision: event.endsAtPrecision,
    status: event.status,
  };
}

describe.skipIf(!db)("source precision PostgreSQL reconciliation", () => {
  beforeEach(cleanup);
  afterEach(cleanup);
  afterAll(async () => {
    await db?.$disconnect();
  });
  it.each([
    { name: "Atlas", make: atlas, reconcile: reconcileProjectedJpEvents },
    { name: "Fandom", make: fandom, reconcile: reconcileProjectedFandomEvents },
  ])(
    "inserts original precision alongside the supported exact projection",
    async ({ make, reconcile }) => {
      const input = make();
      expect(await reconcile(db!, input, { asOf })).toMatchObject({
        inserted: 1,
        sourcePrecisionUpdates: 0,
      });
      const event = await db!.event.findUniqueOrThrow({
        where: { sourceKey: input.events[0]!.sourceKey },
      });
      expect(event).toMatchObject({
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: "EXACT",
        startsAtPrecision: "EXACT",
        endsAtPrecision: "EXACT",
        startsAt: new Date("2027-04-30T04:00:00Z"),
      });
    },
  );
  it.each([
    {
      name: "Atlas",
      make: atlas,
      reconcile: reconcileProjectedJpEvents,
      expectedEnd: "EXACT",
    },
    {
      name: "Fandom",
      make: fandom,
      reconcile: reconcileProjectedFandomEvents,
      expectedEnd: "EXACT",
    },
    {
      name: "Fandom mixed precision",
      make: () => fandom(header("April 30, 2025 18:00", "May 10, 2025")),
      reconcile: reconcileProjectedFandomEvents,
      expectedEnd: "DATE_ONLY",
    },
  ])(
    "enriches frozen $name metadata once, without changing its public schedule",
    async ({ make, reconcile, expectedEnd }) => {
      const input = precisionOnlyInput(make()),
        legacy = await seedLegacy(input);
      expect(legacy.sourceStartsAtPrecision).toBeNull();
      const first = await reconcile(db!, input, { asOf });
      expect(first).toMatchObject({
        updated: 0,
        sourcePrecisionUpdates: 1,
        frozenDifferences: 0,
      });
      const saved = await db!.event.findUniqueOrThrow({
        where: { id: legacy.id },
      });
      expect(saved).toMatchObject({
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: expectedEnd,
      });
      expect(publicSchedule(saved)).toEqual(publicSchedule(legacy));
      const second = await reconcile(db!, input, { asOf });
      expect(second).toMatchObject({
        updated: 0,
        sourcePrecisionUpdates: 0,
        frozenDifferences: 0,
      });
      expect(
        publicSchedule(
          await db!.event.findUniqueOrThrow({ where: { id: legacy.id } }),
        ),
      ).toEqual(publicSchedule(legacy));
    },
  );
  it("reports dry-run metadata changes without updating the database", async () => {
    const input = precisionOnlyInput(atlas()),
      legacy = await seedLegacy(input);
    const runs = await db!.syncRun.count();
    expect(
      await reconcileProjectedJpEvents(db!, input, { asOf, dryRun: true }),
    ).toMatchObject({ sourcePrecisionUpdates: 1, updated: 0 });
    expect(await db!.event.findUnique({ where: { id: legacy.id } })).toEqual(
      legacy,
    );
    expect(await db!.syncRun.count()).toBe(runs);
  });
  it("does not bypass frozen schedule differences or protected event status", async () => {
    const input = precisionOnlyInput(atlas()),
      legacy = await seedLegacy(input);
    input.events[0]!.startsAt = "2027-05-01T09:00:00.000Z";
    expect(
      await reconcileProjectedJpEvents(db!, input, { asOf }),
    ).toMatchObject({ sourcePrecisionUpdates: 0, frozenDifferences: 1 });
    expect(await db!.event.findUnique({ where: { id: legacy.id } })).toEqual(
      legacy,
    );
    await db!.event.update({
      where: { id: legacy.id },
      data: { status: "OFFICIAL" },
    });
    expect(
      await reconcileProjectedJpEvents(db!, atlas(), { asOf }),
    ).toMatchObject({ sourcePrecisionUpdates: 0 });
    expect(
      (await db!.event.findUniqueOrThrow({ where: { id: legacy.id } }))
        .sourceStartsAtPrecision,
    ).toBeNull();
  });
  it("rejects a stale precision update when its original timestamp changes, and rolls back the transaction", async () => {
    const input = precisionOnlyInput(atlas()),
      legacy = await seedLegacy(input);
    await expect(
      db!.$transaction(async (tx) => {
        await tx.event.update({
          where: { id: legacy.id },
          data: { sourceStartsAt: new Date("2025-05-01T09:00:00Z") },
        });
        await saveEventSourcePrecision(tx, input.events[0]!, legacy);
      }),
    ).rejects.toThrow("Event source changed");
    expect(await db!.event.findUnique({ where: { id: legacy.id } })).toEqual(
      legacy,
    );
  });
  it.each([
    {
      label: "a newer source revision",
      data: { sourceContentHash: "newer-source-revision" },
    },
    {
      label: "changed prior precision",
      data: { sourceStartsAtPrecision: "DATE_ONLY" as const },
    },
  ])("rejects $label even when timestamps have not moved", async ({ data }) => {
    const input = precisionOnlyInput(atlas()),
      legacy = await seedLegacy(input);
    await expect(
      db!.$transaction(async (tx) => {
        await tx.event.update({
          where: { id: legacy.id },
          data,
        });
        await saveEventSourcePrecision(tx, input.events[0]!, legacy);
      }),
    ).rejects.toThrow("Event source changed");
    expect(await db!.event.findUnique({ where: { id: legacy.id } })).toEqual(
      legacy,
    );
  });
  it("enforces source timestamp/precision pairing in PostgreSQL", async () => {
    const legacy = await seedLegacy(atlas());
    await expect(
      db!.event.update({
        where: { id: legacy.id },
        data: { sourceStartsAt: null, sourceStartsAtPrecision: "EXACT" },
      }),
    ).rejects.toThrow("Event_source_start_precision_check");
    expect(await db!.event.findUnique({ where: { id: legacy.id } })).toEqual(
      legacy,
    );
  });
});
