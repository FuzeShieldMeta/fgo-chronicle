import type { TimelineCategory } from "~/app/timeline/_lib/schedule-layout";
import {
  railArtworkLayout,
  timelineLayout,
} from "~/app/timeline/_lib/timeline-layout-config";

type RailArtworkCandidate = {
  category: TimelineCategory;
  family?: { artworkUrl: string | null } | null;
};

type RailArtworkSpace = {
  availableWidth: number;
  minimumWidth: number;
};

const atlasArtworkHost = "static.atlasacademy.io";
const atlasEventBannerPath = /^\/(?:JP|NA)\/Banner\//i;

function isSupportedAtlasArtwork(artworkUrl: string) {
  try {
    const url = new URL(artworkUrl);
    return (
      url.protocol === "https:" &&
      url.hostname.toLowerCase() === atlasArtworkHost &&
      url.port === "" &&
      url.search === "" &&
      url.hash === "" &&
      atlasEventBannerPath.test(decodeURIComponent(url.pathname))
    );
  } catch {
    return false;
  }
}

export function eventArtworkUrl(family?: { artworkUrl: string | null } | null) {
  const artworkUrl = family?.artworkUrl?.trim();

  if (!artworkUrl || !isSupportedAtlasArtwork(artworkUrl)) {
    return null;
  }

  return artworkUrl;
}

export function artworkUrlAfterFailure(
  artworkUrl: string | null,
  failedArtworkUrl: string | null,
) {
  return artworkUrl && artworkUrl !== failedArtworkUrl ? artworkUrl : null;
}

const EVENT_BANNER_ASPECT_RATIO =
  timelineLayout.eventBannerIntrinsicWidth /
  timelineLayout.eventBannerIntrinsicHeight;
const MIN_RAIL_ARTWORK_WIDTH = railArtworkLayout.minWidth;
const MIN_RAIL_ARTWORK_HEIGHT = railArtworkLayout.minHeight;
const MAX_RAIL_ARTWORK_WIDTH = railArtworkLayout.maxWidth;
const WIDE_RAIL_WIDTH_THRESHOLD = railArtworkLayout.wideRailWidthThreshold;
const WIDE_RAIL_TEXT_RESERVE = railArtworkLayout.wideRailTextReserve;
const COMPACT_RAIL_TEXT_RESERVE = railArtworkLayout.compactRailTextReserve;
const MAX_ARTWORK_WIDTH_RATIO = railArtworkLayout.maxWidthRatio;

export type RailArtworkDimensions = {
  width: number;
  height: number;
  scaled: boolean;
};

export function railArtworkDimensions(
  availableWidth: number,
  availableHeight = 38,
): RailArtworkDimensions | null {
  if (
    availableWidth < timelineLayout.minimumEventArtworkRailWidth ||
    availableHeight < MIN_RAIL_ARTWORK_HEIGHT
  ) {
    return null;
  }

  const minLabelTextReserve =
    availableWidth >= WIDE_RAIL_WIDTH_THRESHOLD
      ? WIDE_RAIL_TEXT_RESERVE
      : COMPACT_RAIL_TEXT_RESERVE;
  const maxWidthBudget = Math.min(
    MAX_RAIL_ARTWORK_WIDTH,
    availableWidth - minLabelTextReserve,
    Math.floor(availableWidth * MAX_ARTWORK_WIDTH_RATIO),
  );
  if (maxWidthBudget < MIN_RAIL_ARTWORK_WIDTH) {
    return null;
  }

  const naturalWidth = Math.round(availableHeight * EVENT_BANNER_ASPECT_RATIO);
  if (naturalWidth <= maxWidthBudget) {
    return {
      width: naturalWidth,
      height: Math.round(availableHeight),
      scaled: false,
    };
  }

  const scaledWidth = maxWidthBudget;
  const scaledHeight = Math.round(scaledWidth / EVENT_BANNER_ASPECT_RATIO);
  if (
    scaledWidth < MIN_RAIL_ARTWORK_WIDTH ||
    scaledHeight < MIN_RAIL_ARTWORK_HEIGHT
  ) {
    return null;
  }

  return {
    width: scaledWidth,
    height: scaledHeight,
    scaled: true,
  };
}

export function railArtworkUrl(
  entry: RailArtworkCandidate,
  space: RailArtworkSpace,
) {
  if (entry.category !== "EVENT" || space.availableWidth < space.minimumWidth) {
    return null;
  }

  return eventArtworkUrl(entry.family);
}
