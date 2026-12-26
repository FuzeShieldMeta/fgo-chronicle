import {
  forecastResourceTypes,
  type ForecastResourceType,
} from "./player-forecast";

export const timelineDisplayStorageKeys = {
  resourceDetails: "fgo-chronicle:timeline-resources",
  categoryRailCompact: "fgo-chronicle:timeline-rail-compact",
  resourceVisibility: (resource: ForecastResourceType) =>
    `fgo-chronicle:timeline-resources:${resource}`,
  pullFragments: "fgo-chronicle:forecast-pull-fragments",
  classicStacking: "fgo-chronicle:timeline-classic-stacking",
} as const;

export const defaultVisibleResources = [
  "SAINT_QUARTZ",
  "SAINT_QUARTZ_FRAGMENT",
  "SUMMON_TICKET",
] as const satisfies readonly ForecastResourceType[];

const defaultVisibleResourceSet = new Set<ForecastResourceType>(
  defaultVisibleResources,
);

export const defaultHiddenResources: readonly ForecastResourceType[] =
  forecastResourceTypes.filter(
    (resource) => !defaultVisibleResourceSet.has(resource),
  );

export const defaultTimelineDisplaySettings = {
  resourceDetailsExpanded: true,
  categoryRailCompact: false,
  visibleResources: defaultVisibleResources,
  hiddenResources: defaultHiddenResources,
  includeFragmentsInPulls: true,
  classicStacking: false,
} as const;

function loadBooleanPreference(
  storage: Storage,
  key: string,
  fallback: boolean,
): boolean {
  const stored = storage.getItem(key);
  if (stored === null) return fallback;
  return stored === "true";
}

export function loadResourceDetailsPreference(storage: Storage): boolean {
  return loadBooleanPreference(
    storage,
    timelineDisplayStorageKeys.resourceDetails,
    defaultTimelineDisplaySettings.resourceDetailsExpanded,
  );
}

export function loadCategoryRailCompactPreference(storage: Storage): boolean {
  return loadBooleanPreference(
    storage,
    timelineDisplayStorageKeys.categoryRailCompact,
    defaultTimelineDisplaySettings.categoryRailCompact,
  );
}

export function loadHiddenResourcesPreference(
  storage: Storage,
): ForecastResourceType[] {
  return forecastResourceTypes.filter((resource) => {
    const stored = storage.getItem(
      timelineDisplayStorageKeys.resourceVisibility(resource),
    );
    if (stored === "true") return false;
    if (stored === "false") return true;
    return !defaultVisibleResourceSet.has(resource);
  });
}

export function loadPullFragmentsPreference(storage: Storage): boolean {
  const stored = storage.getItem(timelineDisplayStorageKeys.pullFragments);
  if (stored === null) {
    return defaultTimelineDisplaySettings.includeFragmentsInPulls;
  }
  return stored !== "false";
}

export function loadClassicStackingPreference(storage: Storage): boolean {
  return loadBooleanPreference(
    storage,
    timelineDisplayStorageKeys.classicStacking,
    defaultTimelineDisplaySettings.classicStacking,
  );
}
