import reviewedEventCategories from "~/data/reviewed-event-categories.json";
import storyChapters from "~/data/story-chapters.json";

export type EventClassificationCategory = "STORY" | "LOTTO" | "RAID" | "EVENT";

export interface ReviewedEventCategoryOverride {
  sourceKey?: string;
  name?: string;
  category?: EventClassificationCategory;
  storyWarId?: number;
  note?: string;
}

export interface EventRewardSourceSignal {
  type: string;
  sourceKey?: string | null;
  evidenceUrl?: string | null;
  rewards?: ReadonlyArray<{
    storyWarId?: number | null;
  }> | null;
}

export interface EventClassificationInput {
  sourceKey?: string | null;
  sourceUrl?: string | null;
  name: string;
  hasLottery?: boolean | null;
  hasRaid?: boolean | null;
  storyWarId?: number | null;
  rewardSources?: readonly EventRewardSourceSignal[] | null;
  overrides?: readonly ReviewedEventCategoryOverride[] | null;
  knownStoryWarIds?: ReadonlySet<number>;
}

export interface EventClassificationResult {
  category: EventClassificationCategory;
  storyWarId: number | null;
}

const DEFAULT_KNOWN_STORY_WAR_IDS: ReadonlySet<number> = new Set(
  storyChapters.map((chapter) => chapter.warId),
);

const DEFAULT_OVERRIDES: readonly ReviewedEventCategoryOverride[] =
  reviewedEventCategories.overrides ?? [];

const ATLAS_WAR_SOURCE_KEY_PATTERN = /^atlas:(?:JP|NA):war:(\d+)(?::|$)/i;
const ATLAS_WAR_URL_PATTERN = /\/war\/(\d+)(?:[/?#]|$)/i;

const CAMPAIGN_SUPPORT_TITLE_PATTERN =
  /\b(retrospective|clear support|pre-release|countdown|recollection|final dash|road to 7)\b|振り返り|クリア応援|開幕直前|カウントダウン|リコレクション|応援キャンペーン/i;

export function isCanonicalMainStoryWarId(
  warId: number | null | undefined,
  knownStoryWarIds: ReadonlySet<number> = DEFAULT_KNOWN_STORY_WAR_IDS,
): warId is number {
  return (
    typeof warId === "number" &&
    Number.isInteger(warId) &&
    warId > 0 &&
    knownStoryWarIds.has(warId)
  );
}

export function extractAtlasWarId(
  value: string | null | undefined,
): number | null {
  if (!value) return null;
  const match =
    ATLAS_WAR_SOURCE_KEY_PATTERN.exec(value) ??
    ATLAS_WAR_URL_PATTERN.exec(value);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function isCampaignSupportTitle(name: string): boolean {
  return CAMPAIGN_SUPPORT_TITLE_PATTERN.test(name);
}

function findManifestOverride(
  input: Pick<EventClassificationInput, "sourceKey" | "name">,
  overrides: readonly ReviewedEventCategoryOverride[],
): ReviewedEventCategoryOverride | null {
  if (overrides.length === 0) return null;
  if (input.sourceKey) {
    const byKey = overrides.find(
      (override) =>
        override.sourceKey && override.sourceKey === input.sourceKey,
    );
    if (byKey) return byKey;
  }
  const normalisedName = input.name.trim().toLowerCase();
  if (normalisedName) {
    const byName = overrides.find(
      (override) => override.name?.trim().toLowerCase() === normalisedName,
    );
    if (byName) return byName;
  }
  return null;
}

function findMainStoryQuestClearWarId(
  rewardSources: readonly EventRewardSourceSignal[] | null | undefined,
  knownStoryWarIds: ReadonlySet<number>,
): number | null {
  if (!rewardSources?.length) return null;
  for (const source of rewardSources) {
    if (source.type !== "QUEST_CLEAR") continue;
    const fromKey = extractAtlasWarId(source.sourceKey);
    if (isCanonicalMainStoryWarId(fromKey, knownStoryWarIds)) return fromKey;
    const fromUrl = extractAtlasWarId(source.evidenceUrl);
    if (isCanonicalMainStoryWarId(fromUrl, knownStoryWarIds)) return fromUrl;
    for (const reward of source.rewards ?? []) {
      if (isCanonicalMainStoryWarId(reward.storyWarId, knownStoryWarIds)) {
        return reward.storyWarId;
      }
    }
  }
  return null;
}

export function classifyEventCategory(
  input: EventClassificationInput,
): EventClassificationResult {
  const knownStoryWarIds =
    input.knownStoryWarIds ?? DEFAULT_KNOWN_STORY_WAR_IDS;
  const overrides = input.overrides ?? DEFAULT_OVERRIDES;

  const override = findManifestOverride(input, overrides);
  if (override) {
    const overrideWarId = isCanonicalMainStoryWarId(
      override.storyWarId,
      knownStoryWarIds,
    )
      ? override.storyWarId
      : null;
    if (override.category) {
      return { category: override.category, storyWarId: overrideWarId };
    }
    if (overrideWarId !== null) {
      return { category: "STORY", storyWarId: overrideWarId };
    }
  }

  if (input.hasLottery) return { category: "LOTTO", storyWarId: null };
  if (input.hasRaid) return { category: "RAID", storyWarId: null };

  const questClearStoryWarId = findMainStoryQuestClearWarId(
    input.rewardSources,
    knownStoryWarIds,
  );
  if (questClearStoryWarId !== null) {
    return { category: "STORY", storyWarId: questClearStoryWarId };
  }

  if (isCampaignSupportTitle(input.name)) {
    return { category: "EVENT", storyWarId: null };
  }

  const directWarId = [
    input.storyWarId,
    extractAtlasWarId(input.sourceKey),
    extractAtlasWarId(input.sourceUrl),
  ].find((warId): warId is number =>
    isCanonicalMainStoryWarId(warId, knownStoryWarIds),
  );
  if (directWarId !== undefined) {
    return { category: "STORY", storyWarId: directWarId };
  }

  return { category: "EVENT", storyWarId: null };
}
