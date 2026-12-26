import { describe, expect, it } from "vitest";

import { isPlannerStorageKey } from "~/app/timeline/_lib/planner-storage-mirror";
import {
  defaultTimelineDisplaySettings,
  loadCategoryRailCompactPreference,
  loadClassicStackingPreference,
  loadHiddenResourcesPreference,
  loadPullFragmentsPreference,
  loadResourceDetailsPreference,
  timelineDisplayStorageKeys,
} from "~/app/timeline/_lib/timeline-display-defaults";

function storageOf(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("timeline-display-defaults", () => {
  it("resolves resourceDetails preference from localStorage and defaults to expanded", () => {
    const empty = storageOf();
    expect(loadResourceDetailsPreference(empty)).toBe(
      defaultTimelineDisplaySettings.resourceDetailsExpanded,
    );
    expect(loadResourceDetailsPreference(empty)).toBe(true);
    expect(
      loadResourceDetailsPreference(
        storageOf({ [timelineDisplayStorageKeys.resourceDetails]: "false" }),
      ),
    ).toBe(false);
    expect(
      loadResourceDetailsPreference(
        storageOf({ [timelineDisplayStorageKeys.resourceDetails]: "true" }),
      ),
    ).toBe(true);
  });

  it("resolves categoryRailCompact preference from localStorage and defaults to expanded", () => {
    expect(loadCategoryRailCompactPreference(storageOf())).toBe(
      defaultTimelineDisplaySettings.categoryRailCompact,
    );
    expect(loadCategoryRailCompactPreference(storageOf())).toBe(false);
    expect(
      loadCategoryRailCompactPreference(
        storageOf({
          [timelineDisplayStorageKeys.categoryRailCompact]: "true",
        }),
      ),
    ).toBe(true);
    expect(
      loadCategoryRailCompactPreference(
        storageOf({
          [timelineDisplayStorageKeys.categoryRailCompact]: "false",
        }),
      ),
    ).toBe(false);
    expect(
      isPlannerStorageKey(timelineDisplayStorageKeys.categoryRailCompact),
    ).toBe(true);
  });

  it("loads hidden resources, pull fragments, and classic stacking preferences", () => {
    expect(loadHiddenResourcesPreference(storageOf())).toEqual([
      "HOLY_GRAIL",
      "CRYSTALLIZED_LORE",
    ]);
    expect(
      loadHiddenResourcesPreference(
        storageOf({
          [timelineDisplayStorageKeys.resourceVisibility("SAINT_QUARTZ")]:
            "false",
          [timelineDisplayStorageKeys.resourceVisibility("HOLY_GRAIL")]: "true",
        }),
      ),
    ).toEqual(["SAINT_QUARTZ", "CRYSTALLIZED_LORE"]);

    expect(loadPullFragmentsPreference(storageOf())).toBe(true);
    expect(
      loadPullFragmentsPreference(
        storageOf({ [timelineDisplayStorageKeys.pullFragments]: "false" }),
      ),
    ).toBe(false);
    expect(
      loadPullFragmentsPreference(
        storageOf({ [timelineDisplayStorageKeys.pullFragments]: "true" }),
      ),
    ).toBe(true);

    expect(loadClassicStackingPreference(storageOf())).toBe(false);
    expect(
      loadClassicStackingPreference(
        storageOf({ [timelineDisplayStorageKeys.classicStacking]: "true" }),
      ),
    ).toBe(true);
    expect(
      loadClassicStackingPreference(
        storageOf({ [timelineDisplayStorageKeys.classicStacking]: "false" }),
      ),
    ).toBe(false);
  });
});
