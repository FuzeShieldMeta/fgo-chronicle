import { describe, expect, it, vi } from "vitest";

import {
  createEmptyPlannerStatePayload,
  type PlannerStatePayload,
} from "~/app/timeline/_lib/planner-state";
import {
  clearPlannerMirror,
  isIndexedDbAvailable,
  isPersistentStorageSupported,
  isPlannerStorageKey,
  isPlannerStoragePersisted,
  plannerMirrorRecordKey,
  plannerMirrorStoreName,
  readPlannerMirror,
  readPlannerMirrorRecord,
  requestPersistentPlannerStorage,
  writePlannerMirror,
} from "~/app/timeline/_lib/planner-storage-mirror";
import {
  createDefaultPlayerForecastProfile,
  playerForecastStorageKey,
} from "~/app/timeline/_lib/player-forecast";
import { timelineDisplayStorageKeys } from "~/app/timeline/_lib/timeline-display-defaults";

function createFakeIndexedDb(options?: {
  failOpen?: boolean;
  failTx?: boolean;
}) {
  const stores = new Map<string, Map<string, unknown>>();

  const idb = {
    open: () => {
      const request: {
        result: unknown;
        error: DOMException | null;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };

      const db = {
        objectStoreNames: {
          contains: (name: string) => stores.has(name),
        },
        createObjectStore: (name: string) => {
          const map = new Map<string, unknown>();
          stores.set(name, map);
          return map;
        },
        transaction: (storeName: string) => {
          const tx: {
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            onabort: (() => void) | null;
            error: DOMException | null;
            objectStore: () => {
              get: (key: string) => unknown;
              put: (value: unknown, key: string) => void;
              delete: (key: string) => void;
            };
          } = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
            objectStore: () => {
              const map = stores.get(storeName) ?? new Map<string, unknown>();
              stores.set(storeName, map);
              return {
                get: (key: string) => {
                  const getReq: {
                    result: unknown;
                    error: DOMException | null;
                    onsuccess: (() => void) | null;
                    onerror: (() => void) | null;
                  } = {
                    result: map.get(key),
                    error: null,
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    if (options?.failTx) {
                      getReq.error = new DOMException("Read failed");
                      getReq.onerror?.();
                    } else {
                      getReq.onsuccess?.();
                    }
                  });
                  return getReq;
                },
                put: (value: unknown, key: string) => {
                  queueMicrotask(() => {
                    if (options?.failTx) {
                      tx.error = new DOMException("Write failed");
                      tx.onerror?.();
                    } else {
                      map.set(key, value);
                      tx.oncomplete?.();
                    }
                  });
                },
                delete: (key: string) => {
                  queueMicrotask(() => {
                    if (options?.failTx) {
                      tx.error = new DOMException("Delete failed");
                      tx.onerror?.();
                    } else {
                      map.delete(key);
                      tx.oncomplete?.();
                    }
                  });
                },
              };
            },
          };
          return tx;
        },
        close: vi.fn(),
      };

      queueMicrotask(() => {
        if (options?.failOpen) {
          request.error = new DOMException("Open failed");
          request.onerror?.();
          return;
        }
        request.result = db;
        if (!stores.has(plannerMirrorStoreName)) {
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });

      return request;
    },
  } as unknown as IDBFactory;

  return { idb, stores };
}

function samplePayload(): PlannerStatePayload {
  return {
    ...createEmptyPlannerStatePayload(),
    profile: {
      ...createDefaultPlayerForecastProfile("2026-12-15"),
      snapshot: {
        effectiveDate: "2026-12-15",
        balances: {
          SAINT_QUARTZ: 450,
          SUMMON_TICKET: 20,
          SAINT_QUARTZ_FRAGMENT: 70,
          HOLY_GRAIL: 5,
          CRYSTALLIZED_LORE: 3,
        },
      },
    },
  };
}

describe("planner IndexedDB mirror", () => {
  it("writes, reads, and clears a valid planner snapshot with owner isolation", async () => {
    const { idb } = createFakeIndexedDb();
    const payload = samplePayload();

    expect(isIndexedDbAvailable(idb)).toBe(true);
    await expect(readPlannerMirror(idb)).resolves.toBeNull();
    await expect(writePlannerMirror(payload, idb, "user-a")).resolves.toBe(
      true,
    );
    await expect(readPlannerMirror(idb)).resolves.toEqual(payload);
    await expect(readPlannerMirrorRecord(idb)).resolves.toEqual({
      payload,
      ownerUserId: "user-a",
    });
    await expect(clearPlannerMirror(idb)).resolves.toBe(true);
    await expect(readPlannerMirror(idb)).resolves.toBeNull();
  });

  it("ignores corrupted records stored in IndexedDB", async () => {
    const { idb, stores } = createFakeIndexedDb();
    stores.set(
      plannerMirrorStoreName,
      new Map([[plannerMirrorRecordKey, { payload: { version: 99 } }]]),
    );

    await expect(readPlannerMirror(idb)).resolves.toBeNull();
  });

  it("fails gracefully when IndexedDB open or transactions fail", async () => {
    const brokenOpen = createFakeIndexedDb({ failOpen: true }).idb;
    const brokenTx = createFakeIndexedDb({ failTx: true }).idb;
    const payload = samplePayload();

    await expect(writePlannerMirror(payload, brokenOpen)).resolves.toBe(false);
    await expect(readPlannerMirror(brokenOpen)).resolves.toBeNull();
    await expect(clearPlannerMirror(brokenOpen)).resolves.toBe(false);

    await expect(writePlannerMirror(payload, brokenTx)).resolves.toBe(false);
    await expect(readPlannerMirror(brokenTx)).resolves.toBeNull();
    await expect(clearPlannerMirror(brokenTx)).resolves.toBe(false);
  });
});

describe("requestPersistentPlannerStorage", () => {
  it("checks persisted status silently without calling persist", async () => {
    const persist = vi.fn(async () => true);
    const manager = {
      persisted: vi.fn(async () => false),
      persist,
    };

    expect(isPersistentStorageSupported(manager)).toBe(true);
    await expect(isPlannerStoragePersisted(manager)).resolves.toBe(false);
    expect(persist).not.toHaveBeenCalled();
  });

  it("returns true immediately when storage is already persistent", async () => {
    const persist = vi.fn(async () => true);
    const manager = {
      persisted: vi.fn(async () => true),
      persist,
    };

    await expect(requestPersistentPlannerStorage(manager)).resolves.toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it("requests persistence when not yet persisted and handles errors safely", async () => {
    const granted = {
      persisted: vi.fn(async () => false),
      persist: vi.fn(async () => true),
    };
    await expect(requestPersistentPlannerStorage(granted)).resolves.toBe(true);
    expect(granted.persist).toHaveBeenCalledTimes(1);

    const failing = {
      persisted: vi.fn(async () => {
        throw new Error("Blocked");
      }),
      persist: vi.fn(async () => false),
    };
    await expect(requestPersistentPlannerStorage(failing)).resolves.toBe(false);
  });
});

describe("planner storage key helpers", () => {
  it("recognises planner keys and clear events for cross-tab sync", () => {
    expect(isPlannerStorageKey(null)).toBe(true);
    expect(isPlannerStorageKey(playerForecastStorageKey)).toBe(true);
    expect(
      isPlannerStorageKey(timelineDisplayStorageKeys.classicStacking),
    ).toBe(true);
    expect(isPlannerStorageKey("unrelated-key")).toBe(false);
  });
});
