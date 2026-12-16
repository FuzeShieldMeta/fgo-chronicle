import { describe, expect, it } from "vitest";

import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import {
  canonicalPlannerStateJson,
  createEmptyPlannerStatePayload,
  hashPlannerState,
  hasMeaningfulPlannerData,
  loadPlannerSyncMarker,
  plannerSyncMarkerStorageKey,
  prettyPlannerStateJson,
  reconcilePlannerCopies,
  savePlannerSyncMarker,
  type PlannerCloudSnapshot,
  type PlannerSyncMarker,
} from "~/app/timeline/_lib/planner-state";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const hashC = "c".repeat(64);

function cloud(revision = 1): PlannerCloudSnapshot {
  return {
    payload: createEmptyPlannerStatePayload(),
    revision,
    updatedAt: new Date("2026-09-11T00:00:00Z"),
  };
}

function marker(revision = 1, payloadHash = hashA): PlannerSyncMarker {
  return {
    version: 1,
    userId: "user-1",
    revision,
    payloadHash,
  };
}

describe("planner state payloads", () => {
  it("treats only user-entered planner data as meaningful", () => {
    const empty = createEmptyPlannerStatePayload();
    expect(hasMeaningfulPlannerData(empty)).toBe(false);
    expect(
      hasMeaningfulPlannerData({
        ...empty,
        rewardPreferences: {
          version: 1,
          includedByRewardId: { reward: true },
        },
      }),
    ).toBe(true);
    expect(
      hasMeaningfulPlannerData({
        ...empty,
        wishlist: [
          {
            key: "banner:summer-1",
            name: "Summer Pickup",
            startsAtIso: "2026-08-01T00:00:00.000Z",
            tier: "MUST_PULL",
          },
        ],
      }),
    ).toBe(true);
  });

  it("preserves wishlist items in canonical JSON and hashes", async () => {
    const base = createEmptyPlannerStatePayload();
    const withWishlist = {
      ...base,
      wishlist: [
        {
          key: "banner:summer-1",
          name: "Summer Pickup",
          startsAtIso: "2026-08-01T00:00:00.000Z",
          tier: "MUST_PULL" as const,
        },
      ],
    };
    expect(canonicalPlannerStateJson(withWishlist)).toContain(
      "banner:summer-1",
    );
    await expect(hashPlannerState(withWishlist)).resolves.not.toBe(
      await hashPlannerState(base),
    );
  });

  it("preserves classicStacking in profile JSON and hashes", async () => {
    const profile = createDefaultPlayerForecastProfile("2026-09-11");
    const defaultPayload = {
      ...createEmptyPlannerStatePayload(),
      profile,
    };
    const classicPayload = {
      ...defaultPayload,
      profile: { ...profile, classicStacking: true },
    };

    expect(canonicalPlannerStateJson(classicPayload)).toContain(
      '"classicStacking":true',
    );
    await expect(hashPlannerState(classicPayload)).resolves.not.toBe(
      await hashPlannerState(defaultPayload),
    );
  });

  it("uses stable canonical JSON and hashes", async () => {
    const first = createEmptyPlannerStatePayload();
    const second = {
      summonSessions: [],
      rewardPreferences: { includedByRewardId: {}, version: 1 as const },
      profile: null,
      version: 1 as const,
    };
    expect(canonicalPlannerStateJson(first)).toBe(
      canonicalPlannerStateJson(second),
    );
    expect(prettyPlannerStateJson(first)).toContain("\n  ");
    expect(JSON.parse(prettyPlannerStateJson(first))).toEqual(
      JSON.parse(canonicalPlannerStateJson(first)),
    );
    await expect(hashPlannerState(first)).resolves.toBe(
      await hashPlannerState(second),
    );
  });
});

describe("planner copy reconciliation", () => {
  it("uploads meaningful local data when no cloud copy exists", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashA,
        cloud: null,
        cloudHash: null,
        marker: null,
      }),
    ).toEqual({ action: "UPLOAD", expectedRevision: null });
  });

  it("uses cloud data when an untracked local copy is empty", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: false,
        localHash: hashA,
        cloud: cloud(),
        cloudHash: hashB,
        marker: null,
      }),
    ).toEqual({ action: "USE_CLOUD" });
  });

  it("requires a choice for two meaningful untracked copies", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashA,
        cloud: cloud(),
        cloudHash: hashB,
        marker: null,
      }),
    ).toEqual({ action: "CONFLICT" });
  });

  it("uploads a local-only change against the accepted revision", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashB,
        cloud: cloud(3),
        cloudHash: hashA,
        marker: marker(3, hashA),
      }),
    ).toEqual({ action: "UPLOAD", expectedRevision: 3 });
  });

  it("does not treat a revision-only cloud write as a content conflict", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashB,
        cloud: cloud(4),
        cloudHash: hashA,
        marker: marker(3, hashA),
      }),
    ).toEqual({ action: "UPLOAD", expectedRevision: 4 });
  });

  it("downloads a cloud-only change", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashA,
        cloud: cloud(4),
        cloudHash: hashB,
        marker: marker(3, hashA),
      }),
    ).toEqual({ action: "USE_CLOUD" });
  });

  it("surfaces a conflict when local storage is suddenly empty despite a sync marker", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: false,
        localHash: hashB,
        cloud: cloud(3),
        cloudHash: hashA,
        marker: marker(3, hashA),
      }),
    ).toEqual({ action: "CONFLICT" });
  });

  it("requires a choice when both tracked copies changed", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashB,
        cloud: cloud(4),
        cloudHash: hashC,
        marker: marker(3, hashA),
      }),
    ).toEqual({ action: "CONFLICT" });
  });

  it("isolates previous account data when switching to a different Google account", () => {
    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashA,
        cloud: null,
        cloudHash: null,
        marker: null,
        localOwnerUserId: "user-1",
        userId: "user-2",
      }),
    ).toEqual({ action: "CLEAR_LOCAL" });

    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashA,
        cloud: cloud(3),
        cloudHash: hashB,
        marker: null,
        localOwnerUserId: "user-1",
        userId: "user-2",
      }),
    ).toEqual({ action: "USE_CLOUD" });

    expect(
      reconcilePlannerCopies({
        localMeaningful: true,
        localHash: hashC,
        cloud: null,
        cloudHash: null,
        marker: null,
        localOwnerUserId: null,
        userId: "user-2",
      }),
    ).toEqual({ action: "UPLOAD", expectedRevision: null });
  });
});

describe("planner sync markers", () => {
  it("loads a valid marker only for its user", () => {
    const storage = new MemoryStorage();
    savePlannerSyncMarker(storage, marker(3, hashB));

    expect(loadPlannerSyncMarker(storage, "user-1")).toEqual(marker(3, hashB));
    expect(loadPlannerSyncMarker(storage, "user-2")).toBeNull();
  });

  it("ignores malformed marker data", () => {
    const storage = new MemoryStorage();
    storage.setItem(plannerSyncMarkerStorageKey, "not-json");

    expect(loadPlannerSyncMarker(storage, "user-1")).toBeNull();
  });
});
