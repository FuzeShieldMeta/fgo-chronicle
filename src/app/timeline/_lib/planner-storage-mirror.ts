import {
  destinyOrderPicksStorageKey,
  gssrRatingsStorageKey,
} from "~/app/timeline/_lib/paid-planner-state";
import {
  plannerStatePayloadSchema,
  type PlannerStatePayload,
} from "~/app/timeline/_lib/planner-state";
import {
  forecastResourceTypes,
  playerForecastStorageKey,
} from "~/app/timeline/_lib/player-forecast";
import { rewardPreferencesStorageKey } from "~/app/timeline/_lib/reward-preferences";
import { summonSessionsStorageKey } from "~/app/timeline/_lib/summon-session";
import { timelineDisplayStorageKeys } from "~/app/timeline/_lib/timeline-display-defaults";
import { wishlistStorageKey } from "~/app/timeline/_lib/wishlist";

export const plannerMirrorDbName = "fgo-chronicle-mirror";
export const plannerMirrorDbVersion = 1;
export const plannerMirrorStoreName = "snapshots";
export const plannerMirrorRecordKey = "planner-state:v1";

export type MirroredPlannerSnapshot = {
  payload: PlannerStatePayload;
  ownerUserId: string | null;
};

type MirroredPlannerRecord = {
  payload: PlannerStatePayload;
  ownerUserId?: string | null;
  updatedAt: number;
};

type StorageManagerLike = Pick<StorageManager, "persist" | "persisted">;

const plannerDataStorageKeys: ReadonlySet<string> = new Set([
  playerForecastStorageKey,
  rewardPreferencesStorageKey,
  summonSessionsStorageKey,
  wishlistStorageKey,
  gssrRatingsStorageKey,
  destinyOrderPicksStorageKey,
]);

const plannerWatchedStorageKeys: ReadonlySet<string> = new Set([
  ...plannerDataStorageKeys,
  timelineDisplayStorageKeys.resourceDetails,
  timelineDisplayStorageKeys.categoryRailCompact,
  timelineDisplayStorageKeys.pullFragments,
  timelineDisplayStorageKeys.classicStacking,
  ...forecastResourceTypes.map((resource) =>
    timelineDisplayStorageKeys.resourceVisibility(resource),
  ),
]);

export function isPlannerStorageKey(key: string | null): boolean {
  return key === null || plannerWatchedStorageKeys.has(key);
}

function resolveIndexedDb(idbFactory?: IDBFactory): IDBFactory | null {
  if (idbFactory) return idbFactory;
  if (typeof globalThis === "undefined" || !("indexedDB" in globalThis)) {
    return null;
  }
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

export function isIndexedDbAvailable(idbFactory?: IDBFactory): boolean {
  return resolveIndexedDb(idbFactory) !== null;
}

function openMirrorDatabase(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(plannerMirrorDbName, plannerMirrorDbVersion);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(plannerMirrorStoreName)) {
        db.createObjectStore(plannerMirrorStoreName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB open failed."));
  });
}

function extractMirroredSnapshot(raw: unknown): MirroredPlannerSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { payload?: unknown; ownerUserId?: unknown };
  const candidate = "payload" in record ? record.payload : raw;
  const parsed = plannerStatePayloadSchema.safeParse(candidate);
  if (!parsed.success) return null;
  const ownerUserId =
    typeof record.ownerUserId === "string" && record.ownerUserId.length > 0
      ? record.ownerUserId
      : null;
  return { payload: parsed.data, ownerUserId };
}

export async function readPlannerMirrorRecord(
  idbFactory?: IDBFactory,
): Promise<MirroredPlannerSnapshot | null> {
  const idb = resolveIndexedDb(idbFactory);
  if (!idb) return null;

  let db: IDBDatabase | null = null;
  try {
    db = await openMirrorDatabase(idb);
    const openDb = db;
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = openDb.transaction(plannerMirrorStoreName, "readonly");
      const store = tx.objectStore(plannerMirrorStoreName);
      const request = store.get(plannerMirrorRecordKey);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("IndexedDB read failed."));
    });
    return extractMirroredSnapshot(raw);
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function readPlannerMirror(
  idbFactory?: IDBFactory,
): Promise<PlannerStatePayload | null> {
  const snapshot = await readPlannerMirrorRecord(idbFactory);
  return snapshot?.payload ?? null;
}

export async function writePlannerMirror(
  payload: PlannerStatePayload,
  idbFactory?: IDBFactory,
  ownerUserId: string | null = null,
): Promise<boolean> {
  const idb = resolveIndexedDb(idbFactory);
  if (!idb) return false;

  const validated = plannerStatePayloadSchema.safeParse(payload);
  if (!validated.success) return false;

  let db: IDBDatabase | null = null;
  try {
    db = await openMirrorDatabase(idb);
    const openDb = db;
    const record: MirroredPlannerRecord = {
      payload: validated.data,
      ownerUserId: ownerUserId && ownerUserId.length > 0 ? ownerUserId : null,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = openDb.transaction(plannerMirrorStoreName, "readwrite");
      const store = tx.objectStore(plannerMirrorStoreName);
      store.put(record, plannerMirrorRecordKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("IndexedDB write failed."));
      tx.onabort = () =>
        reject(tx.error ?? new Error("IndexedDB write aborted."));
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export async function clearPlannerMirror(
  idbFactory?: IDBFactory,
): Promise<boolean> {
  const idb = resolveIndexedDb(idbFactory);
  if (!idb) return false;

  let db: IDBDatabase | null = null;
  try {
    db = await openMirrorDatabase(idb);
    const openDb = db;
    await new Promise<void>((resolve, reject) => {
      const tx = openDb.transaction(plannerMirrorStoreName, "readwrite");
      const store = tx.objectStore(plannerMirrorStoreName);
      store.delete(plannerMirrorRecordKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("IndexedDB clear failed."));
      tx.onabort = () =>
        reject(tx.error ?? new Error("IndexedDB clear aborted."));
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

function resolveStorageManager(
  storageManager?: StorageManagerLike,
): StorageManagerLike | null {
  const manager =
    storageManager ??
    (typeof navigator !== "undefined" ? navigator.storage : undefined);
  if (
    !manager ||
    typeof manager.persisted !== "function" ||
    typeof manager.persist !== "function"
  ) {
    return null;
  }
  return manager;
}

export function isPersistentStorageSupported(
  storageManager?: StorageManagerLike,
): boolean {
  return resolveStorageManager(storageManager) !== null;
}

export async function isPlannerStoragePersisted(
  storageManager?: StorageManagerLike,
): Promise<boolean> {
  const manager = resolveStorageManager(storageManager);
  if (!manager) return false;
  try {
    return await manager.persisted();
  } catch {
    return false;
  }
}

export async function requestPersistentPlannerStorage(
  storageManager?: StorageManagerLike,
): Promise<boolean> {
  const manager = resolveStorageManager(storageManager);
  if (!manager) return false;
  try {
    const alreadyPersisted = await manager.persisted();
    if (alreadyPersisted) return true;
    return await manager.persist();
  } catch {
    return false;
  }
}
