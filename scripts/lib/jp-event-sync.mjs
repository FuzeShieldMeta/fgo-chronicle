import { addCalendarYears } from "../../src/shared/schedule-time-projection.mjs";
export { addCalendarYears } from "../../src/shared/schedule-time-projection.mjs";
import {
  PERMANENT_RECORD_DAYS,
  projectJpEventTiming,
  projectEventRelativeReward,
  eventTimingIssues,
  unknownRewardTimingIssues,
} from "./jp-event-projection.mjs";
import { z } from "zod";
import { eventSourcePrecisionChanged } from "./event-source-precision.mjs";

import {
  atlasWarHasRaid,
  normalizeAtlasEvent,
  normalizeAtlasWarRewards,
} from "./atlas-event-adapter.mjs";
import {
  filterAtlasWarToEventWindow,
  inferAtlasEventWarAssociations,
} from "./atlas-event-war-association.mjs";

export const ATLAS_JP_EVENT_EXPORT_URL =
  "https://api.atlasacademy.io/export/JP/nice_event_lang_en.json";
export const RECENT_UPDATE_DAYS = 90;
const DAY_SECONDS = 24 * 60 * 60;
const WINDOW_OVERLAP_DAYS = 90;

const atlasGiftSchema = z
  .object({
    id: z.number().int().optional(),
    type: z.string(),
    objectId: z.number().int(),
    num: z.number().int(),
  })
  .passthrough();

const atlasEventRewardSchema = z
  .object({
    groupId: z.number().int(),
    point: z.number().int(),
    gifts: z.array(atlasGiftSchema),
  })
  .passthrough();

const atlasEventMissionSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    dispNo: z.number().int(),
    endedAt: z.number().int(),
    gifts: z.array(atlasGiftSchema),
  })
  .passthrough();

const atlasEventShopSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    purchaseType: z.string(),
    targetIds: z.array(z.number().int()),
    setNum: z.number().int(),
    limitNum: z.number().int(),
    gifts: z.array(atlasGiftSchema),
  })
  .passthrough();

const atlasLotterySchema = z
  .object({
    boxes: z.array(
      z
        .object({
          gifts: z.array(atlasGiftSchema),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const atlasQuestPresentSchema = z
  .object({
    phase: z.number().int().positive(),
    condType: z.string(),
    gifts: z.array(atlasGiftSchema),
  })
  .passthrough();

const atlasWarQuestSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string(),
    originalName: z.string().optional(),
    openedAt: z.number().int().positive(),
    flags: z.array(z.string()),
    gifts: z.array(atlasGiftSchema),
    presents: z.array(atlasQuestPresentSchema).optional(),
  })
  .passthrough();

const atlasWarSpotSchema = z
  .object({
    quests: z.array(atlasWarQuestSchema),
  })
  .passthrough();

const atlasEventSchema = z
  .object({
    id: z.number().int().positive(),
    type: z.string().min(1),
    name: z.string().min(1),
    originalName: z.string().nullable().optional(),
    startedAt: z.number().int().positive(),
    endedAt: z.number().int().positive(),
    warIds: z.array(z.number().int().positive()).default([]),
    rewards: z.array(atlasEventRewardSchema).default([]),
    missions: z.array(atlasEventMissionSchema).default([]),
    shop: z.array(atlasEventShopSchema).default([]),
    lotteries: z.array(atlasLotterySchema).default([]),
  })
  .passthrough()
  .refine(({ startedAt, endedAt }) => endedAt >= startedAt, {
    message: "An Atlas event cannot end before it starts.",
    path: ["endedAt"],
  });

const atlasEventExportSchema = z.array(atlasEventSchema).min(1);

const atlasWarSchema = z
  .object({
    id: z.number().int().positive(),
    eventId: z.number().int().nonnegative().default(0),
    spots: z.array(atlasWarSpotSchema).default([]),
    questSelections: z
      .array(
        z
          .object({
            quest: atlasWarQuestSchema,
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

const atlasWarExportSchema = z.array(atlasWarSchema).min(1);

/** @param {unknown} value */
export function parseAtlasEventExport(value) {
  return atlasEventExportSchema.parse(value);
}

/** @param {unknown} value */
export function parseAtlasWarExport(value) {
  return atlasWarExportSchema.parse(value);
}

/** @param {number} value */
function dateFromUnix(value) {
  return new Date(value * 1000);
}

/** @param {{startedAt: number, endedAt: number}} event */
function isPermanentRecord(event) {
  return event.endedAt - event.startedAt > PERMANENT_RECORD_DAYS * DAY_SECONDS;
}

/** @param {unknown} value */
function projectIso(value) {
  if (!value) return null;
  return addCalendarYears(new Date(String(value)), 2).toISOString();
}

/** @param {{type: string, name: string, originalName?: string | null, startedAt: number, endedAt: number, shop?: any[], warIds?: any[], rewards?: any[], missions?: any[], lotteries?: any[], pointGroups?: any[]}} event */
export function classifyAtlasScheduleEvent(event) {
  if (!new Set(["eventQuest", "fortuneCampaign"]).has(event.type)) {
    return null;
  }

  const label = `${event.name} ${event.originalName ?? ""}`;
  if (
    /攻撃威力.*アップ|無料10回召喚.*(?:回数|増加)|タイトル画面.*特殊な演出/i.test(
      label,
    )
  ) {
    return null;
  }
  const isShopOnlyInstant =
    event.startedAt === event.endedAt &&
    (event.shop?.length ?? 0) > 0 &&
    [
      event.warIds,
      event.rewards,
      event.missions,
      event.lotteries,
      event.pointGroups,
    ].every((records) => (records?.length ?? 0) === 0);
  if (isShopOnlyInstant) return "EVENT_SHOP";
  if (isPermanentRecord(event)) return "QUEST_RELEASE";
  if (
    event.type === "fortuneCampaign" ||
    /login bonus|ログインボーナス/i.test(label)
  ) {
    return "LOGIN_BONUS";
  }
  if (/pre[- ]?release|開幕直前|直前キャンペーン/i.test(label)) {
    return "PRE_RELEASE_CAMPAIGN";
  }
  if (/limited mission|限定ミッション/i.test(label)) {
    return "LIMITED_MISSION";
  }
  if (/shop|ショップ/i.test(label)) return "EVENT_SHOP";
  if (/trial quest|体験クエスト/i.test(label)) return "QUEST_RELEASE";
  if (/campaign|キャンペーン/i.test(label)) return "CAMPAIGN";
  return "MAIN_EVENT";
}

/**
 * @param {Array<z.infer<typeof atlasEventSchema>>} events
 * @param {Date} asOf
 */
export function selectRollingJpEvents(events, asOf) {
  const sourceFrom = addCalendarYears(asOf, -2).getTime();
  const sourceTo = asOf.getTime();
  const overlapFrom = sourceFrom - WINDOW_OVERLAP_DAYS * DAY_SECONDS * 1_000;

  return events.filter((event) => {
    if (!classifyAtlasScheduleEvent(event)) return false;
    const startsAt = dateFromUnix(event.startedAt).getTime();
    const endsAt = dateFromUnix(event.endedAt).getTime();
    const startsInsideWindow = startsAt >= sourceFrom;
    const overlapsWindowStart =
      !isPermanentRecord(event) &&
      startsAt >= overlapFrom &&
      endsAt >= sourceFrom;
    return startsAt <= sourceTo && (startsInsideWindow || overlapsWindowStart);
  });
}

/**
 * @param {Record<string, any>} event
 * @param {Date} asOf
 */
export function isMutableSourceEvent(event, asOf) {
  if (!event.sourceEndsAt) return true;
  const mutableFrom = new Date(
    asOf.getTime() - RECENT_UPDATE_DAYS * 24 * 60 * 60 * 1000,
  );
  return new Date(event.sourceEndsAt) >= mutableFrom;
}

/** @param {Date | string | null | undefined} value */
function comparableDate(value) {
  return value ? new Date(value).toISOString() : null;
}

/** @param {Record<string, any>} event */
function eventSignature(event) {
  return JSON.stringify({
    name: event.name,
    type: event.type,
    startsAt: comparableDate(event.startsAt),
    startsAtPrecision: event.startsAtPrecision,
    endsAt: comparableDate(event.endsAt),
    endsAtPrecision: event.endsAtPrecision,
    sourceStartsAt: comparableDate(event.sourceStartsAt),
    sourceEndsAt: comparableDate(event.sourceEndsAt),
    sourceUrl: event.sourceUrl ?? null,
    sourceRegion: event.sourceRegion,
    projectionMethod: event.projectionMethod ?? null,
  });
}

/**
 * Plan the database changes without changing either input.
 * The caller must limit existing events to the current rolling source window.
 * @param {Array<Record<string, any>>} candidates
 * @param {Array<Record<string, any>>} existingEvents
 * @param {Date} asOf
 */
export function planEventReconciliation(candidates, existingEvents, asOf) {
  const existingByKey = new Map(
    existingEvents.map((event) => [event.sourceKey, event]),
  );
  const candidateKeys = new Set(candidates.map(({ sourceKey }) => sourceKey));
  const plan = /** @type {{
    inserts: Array<Record<string, any>>,
    updates: Array<Record<string, any>>,
    frozenDifferences: Array<Record<string, any>>,
    protectedDifferences: Array<Record<string, any>>,
    unchangedMutable: Array<Record<string, any>>,
    unchangedFrozen: Array<Record<string, any>>,
    missingSourceKeys: string[]
    sourcePrecisionUpdates: Array<Record<string, any>>
  }} */ ({
    inserts: [],
    updates: [],
    frozenDifferences: [],
    protectedDifferences: [],
    unchangedMutable: [],
    unchangedFrozen: [],
    sourcePrecisionUpdates: [],
    missingSourceKeys: existingEvents
      .filter(({ sourceKey }) => !candidateKeys.has(sourceKey))
      .map(({ sourceKey }) => sourceKey),
  });

  for (const candidate of candidates) {
    const existing = existingByKey.get(candidate.sourceKey);
    if (!existing) {
      plan.inserts.push(candidate);
      continue;
    }

    const changed = eventSignature(candidate) !== eventSignature(existing);
    if (
      !changed &&
      existing.status === "PROJECTED" &&
      eventSourcePrecisionChanged(candidate, existing)
    )
      plan.sourcePrecisionUpdates.push(candidate);
    const mutable = isMutableSourceEvent(candidate, asOf);
    if (existing.status !== "PROJECTED") {
      if (changed) plan.protectedDifferences.push(candidate);
    } else if (changed && mutable) {
      plan.updates.push(candidate);
    } else if (changed) {
      plan.frozenDifferences.push(candidate);
    } else if (mutable) {
      plan.unchangedMutable.push(candidate);
    } else {
      plan.unchangedFrozen.push(candidate);
    }
  }

  return plan;
}

/** @param {string} key */
function projectedKey(key) {
  return `${key}:projection:NA`;
}

/**
 * @param {Array<z.infer<typeof atlasEventSchema>>} rawEvents
 * @param {{asOf: Date, contentHash: string, retrievedAt: string, rawWars?: Array<Record<string, any>>, warContentHash?: string | null}} options
 */
export function buildProjectedEventDataset(rawEvents, options) {
  const selected = selectRollingJpEvents(rawEvents, options.asOf);
  const rawWars = /** @type {Array<Record<string, any>>} */ (
    options.rawWars ?? []
  );
  const warsById = new Map(rawWars.map((war) => [war.id, war]));
  const warsByEventId = new Map();
  for (const war of rawWars) {
    if (!war.eventId) continue;
    const values = warsByEventId.get(war.eventId) ?? [];
    values.push(war);
    warsByEventId.set(war.eventId, values);
  }
  const inferredWars = inferAtlasEventWarAssociations(
    selected,
    rawWars,
    classifyAtlasScheduleEvent,
  );

  const normalized = selected.map((raw) => {
    const scheduleRaw = isPermanentRecord(raw)
      ? { ...raw, endedAt: raw.startedAt }
      : raw;
    const family = {
      sourceKey: `atlas:JP:event:${raw.id}:family`,
      name: raw.name,
    };
    const result = normalizeAtlasEvent(scheduleRaw, {
      region: "JP",
      retrievedAt: options.retrievedAt,
      contentHash: options.contentHash,
      family,
    });
    const eventSourceKey = projectedKey(result.event.sourceKey);
    const familySourceKey = projectedKey(result.family.sourceKey);
    const eventType = classifyAtlasScheduleEvent(raw);

    const referencedWarIds = new Set(raw.warIds);
    const eventWars = new Map();
    for (const warId of referencedWarIds) {
      const war = warsById.get(warId);
      if (war) {
        eventWars.set(
          war.id,
          filterAtlasWarToEventWindow(war, raw, { preserveFullAudit: true }),
        );
      }
    }
    for (const war of warsByEventId.get(raw.id) ?? []) {
      eventWars.set(
        war.id,
        filterAtlasWarToEventWindow(war, raw, { preserveFullAudit: true }),
      );
    }
    const inferredWar = inferredWars.associations.get(raw.id);
    if (inferredWar) eventWars.set(inferredWar.war.id, inferredWar.war);
    const missingWarIds = [...referencedWarIds].filter(
      (warId) => !warsById.has(warId),
    );
    const missingWarIssues = missingWarIds.map((warId) => ({
      sourceKey: projectedKey(`atlas:JP:event:${raw.id}:missing-war:${warId}`),
      severity: "WARNING",
      message: `${raw.name} referenced war ${warId}, but that war was absent from the Atlas export. Quest rewards require review.`,
    }));
    const inferredWarIssues = inferredWar
      ? [
          {
            sourceKey: projectedKey(
              `atlas:JP:event:${raw.id}:inferred-war:${inferredWar.war.id}`,
            ),
            severity: "WARNING",
            message: `${raw.name} was linked to Atlas war ${inferredWar.war.id} from ${inferredWar.exactOpeningQuests} quest opening time match${inferredWar.exactOpeningQuests === 1 ? "" : "es"}. The extracted rewards are unreviewed.`,
          },
        ]
      : [];
    const unresolvedWarIssues = inferredWars.ambiguousEventIds.has(raw.id)
      ? [
          {
            sourceKey: projectedKey(`atlas:JP:event:${raw.id}:ambiguous-war`),
            severity: "WARNING",
            message: `${raw.name} matched more than one Atlas war at its opening time. Quest rewards require review.`,
          },
        ]
      : inferredWars.unresolvedEventIds.has(raw.id)
        ? [
            {
              sourceKey: projectedKey(`atlas:JP:event:${raw.id}:missing-war`),
              severity: "WARNING",
              message: `${raw.name} has no safely inferred Atlas war. Quest rewards require review.`,
            },
          ]
        : [];
    const warResults = [...eventWars.values()].map((war) =>
      normalizeAtlasWarRewards(war, {
        region: "JP",
        retrievedAt: options.retrievedAt,
        contentHash: options.warContentHash ?? null,
        eventId: raw.id,
        eventSourceKey,
        eventStartsAt: raw.startedAt,
        eventEndsAt: raw.endedAt,
      }),
    );

    const sourceTimes = {
      type: eventType ?? "OTHER",
      sourceStartsAt: dateFromUnix(scheduleRaw.startedAt).toISOString(),
      sourceStartsAtPrecision: result.event.startsAtPrecision,
      sourceEndsAt: result.event.endsAt,
      sourceEndsAtPrecision: result.event.endsAtPrecision,
    };
    const timing = projectJpEventTiming(sourceTimes);
    const { issues: timingIssues, ...projectedTiming } = timing;

    const projectedRewards = [
      ...result.rewardSources,
      ...warResults.flatMap(({ rewardSources }) => rewardSources),
    ].map((source) => {
      const sourceKey = projectedKey(source.sourceKey);
      return {
        ...source,
        sourceKey,
        eventSourceKey,
        status: "PROJECTED",
        rewards: source.rewards.map((reward) => {
          // Only finite event quest openings and end estimates establish a
          // relation. Independent mission/shop periods remain unclassified.
          const dateBasis =
            projectedTiming.projectionMethod === "TWO_CALENDAR_YEARS"
              ? "UNKNOWN"
              : reward.expectedAt &&
                  reward.expectedAt === sourceTimes.sourceEndsAt
                ? "EVENT_END"
                : ["QUEST_CLEAR", "CHALLENGE_QUEST"].includes(source.type) &&
                    reward.expectedAt !== null &&
                    reward.expectedAt >= sourceTimes.sourceStartsAt &&
                    sourceTimes.sourceEndsAt !== null &&
                    reward.expectedAt <= sourceTimes.sourceEndsAt
                  ? "START_RELATIVE"
                  : "UNKNOWN";
          return projectEventRelativeReward(
            {
              ...reward,
              dateBasis,
              sourceKey: projectedKey(reward.sourceKey),
              expectedAt: projectIso(reward.expectedAt),
              reviewedAt: null,
            },
            source.type,
            { ...sourceTimes, ...projectedTiming },
            reward.expectedAt ?? undefined,
          );
        }),
      };
    });

    return {
      source: result.source,
      family: {
        ...result.family,
        sourceKey: familySourceKey,
      },
      event: {
        ...result.event,
        sourceKey: eventSourceKey,
        familySourceKey,
        type: eventType,
        ...projectedTiming,
        status: "PROJECTED",
        sourceStartsAt: result.event.startsAt,
        sourceStartsAtPrecision: result.event.startsAtPrecision,
        sourceEndsAt: result.event.endsAt,
        sourceEndsAtPrecision: result.event.endsAt
          ? result.event.endsAtPrecision
          : null,
        lastSyncedAt: options.retrievedAt,
        sourceContentHash: options.contentHash,
        hasLottery: Boolean(result.event.hasLottery),
        hasRaid: [...eventWars.values()].some(atlasWarHasRaid),
      },
      sources: [result.source, ...warResults.map(({ source }) => source)],
      rewardSources: projectedRewards,
      issues: [
        ...unknownRewardTimingIssues(
          {
            ...sourceTimes,
            ...projectedTiming,
            sourceKey: eventSourceKey,
            name: result.event.name,
          },
          projectedRewards,
        ),
        ...eventTimingIssues(
          { sourceKey: eventSourceKey, name: result.event.name },
          timingIssues,
        ),
        ...result.issues.map((issue) => ({
          ...issue,
          sourceKey: projectedKey(issue.sourceKey),
        })),
        ...warResults.flatMap(({ issues }) =>
          issues.map((issue) => ({
            ...issue,
            sourceKey: projectedKey(issue.sourceKey),
          })),
        ),
        ...missingWarIssues,
        ...inferredWarIssues,
        ...unresolvedWarIssues,
      ],
      eventAudit: result.audit,
      playableEvent:
        eventType !== null &&
        new Set(["MAIN_EVENT", "QUEST_RELEASE"]).has(eventType),
      warAudit: {
        checkedWarIds: [...eventWars.keys()],
        rewardedWarIds: [...eventWars.values()]
          .filter(
            (_war, index) => (warResults[index]?.rewardSources.length ?? 0) > 0,
          )
          .map(({ id }) => id),
        rewardDefinitions: warResults.reduce(
          (count, warResult) =>
            count +
            warResult.rewardSources.reduce(
              (sourceCount, source) => sourceCount + source.rewards.length,
              0,
            ),
          0,
        ),
        trackedGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.trackedGiftLocations ?? 0),
          0,
        ),
        questPresentLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.questPresentLocations ?? 0),
          0,
        ),
        ignoredSelectionGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.ignoredSelectionGiftLocations ?? 0),
          0,
        ),
        ignoredSpotGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.ignoredSpotGiftLocations ?? 0),
          0,
        ),
        eligibleSelectionGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.eligibleSelectionGiftLocations ?? 0),
          0,
        ),
        replacementGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.replacementGiftLocations ?? 0),
          0,
        ),
        unknownGiftLocations: warResults.reduce(
          (count, warResult) =>
            count + (warResult.audit?.unknownGiftLocations ?? 0),
          0,
        ),
        missingWarIds,
        inferredWarId: inferredWar?.war.id ?? null,
        unresolvedInferredWar: inferredWars.unresolvedEventIds.has(raw.id),
        ambiguousInferredWar: inferredWars.ambiguousEventIds.has(raw.id),
        shadowedByFiniteRelease:
          inferredWars.shadowedEventIds?.has(raw.id) ?? false,
      },
    };
  });

  const sources = [
    ...new Map(
      normalized
        .flatMap(({ sources: eventSources }) => eventSources)
        .map((source) => [source.sourceKey, source]),
    ).values(),
  ];
  const checkedWarIds = new Set(
    normalized.flatMap(({ warAudit }) => warAudit.checkedWarIds),
  );
  const rewardedWarIds = new Set(
    normalized.flatMap(({ warAudit }) => warAudit.rewardedWarIds),
  );

  return {
    schemaVersion: 1,
    generatedAt: options.retrievedAt,
    review: {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: "Schedule dates publish automatically. Extracted rewards remain marked as unreviewed.",
    },
    sources,
    families: normalized.map(({ family }) => family),
    events: normalized.map(({ event }) => event),
    rewardSources: normalized.flatMap(({ rewardSources }) => rewardSources),
    issues: normalized.flatMap(({ issues }) => issues),
    stats: {
      fetched: rawEvents.length,
      selected: selected.length,
      excluded: rawEvents.length - selected.length,
      trackedEventGiftLocations: normalized.reduce(
        (count, { eventAudit }) =>
          count + (eventAudit?.trackedGiftLocations ?? 0),
        0,
      ),
      trackedEventShopTargets: normalized.reduce(
        (count, { eventAudit }) =>
          count + (eventAudit?.trackedShopTargets ?? 0),
        0,
      ),
      unknownEventGiftLocations: normalized.reduce(
        (count, { eventAudit }) =>
          count + (eventAudit?.unknownGiftLocations ?? 0),
        0,
      ),
      eventsWithWarsChecked: normalized.filter(
        ({ warAudit }) => warAudit.checkedWarIds.length > 0,
      ).length,
      playableEventsSelected: normalized.filter(
        ({ playableEvent }) => playableEvent,
      ).length,
      playableEventsWithWarsChecked: normalized.filter(
        ({ playableEvent, warAudit }) =>
          playableEvent && warAudit.checkedWarIds.length > 0,
      ).length,
      playableEventsWithoutSafeWar: normalized.filter(
        ({ playableEvent, warAudit }) =>
          playableEvent &&
          warAudit.checkedWarIds.length === 0 &&
          !warAudit.shadowedByFiniteRelease,
      ).length,
      playableEventsShadowedByFiniteRelease: normalized.filter(
        ({ playableEvent, warAudit }) =>
          playableEvent && warAudit.shadowedByFiniteRelease,
      ).length,
      eventWarAssociationsChecked: normalized.reduce(
        (count, { warAudit }) => count + warAudit.checkedWarIds.length,
        0,
      ),
      uniqueWarsChecked: checkedWarIds.size,
      warsWithTrackedRewards: rewardedWarIds.size,
      warRewardDefinitions: normalized.reduce(
        (count, { warAudit }) => count + warAudit.rewardDefinitions,
        0,
      ),
      trackedWarGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.trackedGiftLocations,
        0,
      ),
      questPresentGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.questPresentLocations,
        0,
      ),
      ignoredSelectionGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.ignoredSelectionGiftLocations,
        0,
      ),
      ignoredSpotGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.ignoredSpotGiftLocations,
        0,
      ),
      eligibleSelectionGiftLocations: normalized.reduce(
        (count, { warAudit }) =>
          count + warAudit.eligibleSelectionGiftLocations,
        0,
      ),
      replacementGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.replacementGiftLocations,
        0,
      ),
      unknownWarGiftLocations: normalized.reduce(
        (count, { warAudit }) => count + warAudit.unknownGiftLocations,
        0,
      ),
      missingReferencedWars: normalized.reduce(
        (count, { warAudit }) => count + warAudit.missingWarIds.length,
        0,
      ),
      inferredWarAssociations: normalized.filter(
        ({ warAudit }) => warAudit.inferredWarId !== null,
      ).length,
      unresolvedPlayableWarAssociations: normalized.filter(
        ({ warAudit }) => warAudit.unresolvedInferredWar,
      ).length,
      ambiguousPlayableWarAssociations: normalized.filter(
        ({ warAudit }) => warAudit.ambiguousInferredWar,
      ).length,
    },
  };
}
