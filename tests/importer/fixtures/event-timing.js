import { normaliseFandomCampaign } from "../../../scripts/lib/fandom-campaign-adapter.mjs";
/** @template T @param {T[]} rows @returns {T} */
function first(rows) {
  const row = rows[0];
  if (row === undefined) throw new Error("Expected fixture row");
  return row;
}
/** @returns {Record<string, any>} */
export function backfillFixture() {
  const result = normaliseFandomCampaign(
    {
      pageId: 9988801,
      title: "Timing QA",
      revisionId: 1,
      revisionTimestamp: "2026-11-01T00:00:00.000Z",
      contentHash: "sha256:" + "a".repeat(64),
      url: "https://fategrandorder.fandom.com/wiki/Timing_QA",
      wikitext: `{{EventHeaderJP|type=campaign|start=October 1, 2024 18:00|end=October 15, 2024 12:59}}
== Limited Master Missions ==
Mission Duration: October 1, 2024 18:00 ~ October 8, 2024 17:59 JST
{| class="wikitable"
!Mission!!Reward
|-
|Clear three quests||{{Saint Quartz|3}}
|}`,
    },
    {
      name: "Timing QA",
      type: "CAMPAIGN",
      startsAt: "2024-10-01T09:00:00.000Z",
      endsAt: "2024-10-15T03:59:00.000Z",
    },
    { retrievedAt: "2026-11-01T00:00:00.000Z" },
  );
  const dataset = {
    schemaVersion: 1,
    generatedAt: "2026-11-01T00:00:00.000Z",
    review: { status: "NEEDS_REVIEW", reviewedAt: null, note: null },
    sources: [result.source],
    families: [result.family],
    events: [result.event],
    rewardSources: result.rewardSources,
    issues: result.issues,
  };
  const empty = {
    ...dataset,
    events: [],
    families: [],
    rewardSources: [],
    issues: [],
  };
  const reward = {
    ...first(first(result.rewardSources).rewards),
    id: "reward",
    expectedAt: "2026-10-08T08:59:00.000Z",
    dateBasis: "UNKNOWN",
    curation: null,
    globalBaseline: null,
    dateOverlay: null,
  };
  return {
    snapshot: {
      readOnly: true,
      capturedAt: "2026-11-01T00:00:00.000Z",
      events: [
        {
          ...result.event,
          id: "event",
          startsAt: "2026-10-01T09:00:00.000Z",
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: "DATE_ONLY",
          sourceStartsAtPrecision: null,
          sourceEndsAtPrecision: null,
          projectionMethod: "TWO_CALENDAR_YEARS",
          curation: null,
          globalBaseline: null,
          dateOverlay: null,
          rewardSources: [
            { ...first(result.rewardSources), id: "source", rewards: [reward] },
          ],
        },
      ],
    },
    pipeline: {
      preparationStatus: {
        inputCoverageComplete: true,
        diagnostic: false,
        missingPageTitles: [],
      },
      atlas: empty,
      fandomPublication: { dataset, masterMissionAssociations: [] },
      masterMissions: empty,
    },
    selection: { eventIds: ["event"], asOf: "2026-11-02T00:00:00.000Z" },
  };
}
