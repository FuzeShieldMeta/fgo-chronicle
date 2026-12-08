import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma/index.js";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";
import { normaliseFandomCampaign } from "../../scripts/lib/fandom-campaign-adapter.mjs";
import { reconcileProjectedJpEvents } from "../../scripts/lib/jp-event-reconciler.mjs";
import { reconcileProjectedFandomEvents } from "../../scripts/lib/fandom-event-reconciler.mjs";
import { addCalendarYears } from "../../src/shared/schedule-time-projection.mjs";

const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable database required");
const db = url ? new PrismaClient({ datasourceUrl: url }) : null;
const asOf = new Date("2026-10-30T00:00:00.000Z");

/** @param {"atlas" | "fandom"} kind @param {number} id @param {number} year */
function input(
  kind: "atlas" | "fandom",
  id: number,
  year: number,
  category:
    | "CAMPAIGN"
    | "LOGIN_BONUS"
    | "EVENT_SHOP"
    | "LIMITED_MISSION"
    | "QUEST_RELEASE" = "CAMPAIGN",
) {
  const login = category === "LOGIN_BONUS";
  const eventName =
    category === "EVENT_SHOP"
      ? "Boundary Shop QA"
      : category === "LIMITED_MISSION"
        ? "Boundary Limited Mission QA"
        : category === "QUEST_RELEASE"
          ? "Boundary Trial Quest QA"
          : "Boundary DB QA";
  const start = login
    ? `${year}-10-14T19:00:00.000Z`
    : `${year}-10-15T09:00:00.000Z`;
  const end = login
    ? `${year}-11-01T18:59:00.000Z`
    : `${year}-11-01T14:59:00.000Z`;
  if (kind === "atlas")
    return buildProjectedEventDataset(
      [
        {
          id,
          name: eventName,
          type: login ? "fortuneCampaign" : "eventQuest",
          startedAt: Date.parse(start) / 1000,
          endedAt: Date.parse(end) / 1000,
          warIds: [],
          missions: [],
          shop: [],
          lotteries: [],
          rewards: [
            {
              groupId: 1,
              point: 100,
              gifts: [{ type: "item", objectId: 2, num: 3 }],
            },
          ],
        },
      ],
      { asOf, retrievedAt: asOf.toISOString(), contentHash: "qa" },
    );
  const result = normaliseFandomCampaign(
    {
      pageId: id,
      title: "Boundary DB QA",
      revisionId: 1,
      revisionTimestamp: asOf.toISOString(),
      contentHash: "qa",
      url: "https://fategrandorder.fandom.com/wiki/Boundary_DB_QA",
      wikitext: `{{EventHeaderJP|type=${login ? "login bonus" : category === "EVENT_SHOP" ? "shop" : category === "LIMITED_MISSION" ? "limited mission" : category === "QUEST_RELEASE" ? "trial quest" : "campaign"}|start=October 15, ${year} ${login ? "4:00" : "18:00"}|end=November ${login ? "2" : "1"}, ${year} ${login ? "3:59" : "23:59"}}}
== Event Missions ==
{| class="wikitable"
!Mission!!Reward
|-
|Complete quests||{{Saint Quartz|3}}
|}`,
    },
    { name: "Boundary DB QA", type: category, startsAt: start, endsAt: end },
    { retrievedAt: asOf.toISOString() },
  );
  return {
    schemaVersion: 1,
    generatedAt: asOf.toISOString(),
    review: { status: "NEEDS_REVIEW", reviewedAt: null, note: null },
    sources: [result.source],
    families: [result.family],
    events: [result.event],
    rewardSources: result.rewardSources,
    issues: result.issues,
  };
}
/** @param {ReturnType<typeof input>} data */
function legacy(data: ReturnType<typeof input>) {
  const clone = structuredClone(data);
  for (const event of clone.events) {
    event.startsAt = addCalendarYears(
      new Date(event.sourceStartsAt!),
      2,
    ).toISOString();
    event.endsAt = addCalendarYears(
      new Date(event.sourceEndsAt!),
      2,
    ).toISOString();
    event.startsAtPrecision = "DATE_ONLY";
    event.endsAtPrecision = "DATE_ONLY";
    event.projectionMethod = "TWO_CALENDAR_YEARS";
  }
  for (const source of clone.rewardSources)
    for (const reward of source.rewards)
      reward.expectedAt = clone.events[0]!.endsAt;
  return clone;
}
const eventKeys: string[] = [];
const familyKeys: string[] = [];
afterAll(async () => {
  if (!db) return;
  await db.rewardCuration.deleteMany({
    where: {
      reward: { rewardSource: { event: { sourceKey: { in: eventKeys } } } },
    },
  });
  await db.eventCuration.deleteMany({
    where: { event: { sourceKey: { in: eventKeys } } },
  });
  await db.rewardSource.deleteMany({
    where: { event: { sourceKey: { in: eventKeys } } },
  });
  await db.event.deleteMany({ where: { sourceKey: { in: eventKeys } } });
  await db.eventFamily.deleteMany({ where: { sourceKey: { in: familyKeys } } });
  await db.$disconnect();
});

describe.skipIf(!db)(
  "event timing migration and reconcilers on PostgreSQL",
  () => {
    for (const kind of ["atlas", "fandom"] as const) {
      const reconcile =
        kind === "atlas"
          ? reconcileProjectedJpEvents
          : reconcileProjectedFandomEvents;
      const base = kind === "atlas" ? 9988100 : 9988200;
      it(`${kind}: previews then retimes the same records and leaves curator choices intact`, async () => {
        const data = input(kind, base, 2026),
          old = legacy(data);
        eventKeys.push(data.events[0]!.sourceKey);
        familyKeys.push(data.families[0]!.sourceKey);
        await reconcile(db!, old, { asOf });
        const event = await db!.event.findUniqueOrThrow({
          where: { sourceKey: data.events[0]!.sourceKey },
          include: { rewardSources: { include: { rewards: true } } },
        });
        const reward = event.rewardSources[0]!.rewards[0]!;
        await db!.eventCuration.create({
          data: {
            eventId: event.id,
            name: "Curator title",
            startsAt: new Date("2028-10-16T04:00:00Z"),
            startsAtPrecision: "EXACT",
            endsAt: event.endsAt,
            endsAtPrecision: "DATE_ONLY",
            ownedFields: ["name", "startsAt"],
          },
        });
        await db!.rewardCuration.create({
          data: {
            rewardId: reward.id,
            itemType: reward.itemType,
            amount: reward.amount,
            expectedAt: new Date("2028-11-05T04:00:00Z"),
            nature: reward.nature,
            defaultIncluded: false,
            ownedFields: ["expectedAt", "defaultIncluded"],
          },
        });
        const preview = await reconcile(db!, data, { asOf, dryRun: true });
        expect(preview.updated).toBe(1);
        expect(
          (await db!.event.findUniqueOrThrow({ where: { id: event.id } }))
            .startsAtPrecision,
        ).toBe("DATE_ONLY");
        await reconcile(db!, data, { asOf });
        const saved = await db!.event.findUniqueOrThrow({
          where: { id: event.id },
          include: {
            curation: true,
            rewardSources: {
              include: { rewards: { include: { curation: true } } },
            },
          },
        });
        expect(saved).toMatchObject({
          id: event.id,
          startsAtPrecision: "EXACT",
          projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
        });
        expect(saved.startsAt.toISOString()).toBe("2028-10-15T04:00:00.000Z");
        expect(saved.endsAt!.toISOString()).toBe("2028-11-02T03:59:00.000Z");
        expect(saved.curation!.startsAt.toISOString()).toBe(
          "2028-10-16T04:00:00.000Z",
        );
        const savedReward = saved.rewardSources[0]!.rewards[0]!;
        expect(savedReward.id).toBe(reward.id);
        expect(savedReward.expectedAt!.toISOString()).toBe(
          "2028-11-02T03:59:00.000Z",
        );
        expect(savedReward.curation!.expectedAt!.toISOString()).toBe(
          "2028-11-05T04:00:00.000Z",
        );
        expect(savedReward.curation!.defaultIncluded).toBe(false);
        const repeat = await reconcile(db!, data, {
          asOf,
          maxUpdates: 0,
          maxRewardChanges: 0,
        });
        expect(repeat.inserted).toBe(0);
        expect(repeat.updated).toBe(0);
        expect(repeat.rewardChanges).toBe(0);
      });
      it(`${kind}: upgrades a login-only campaign and rediscovers it unchanged`, async () => {
        const data = input(kind, base + 3, 2026, "LOGIN_BONUS");
        eventKeys.push(data.events[0]!.sourceKey);
        familyKeys.push(data.families[0]!.sourceKey);
        await reconcile(db!, legacy(data), { asOf });
        expect(
          await reconcile(db!, data, { asOf, dryRun: true }),
        ).toMatchObject({ updated: 1, inserted: 0 });
        await reconcile(db!, data, { asOf });
        const saved = await db!.event.findUniqueOrThrow({
          where: { sourceKey: data.events[0]!.sourceKey },
        });
        expect(saved.type).toBe("LOGIN_BONUS");
        expect(saved.startsAt.toISOString()).toBe("2028-10-15T04:00:00.000Z");
        expect(saved.endsAt!.toISOString()).toBe("2028-11-02T03:59:00.000Z");
        expect(saved.sourceStartsAt!.toISOString()).toBe(
          "2026-10-14T19:00:00.000Z",
        );
        expect(saved.projectionMethod).toBe("JP_NA_SCHEDULE_BOUNDARIES");
        const repeated = await reconcile(db!, data, {
          asOf,
          maxUpdates: 0,
          maxRewardChanges: 0,
        });
        expect(repeated).toMatchObject({
          inserted: 0,
          updated: 0,
          rewardChanges: 0,
        });
        expect(
          (await db!.event.findUniqueOrThrow({ where: { id: saved.id } })).id,
        ).toBe(saved.id);
      });
      it.each(["EVENT_SHOP", "LIMITED_MISSION", "QUEST_RELEASE"] as const)(
        `${kind}: persists and repeats an independent %s interval`,
        async (category) => {
          const data = input(
            kind,
            base +
              (category === "EVENT_SHOP"
                ? 4
                : category === "LIMITED_MISSION"
                  ? 5
                  : 6),
            2026,
            category,
          );
          eventKeys.push(data.events[0]!.sourceKey);
          familyKeys.push(data.families[0]!.sourceKey);
          await reconcile(db!, legacy(data), { asOf });
          expect(
            await reconcile(db!, data, { asOf, dryRun: true }),
          ).toMatchObject({ updated: 1, inserted: 0 });
          await reconcile(db!, data, { asOf });
          const saved = await db!.event.findUniqueOrThrow({
            where: { sourceKey: data.events[0]!.sourceKey },
            include: { rewardSources: { include: { rewards: true } } },
          });
          expect(saved.type).toBe(category);
          expect(saved.startsAt.toISOString()).toBe("2028-10-15T04:00:00.000Z");
          expect(saved.endsAt!.toISOString()).toBe("2028-11-02T03:59:00.000Z");
          expect(
            saved.rewardSources[0]!.rewards[0]!.expectedAt!.toISOString(),
          ).toBe("2028-11-02T03:59:00.000Z");
          expect(
            await reconcile(db!, data, {
              asOf,
              maxUpdates: 0,
              maxRewardChanges: 0,
            }),
          ).toMatchObject({ inserted: 0, updated: 0, rewardChanges: 0 });
          expect(
            (
              await db!.event.findUniqueOrThrow({
                where: { sourceKey: saved.sourceKey },
              })
            ).id,
          ).toBe(saved.id);
        },
      );
      it(`${kind}: leaves official dates and income untouched`, async () => {
        const data = input(kind, base + 1, 2026),
          old = legacy(data);
        eventKeys.push(data.events[0]!.sourceKey);
        familyKeys.push(data.families[0]!.sourceKey);
        await reconcile(db!, old, { asOf });
        await db!.event.update({
          where: { sourceKey: data.events[0]!.sourceKey },
          data: { status: "OFFICIAL" },
        });
        const report = await reconcile(db!, data, { asOf });
        expect(report.protectedDifferences).toBe(1);
        const saved = await db!.event.findUniqueOrThrow({
          where: { sourceKey: data.events[0]!.sourceKey },
          include: { rewardSources: { include: { rewards: true } } },
        });
        expect(saved.startsAt.toISOString()).toBe(old.events[0]!.startsAt);
        expect(
          saved.rewardSources[0]!.rewards[0]!.expectedAt!.toISOString(),
        ).toBe(old.events[0]!.endsAt);
      });
      it(`${kind}: reports frozen timing corrections without bypassing the source freeze`, async () => {
        const data = input(kind, base + 2, 2024),
          old = legacy(data);
        eventKeys.push(data.events[0]!.sourceKey);
        familyKeys.push(data.families[0]!.sourceKey);
        await reconcile(db!, old, { asOf });
        const report = await reconcile(db!, data, { asOf });
        expect(report.frozenDifferences).toBe(1);
        expect(report.updated).toBe(0);
        const saved = await db!.event.findUniqueOrThrow({
          where: { sourceKey: data.events[0]!.sourceKey },
          include: { rewardSources: { include: { rewards: true } } },
        });
        expect(saved.startsAt.toISOString()).toBe(old.events[0]!.startsAt);
        expect(
          saved.rewardSources[0]!.rewards[0]!.expectedAt!.toISOString(),
        ).toBe(old.events[0]!.endsAt);
      });
    }
  },
);

describe.skipIf(!db)("scoped reward deadline publication", () => {
  it("previews, updates the same reward, preserves curator choices and repeats without writes", async () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 9988690,
        title: "Scoped DB QA",
        revisionId: 1,
        revisionTimestamp: asOf.toISOString(),
        contentHash: "qa",
        url: "https://fategrandorder.fandom.com/wiki/Scoped_DB_QA",
        wikitext: `{{EventHeaderJP|type=campaign|start=October 15, 2026 18:00|end=November 1, 2026 23:59}}
== Limited Master Missions ==
'''Mission Duration''': October 15, 2026 18:00 ~ October 22, 2026 17:59 JST
{| class="wikitable"
!Mission!!Reward
|-
|Clear three quests||{{Saint Quartz|3}}
|}`,
      },
      {
        name: "Scoped DB QA",
        type: "CAMPAIGN",
        startsAt: "2026-10-15T09:00:00.000Z",
        endsAt: "2026-11-01T14:59:00.000Z",
      },
      { retrievedAt: asOf.toISOString() },
    );
    const data = {
      schemaVersion: 1,
      generatedAt: asOf.toISOString(),
      review: { status: "NEEDS_REVIEW", reviewedAt: null, note: null },
      sources: [result.source],
      families: [result.family],
      events: [result.event],
      rewardSources: result.rewardSources,
      issues: result.issues,
    };
    eventKeys.push(result.event.sourceKey);
    familyKeys.push(result.family.sourceKey);
    const old = structuredClone(data);
    old.rewardSources[0]!.rewards[0]!.expectedAt = "2028-10-22T08:59:00.000Z";
    old.rewardSources[0]!.rewards[0]!.dateBasis = "UNKNOWN";
    await reconcileProjectedFandomEvents(db!, old, { asOf });
    const before = await db!.event.findUniqueOrThrow({
      where: { sourceKey: result.event.sourceKey },
      include: { rewardSources: { include: { rewards: true } } },
    });
    const reward = before.rewardSources[0]!.rewards[0]!;
    await db!.rewardCuration.create({
      data: {
        rewardId: reward.id,
        itemType: reward.itemType,
        amount: reward.amount,
        expectedAt: new Date("2028-10-24T04:00Z"),
        nature: reward.nature,
        defaultIncluded: false,
        ownedFields: ["expectedAt", "defaultIncluded"],
      },
    });
    const preview = await reconcileProjectedFandomEvents(db!, data, {
      asOf,
      dryRun: true,
    });
    expect(preview.rewardChanges).toBe(1);
    expect(
      (
        await db!.rewardDefinition.findUniqueOrThrow({
          where: { id: reward.id },
        })
      ).expectedAt!.toISOString(),
    ).toBe("2028-10-22T08:59:00.000Z");
    await reconcileProjectedFandomEvents(db!, data, { asOf });
    const after = await db!.rewardDefinition.findUniqueOrThrow({
      where: { id: reward.id },
      include: { curation: true },
    });
    expect(after).toMatchObject({
      id: reward.id,
      amount: 3,
      dateBasis: "START_RELATIVE",
    });
    expect(after.expectedAt!.toISOString()).toBe("2028-10-22T03:59:00.000Z");
    expect(after.curation!.expectedAt!.toISOString()).toBe(
      "2028-10-24T04:00:00.000Z",
    );
    expect(after.curation!.defaultIncluded).toBe(false);
    expect(
      await reconcileProjectedFandomEvents(db!, data, {
        asOf,
        maxRewardChanges: 0,
        maxUpdates: 0,
      }),
    ).toMatchObject({ inserted: 0, updated: 0, rewardChanges: 0 });
  });
});
