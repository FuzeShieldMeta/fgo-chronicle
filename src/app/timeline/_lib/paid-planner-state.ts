import { z } from "zod";
import type { GssrServantRating } from "~/shared/banner-format";

export const gssrRatingsStorageKey = "fgo-chronicle:gssr-ratings:v1";
export const destinyOrderPicksStorageKey =
  "fgo-chronicle:destiny-order-picks:v1";

export const gssrRatingSchema = z.enum(["want", "okay", "skip"]);

export const gssrRatingsSchema = z.record(
  z.string().regex(/^[1-9]\d*$/),
  gssrRatingSchema,
);

export const destinyOrderCampaignPicksSchema = z.record(
  z.string().min(1),
  z.number().int().positive(),
);

export const destinyOrderPicksMapSchema = z.record(
  z.string().min(1),
  destinyOrderCampaignPicksSchema,
);

export type GssrRatingsMap = Record<string, GssrServantRating>;
export type DestinyOrderPicksMap = Record<string, Record<string, number>>;

function resolveStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  return typeof window !== "undefined" ? window.localStorage : undefined;
}

const positiveIntegerKey = /^[1-9]\d*$/;

export function cleanGssrRatings(input: unknown): GssrRatingsMap {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const clean: GssrRatingsMap = {};
  for (const [key, value] of Object.entries(input)) {
    const parsedRating = gssrRatingSchema.safeParse(value);
    if (!parsedRating.success) continue;
    const normalisedKey = positiveIntegerKey.test(key)
      ? key
      : Number.isSafeInteger(Number(key)) && Number(key) > 0
        ? String(Number(key))
        : null;
    if (normalisedKey) {
      clean[normalisedKey] = parsedRating.data;
    }
  }
  return clean;
}

export function cleanDestinyOrderPicksMap(
  input: unknown,
): DestinyOrderPicksMap {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const clean: DestinyOrderPicksMap = {};
  for (const [campaignKey, rawEntry] of Object.entries(input)) {
    if (
      !campaignKey ||
      !rawEntry ||
      typeof rawEntry !== "object" ||
      Array.isArray(rawEntry)
    ) {
      continue;
    }
    const cleanEntry: Record<string, number> = {};
    for (const [poolKey, servantId] of Object.entries(
      rawEntry as Record<string, unknown>,
    )) {
      if (
        poolKey &&
        typeof servantId === "number" &&
        Number.isSafeInteger(servantId) &&
        servantId > 0
      ) {
        cleanEntry[poolKey] = servantId;
      }
    }
    if (Object.keys(cleanEntry).length > 0) {
      clean[campaignKey] = cleanEntry;
    }
  }
  return clean;
}

export function loadGssrRatings(storage?: Storage): GssrRatingsMap {
  const store = resolveStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(gssrRatingsStorageKey);
    if (!raw) return {};
    return cleanGssrRatings(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveGssrRatings(
  ratings: GssrRatingsMap,
  storage?: Storage,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      gssrRatingsStorageKey,
      JSON.stringify(cleanGssrRatings(ratings)),
    );
  } catch {
    // Ignore storage errors when browser storage is unavailable.
  }
}

export function loadAllDestinyOrderPicks(
  storage?: Storage,
): DestinyOrderPicksMap {
  const store = resolveStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(destinyOrderPicksStorageKey);
    if (!raw) return {};
    return cleanDestinyOrderPicksMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveAllDestinyOrderPicks(
  all: DestinyOrderPicksMap,
  storage?: Storage,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      destinyOrderPicksStorageKey,
      JSON.stringify(cleanDestinyOrderPicksMap(all)),
    );
  } catch {
    // Ignore storage errors when browser storage is unavailable.
  }
}

export function loadDestinyOrderPicks(
  campaignKey: string,
  storage?: Storage,
): Record<string, number> {
  return loadAllDestinyOrderPicks(storage)[campaignKey] ?? {};
}

export function saveDestinyOrderPicks(
  campaignKey: string,
  picks: Record<string, number>,
  storage?: Storage,
): void {
  const all = loadAllDestinyOrderPicks(storage);
  if (Object.keys(picks).length === 0) {
    delete all[campaignKey];
  } else {
    all[campaignKey] = picks;
  }
  saveAllDestinyOrderPicks(all, storage);
}
