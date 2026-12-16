import { describe, expect, it } from "vitest";

import {
  createRewardPreferences,
  loadRewardPreferences,
  resolveRewardInclusion,
  saveRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));

  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

describe("reward preferences", () => {
  it("uses empty preferences when storage has invalid data", () => {
    const storage = memoryStorage({
      "fgo-chronicle:reward-preferences:v1": "not-json",
    });

    expect(loadRewardPreferences(storage)).toEqual(createRewardPreferences());
  });

  it("stores a player's inclusion choice", () => {
    const storage = memoryStorage();
    const preferences = setRewardInclusion(
      createRewardPreferences(),
      "reward-1",
      false,
    );

    saveRewardPreferences(storage, preferences);

    expect(loadRewardPreferences(storage)).toEqual(preferences);
  });
});

describe("stored reward decisions", () => {
  it("preserves an explicit exclusion after a reload", () => {
    const storage = memoryStorage();
    saveRewardPreferences(
      storage,
      setRewardInclusion(createRewardPreferences(), "optional", false),
    );
    expect(
      resolveRewardInclusion(
        { id: "optional", nature: "CONDITIONAL", defaultIncluded: false },
        loadRewardPreferences(storage),
      ),
    ).toEqual({ included: false, inclusionResolved: true });
  });

  it("ignores unsupported preference versions", () => {
    const storage = memoryStorage({
      "fgo-chronicle:reward-preferences:v1": JSON.stringify({
        version: 2,
        includedByRewardId: { optional: true },
      }),
    });
    expect(loadRewardPreferences(storage)).toEqual(createRewardPreferences());
  });

  it("falls back when the browser refuses storage reads", () => {
    const storage = memoryStorage();
    storage.getItem = () => {
      throw new Error("Storage blocked");
    };
    expect(loadRewardPreferences(storage)).toEqual(createRewardPreferences());
  });

  it("salvages valid boolean overrides when one stored entry is malformed", () => {
    const storage = memoryStorage({
      "fgo-chronicle:reward-preferences:v1": JSON.stringify({
        version: 1,
        includedByRewardId: {
          "valid-include": true,
          "valid-exclude": false,
          "corrupt-entry": "yes",
          "": true,
        },
      }),
    });

    expect(loadRewardPreferences(storage)).toEqual({
      version: 1,
      includedByRewardId: {
        "valid-include": true,
        "valid-exclude": false,
      },
    });
  });
});

it("clears only the selected override and persists automatic mode", () => {
  const storage = memoryStorage();
  const original = setRewardInclusion(
    setRewardInclusion(createRewardPreferences(), "one", false),
    "two",
    true,
  );
  const automatic = setRewardInclusion(original, "one", null);
  expect(original.includedByRewardId.one).toBe(false);
  expect(automatic.includedByRewardId).toEqual({ two: true });
  saveRewardPreferences(storage, automatic);
  const loaded = loadRewardPreferences(storage);
  expect(Object.hasOwn(loaded.includedByRewardId, "one")).toBe(false);
  expect(
    resolveRewardInclusion(
      { id: "one", nature: "CONDITIONAL", defaultIncluded: false },
      loaded,
    ),
  ).toEqual({ included: false, inclusionResolved: false });
  expect(
    resolveRewardInclusion(
      { id: "one", nature: "CONDITIONAL", defaultIncluded: true },
      loaded,
    ),
  ).toEqual({ included: true, inclusionResolved: true });
});
