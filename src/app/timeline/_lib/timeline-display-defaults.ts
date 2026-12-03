import {
  forecastResourceTypes,
  type ForecastResourceType,
} from "./player-forecast";

export const timelineDisplayStorageKeys = {
  resourceDetails: "fgo-chronicle:timeline-resources",
  resourceVisibility: (resource: ForecastResourceType) =>
    `fgo-chronicle:timeline-resources:${resource}`,
  pullFragments: "fgo-chronicle:forecast-pull-fragments",
} as const;

export const defaultVisibleResources = [
  "SAINT_QUARTZ",
  "SUMMON_TICKET",
  "SAINT_QUARTZ_FRAGMENT",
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
  visibleResources: defaultVisibleResources,
  hiddenResources: defaultHiddenResources,
  includeFragmentsInPulls: true,
} as const;

export function loadResourceDetailsPreference(storage: Storage): boolean {
  const stored = storage.getItem(timelineDisplayStorageKeys.resourceDetails);
  if (stored === null) {
    return defaultTimelineDisplaySettings.resourceDetailsExpanded;
  }
  return stored === "true";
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
