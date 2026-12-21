import { z } from "zod";

import {
  playerForecastProfileSchema,
  type PlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  rewardPreferencesSchema,
  type RewardPreferences,
} from "~/app/timeline/_lib/reward-preferences";
import {
  summonSessionSchema,
  type SummonSession,
} from "~/app/timeline/_lib/summon-session";
import {
  destinyOrderPicksMapSchema,
  gssrRatingsSchema,
  type DestinyOrderPicksMap,
  type GssrRatingsMap,
} from "~/app/timeline/_lib/paid-planner-state";
import {
  wishlistItemSchema,
  type WishlistItem,
} from "~/app/timeline/_lib/wishlist";

export const MAX_PLANNER_STATE_BYTES = 512 * 1024;

export const plannerStatePayloadSchema = z.object({
  version: z.literal(1),
  profile: playerForecastProfileSchema.nullable(),
  rewardPreferences: rewardPreferencesSchema,
  summonSessions: z.array(summonSessionSchema).max(500),
  wishlist: z.array(wishlistItemSchema).max(500).default([]),
  gssrRatings: gssrRatingsSchema.default({}),
  destinyOrderPicks: destinyOrderPicksMapSchema.default({}),
});

export type PlannerStatePayload = z.infer<typeof plannerStatePayloadSchema>;
export type PlannerStatePayloadInput = z.input<
  typeof plannerStatePayloadSchema
>;

export type PlannerCloudSnapshot = {
  payload: PlannerStatePayload;
  revision: number;
  updatedAt: Date;
};

export const plannerSyncMarkerSchema = z.object({
  version: z.literal(1),
  userId: z.string().min(1),
  revision: z.number().int().positive(),
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type PlannerSyncMarker = z.infer<typeof plannerSyncMarkerSchema>;

export const plannerSyncMarkerStorageKey = "fgo-chronicle:planner-sync:v1";
export const plannerLocalOwnerStorageKey = "fgo-chronicle:planner-owner:v1";

const plannerLocalOwnerSchema = z.object({
  version: z.literal(1),
  userId: z.string().min(1),
});

export function createPlannerStatePayload({
  profile,
  rewardPreferences,
  summonSessions,
  wishlist = [],
  gssrRatings = {},
  destinyOrderPicks = {},
}: {
  profile: PlayerForecastProfile | null;
  rewardPreferences: RewardPreferences;
  summonSessions: SummonSession[];
  wishlist?: WishlistItem[];
  gssrRatings?: GssrRatingsMap;
  destinyOrderPicks?: DestinyOrderPicksMap;
}): PlannerStatePayload {
  return plannerStatePayloadSchema.parse({
    version: 1,
    profile,
    rewardPreferences,
    summonSessions,
    wishlist,
    gssrRatings,
    destinyOrderPicks,
  });
}

export function createEmptyPlannerStatePayload(): PlannerStatePayload {
  return {
    version: 1,
    profile: null,
    rewardPreferences: createRewardPreferences(),
    summonSessions: [],
    wishlist: [],
    gssrRatings: {},
    destinyOrderPicks: {},
  };
}

export function hasMeaningfulPlannerData(payload: PlannerStatePayloadInput) {
  return (
    payload.profile !== null ||
    Object.keys(payload.rewardPreferences.includedByRewardId).length > 0 ||
    payload.summonSessions.length > 0 ||
    (payload.wishlist?.length ?? 0) > 0 ||
    Object.keys(payload.gssrRatings ?? {}).length > 0 ||
    Object.values(payload.destinyOrderPicks ?? {}).some(
      (picks) => Object.keys(picks).length > 0,
    )
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}

export function canonicalPlannerStateJson(payload: PlannerStatePayloadInput) {
  return JSON.stringify(canonicalize(plannerStatePayloadSchema.parse(payload)));
}

export function prettyPlannerStateJson(payload: PlannerStatePayloadInput) {
  return JSON.stringify(
    canonicalize(plannerStatePayloadSchema.parse(payload)),
    null,
    2,
  );
}

export async function hashPlannerState(payload: PlannerStatePayloadInput) {
  const bytes = new TextEncoder().encode(canonicalPlannerStateJson(payload));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function loadAnyPlannerSyncMarker(
  storage: Storage,
): PlannerSyncMarker | null {
  try {
    const stored = storage.getItem(plannerSyncMarkerStorageKey);
    if (!stored) return null;
    const result = plannerSyncMarkerSchema.safeParse(JSON.parse(stored));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function loadPlannerSyncMarker(
  storage: Storage,
  userId: string,
): PlannerSyncMarker | null {
  const marker = loadAnyPlannerSyncMarker(storage);
  return marker?.userId === userId ? marker : null;
}

export function savePlannerSyncMarker(
  storage: Storage,
  marker: PlannerSyncMarker,
) {
  storage.setItem(
    plannerSyncMarkerStorageKey,
    JSON.stringify(plannerSyncMarkerSchema.parse(marker)),
  );
}

export function clearPlannerSyncMarker(storage: Storage) {
  storage.removeItem(plannerSyncMarkerStorageKey);
}

export function loadPlannerLocalOwner(storage: Storage): string | null {
  try {
    const stored = storage.getItem(plannerLocalOwnerStorageKey);
    if (!stored) return null;
    const result = plannerLocalOwnerSchema.safeParse(JSON.parse(stored));
    return result.success ? result.data.userId : null;
  } catch {
    return null;
  }
}

export function savePlannerLocalOwner(storage: Storage, userId: string) {
  storage.setItem(
    plannerLocalOwnerStorageKey,
    JSON.stringify(plannerLocalOwnerSchema.parse({ version: 1, userId })),
  );
}

export function clearPlannerLocalOwner(storage: Storage) {
  storage.removeItem(plannerLocalOwnerStorageKey);
}

export type PlannerReconciliation =
  | { action: "IDLE" }
  | { action: "ACCEPT_CLOUD" }
  | { action: "USE_CLOUD" }
  | { action: "CLEAR_LOCAL" }
  | { action: "UPLOAD"; expectedRevision: number | null }
  | { action: "CONFLICT" };

export function reconcilePlannerCopies({
  localMeaningful,
  localHash,
  cloud,
  cloudHash,
  marker,
  localOwnerUserId,
  userId,
}: {
  localMeaningful: boolean;
  localHash: string;
  cloud: PlannerCloudSnapshot | null;
  cloudHash: string | null;
  marker: PlannerSyncMarker | null;
  localOwnerUserId?: string | null;
  userId?: string;
}): PlannerReconciliation {
  if (localOwnerUserId && userId && localOwnerUserId !== userId) {
    if (cloud) return { action: "USE_CLOUD" };
    return localMeaningful ? { action: "CLEAR_LOCAL" } : { action: "IDLE" };
  }
  if (!cloud) {
    return localMeaningful
      ? { action: "UPLOAD", expectedRevision: null }
      : { action: "IDLE" };
  }
  if (localHash === cloudHash) return { action: "ACCEPT_CLOUD" };
  if (!marker) {
    return localMeaningful ? { action: "CONFLICT" } : { action: "USE_CLOUD" };
  }

  const localChanged = localHash !== marker.payloadHash;
  const cloudChanged = cloudHash !== marker.payloadHash;
  if (!localChanged && cloudChanged) return { action: "USE_CLOUD" };
  if (localChanged && !cloudChanged) {
    if (!localMeaningful) return { action: "CONFLICT" };
    return { action: "UPLOAD", expectedRevision: cloud.revision };
  }
  return { action: "CONFLICT" };
}
