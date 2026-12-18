import type { TimelineCategory } from "./schedule-layout";
import { ribbonLayout } from "./timeline-layout-config";

export const RIBBON_LANE_GAP = ribbonLayout.laneGap;
export const RIBBON_COMPACT_LANE_GAP = ribbonLayout.compactLaneGap;
export const RIBBON_TRACK_PADDING = ribbonLayout.trackPadding;
export const RIBBON_NECK_WIDTH = ribbonLayout.neckWidth;
export const RIBBON_MIN_NECK_WIDTH = ribbonLayout.minNeckWidth;
export const RIBBON_MAX_NECK_WIDTH = ribbonLayout.maxNeckWidth;
export const RIBBON_MAX_NECK_SLOPE = ribbonLayout.maxNeckSlope;

export const RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT =
  ribbonLayout.absoluteMinSlotHeight;
export const MOBILE_FLAT_SLOT_HEIGHT = ribbonLayout.mobileFlatSlotHeight;
export const DEFAULT_TRACK_HEIGHT = ribbonLayout.defaultTrackHeight;

const COORD_EPSILON = 0.5;
const COLLISION_EDGE_EPSILON = 0.25;
const COLLISION_CLEARANCE_TOLERANCE = 0.75;
const COLLISION_SAMPLE_STEP_PX = 4;
const HANDOVER_SPLIT_HALF_PX = 3;
const COMPACT_GAP_LANE_THRESHOLD = 8;
const MIN_BOTTOM_CHAIN_LENGTH = 4;
const MIN_SHRINK_FLAT_HEIGHT = 20;
const GENEROUS_CORRIDOR_RATIO = 0.75;
const GENEROUS_CORRIDOR_CAP_HEIGHT = 40;
const PARTNER_ALIGN_MIN_HEIGHT = 24;
const PARTNER_ALIGN_MIN_RATIO = 0.4;
const MIN_REACHABLE_NECK_WIDTH = 8;
const MIN_CURVE_NECK_WIDTH = 6;
const EMERGENCY_FLAT_MIN_HEIGHT = 6;
const SMALL_COMPONENT_FALLBACK_LIMIT = 16;
const MIN_FLAT_PLATEAU_WIDTH = 2;
const MIN_RIBBON_WIDTH = 12;
const SLACK_CLOSE_MAX_RATIO = 0.5;
const SUBPATH_CURVE_STEPS = 4;
const MIN_INSET_CONTENT_HEIGHT = 14;

export interface RibbonBand {
  top: number;
  bot: number;
}

export interface RibbonBandSegment {
  kind: "flat" | "curve";
  x0: number;
  x1: number;
  xMid: number;
  top0: number;
  bot0: number;
  top1: number;
  bot1: number;
}

export interface RibbonNeck {
  x0: number;
  x1: number;
  xMid: number;
  h0: number;
  h1: number;
}

export interface RibbonGeometry {
  key: string;
  lane: number;
  startX: number;
  endX: number;
  width: number;
  /** Top of the SVG bounding box in track coordinates. */
  bboxTop: number;
  /** Total height of the SVG bounding box. */
  bboxHeight: number;
  /** SVG path for the closed ribbon silhouette (local to `(startX, bboxTop)`). */
  shapePath: string;
  /** SVG path for the stepped schedule confidence line along the ribbon midpoint. */
  centerlinePath: string;
  /** Midpoint Y at the left edge (local to `bboxTop`) for the start diamond marker. */
  startMidY: number;
  /** Midpoint Y at the right edge (local to `bboxTop`) for the end diamond marker. */
  endMidY: number;
  /** Piecewise flat & S-curve band segments (world X, world Y). */
  segments: RibbonBandSegment[];
  /** Primary plateau metrics. */
  headTop: number;
  headHeight: number;
  /** Minimum slot height anywhere along this ribbon (px). */
  minSlotHeight: number;
  /** True when the ribbon contains at least one S-curve vertical transition. */
  hasTransitions: boolean;
}

export interface TrackRibbonLayout {
  category: TimelineCategory;
  /** Inter-lane vertical gap used for this track (px). */
  gap: number;
  /** Top/bottom vertical padding used for this track (px). */
  padding: number;
  /** Transition necks across the track. */
  necks: RibbonNeck[];
  /** Total stacked content height required by the track (px). */
  contentHeight: number;
  /** Per-item ribbon geometry keyed by item `key`. */
  ribbonsByKey: Map<string, RibbonGeometry>;
}

/**
 * Computes the uncapped slot height that fits ALL `activeLanes` inside
 * `trackHeight`, treating 1-lane periods as 2-lane height to avoid the
 * 50% (1 -> 2) harmonic jump while letting 2+ lane periods fill 100%.
 */
export function regimeSlotHeight(
  _category: TimelineCategory,
  activeLanes: number,
  options?: {
    flatMode?: boolean;
    flatSlotHeight?: number;
    trackHeight?: number;
    gap?: number;
    padding?: number;
  },
): number {
  const flatMode = options?.flatMode ?? false;
  if (flatMode) {
    return options?.flatSlotHeight ?? MOBILE_FLAT_SLOT_HEIGHT;
  }
  const gap = options?.gap ?? RIBBON_LANE_GAP;
  const padding = options?.padding ?? RIBBON_TRACK_PADDING;
  const trackHeight = options?.trackHeight ?? DEFAULT_TRACK_HEIGHT;
  const usable = Math.max(0, trackHeight - padding * 2);
  const lanes = Math.max(2, activeLanes);
  const fitted = Math.floor((usable - (lanes - 1) * gap) / lanes);
  return Math.max(RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT, fitted);
}

/**
 * Computes the monotonic cubic Bézier easing scalar s(u) for a horizontal S-curve
 * with control points at `(0.5, 0)` and `(0.5, 1)` evaluated at normalised X `t ∈ [0, 1]`.
 */
export function evaluateSCurveScalar(normX: number): number {
  const x = Math.min(1, Math.max(0, normX));
  let u = x;
  for (let i = 0; i < 6; i += 1) {
    const f = 1.5 * u - 1.5 * u * u + u * u * u - x;
    const df = 1.5 - 3 * u + 3 * u * u;
    u = Math.min(1, Math.max(0, u - f / df));
  }
  return 3 * u * u - 2 * u * u * u;
}

/**
 * Evaluates a ribbon's exact `(top, bot, height, midY)` in world Y coordinates
 * at any world X coordinate `x`.
 */
export function evaluateRibbonBandAtX(
  ribbon: Pick<
    RibbonGeometry,
    "segments" | "bboxTop" | "headTop" | "headHeight"
  >,
  worldX: number,
): { top: number; bot: number; height: number; midY: number } {
  const segments = ribbon.segments;
  if (segments.length === 0) {
    const top = ribbon.bboxTop + ribbon.headTop;
    const bot = top + ribbon.headHeight;
    return {
      top,
      bot,
      height: ribbon.headHeight,
      midY: (top + bot) / 2,
    };
  }
  for (const seg of segments) {
    if (worldX >= seg.x0 && worldX <= seg.x1) {
      if (seg.kind === "flat" || seg.x1 <= seg.x0) {
        return {
          top: seg.top0,
          bot: seg.bot0,
          height: seg.bot0 - seg.top0,
          midY: (seg.top0 + seg.bot0) / 2,
        };
      }
      const s = evaluateSCurveScalar((worldX - seg.x0) / (seg.x1 - seg.x0));
      const top = seg.top0 + (seg.top1 - seg.top0) * s;
      const bot = seg.bot0 + (seg.bot1 - seg.bot0) * s;
      return {
        top,
        bot,
        height: bot - top,
        midY: (top + bot) / 2,
      };
    }
    if (worldX < seg.x0) {
      return {
        top: seg.top0,
        bot: seg.bot0,
        height: seg.bot0 - seg.top0,
        midY: (seg.top0 + seg.bot0) / 2,
      };
    }
  }
  const last = segments.at(-1)!;
  return {
    top: last.top1,
    bot: last.bot1,
    height: last.bot1 - last.top1,
    midY: (last.top1 + last.bot1) / 2,
  };
}

export function laneTopAtHeight(
  lane: number,
  slotHeight: number,
  gap: number = RIBBON_LANE_GAP,
  padding: number = RIBBON_TRACK_PADDING,
): number {
  return padding + lane * (slotHeight + gap);
}

function roundCoord(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function bandsEqual(a: RibbonBand, b: RibbonBand): boolean {
  return (
    Math.abs(a.top - b.top) < COORD_EPSILON &&
    Math.abs(a.bot - b.bot) < COORD_EPSILON
  );
}

/**
 * Computes the free vertical intervals inside `[minY, maxY]` after subtracting
 * all `blocked` intervals (each padded by `gap` on top and bottom).
 */
function findFreeVerticalIntervals(
  blocked: readonly RibbonBand[],
  minY: number,
  maxY: number,
  gap: number,
): RibbonBand[] {
  if (blocked.length === 0) {
    return maxY > minY ? [{ top: minY, bot: maxY }] : [];
  }
  const expanded = blocked
    .map((band) => ({
      top: Math.max(minY, band.top - gap),
      bot: Math.min(maxY, band.bot + gap),
    }))
    .filter((band) => band.bot > band.top)
    .sort((a, b) => a.top - b.top || a.bot - b.bot);

  const merged: RibbonBand[] = [];
  for (const interval of expanded) {
    const prev = merged.at(-1);
    if (prev && interval.top <= prev.bot) {
      prev.bot = Math.max(prev.bot, interval.bot);
    } else {
      merged.push({ ...interval });
    }
  }

  const free: RibbonBand[] = [];
  let cursor = minY;
  for (const block of merged) {
    if (block.top > cursor + 0.5) {
      free.push({ top: cursor, bot: block.top });
    }
    cursor = Math.max(cursor, block.bot);
  }
  if (maxY > cursor + 0.5) {
    free.push({ top: cursor, bot: maxY });
  }
  return free;
}

/**
 * Snaps a candidate `[top, top + height]` to the top or bottom edge of
 * `interval` whenever leaving a sliver smaller than `minUsableGap` would waste
 * vertical space and fragment later bars.
 */
function snapInsideInterval(
  interval: RibbonBand,
  height: number,
  preferredTop: number,
  minUsableGap: number,
): number {
  let top = Math.min(
    interval.bot - height,
    Math.max(interval.top, preferredTop),
  );
  const topSliver = top - interval.top;
  const botSliver = interval.bot - (top + height);
  if (topSliver > 0 && topSliver < minUsableGap) {
    top = interval.top;
  } else if (botSliver > 0 && botSliver < minUsableGap) {
    top = interval.bot - height;
  }
  return top;
}

function pickBestFlatSlot(
  freeIntervals: readonly RibbonBand[],
  desiredHeight: number,
  preferredTop: number,
  minUsableGap: number = RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT + RIBBON_LANE_GAP,
): RibbonBand | null {
  const candidates = freeIntervals.filter(
    (interval) => interval.bot - interval.top >= desiredHeight - 0.5,
  );
  if (candidates.length === 0) return null;

  let best: RibbonBand | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const interval of candidates) {
    const clampedTop = snapInsideInterval(
      interval,
      desiredHeight,
      preferredTop,
      minUsableGap,
    );
    const dist = Math.abs(clampedTop - preferredTop);
    if (dist < bestDist) {
      bestDist = dist;
      best = { top: clampedTop, bot: clampedTop + desiredHeight };
    }
  }
  return best;
}

/**
 * Finds the best full-length flat corridor when no free interval fits the full
 * `desiredHeight`, shrinking the bar cleanly to fit inside an available flat
 * corridor rather than bending unnecessarily.
 */
function pickShrinkToFitFlatSlot(
  freeIntervals: readonly RibbonBand[],
  desiredHeight: number,
  minHeight: number,
  preferredTop: number,
  preferredBand?: RibbonBand | null,
  minUsableGap: number = RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT + RIBBON_LANE_GAP,
): RibbonBand | null {
  const viable = freeIntervals.filter(
    (interval) => interval.bot - interval.top >= minHeight - 0.5,
  );
  if (viable.length === 0) return null;

  // If a handover partner's band fits inside a viable full-length corridor,
  // align directly to that partner so consecutive campaigns form one flat line.
  if (preferredBand) {
    const partnerH = preferredBand.bot - preferredBand.top;
    if (partnerH >= minHeight - 0.5) {
      const matching = viable.find(
        (interval) =>
          interval.top <= preferredBand.top + 0.5 &&
          interval.bot >= preferredBand.bot - 0.5,
      );
      if (matching) {
        const h = Math.min(desiredHeight, Math.max(partnerH, minHeight));
        const clampedH = Math.min(h, matching.bot - matching.top);
        const top = snapInsideInterval(
          matching,
          clampedH,
          preferredBand.top,
          minUsableGap,
        );
        return { top, bot: top + clampedH };
      }
    }
  }

  const generousThreshold = Math.min(
    desiredHeight * GENEROUS_CORRIDOR_RATIO,
    GENEROUS_CORRIDOR_CAP_HEIGHT,
  );
  const generous = viable.filter(
    (interval) =>
      interval.bot - interval.top >= generousThreshold - COORD_EPSILON,
  );
  const pool = generous.length > 0 ? generous : viable;

  let best: RibbonBand | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const interval of pool) {
    const h = Math.min(desiredHeight, interval.bot - interval.top);
    const top = snapInsideInterval(interval, h, preferredTop, minUsableGap);
    const dist = Math.abs(top - preferredTop);
    // When choosing from generous corridors, prioritise proximity to preferredTop;
    // when choosing from tighter corridors, prioritise taller height first.
    const score = generous.length > 0 ? -dist + h * 0.05 : h * 10 - dist;
    if (score > bestScore) {
      bestScore = score;
      best = { top, bot: top + h };
    }
  }
  return best;
}

function computeFreeNeckWindow(
  boundaryX: number,
  minX: number,
  maxX: number,
  bandA: RibbonBand,
  bandB: RibbonBand,
  placedBars: ReadonlyArray<{
    item: { startX: number; endX: number };
    segments: RibbonBandSegment[];
  }>,
  gap: number,
): { maxFreeLeft: number; maxFreeRight: number } {
  const envTop = Math.min(bandA.top, bandB.top) - gap;
  const envBot = Math.max(bandA.bot, bandB.bot) + gap;
  let maxFreeLeft = Math.max(0, boundaryX - minX);
  let maxFreeRight = Math.max(0, maxX - boundaryX);

  for (const placed of placedBars) {
    if (placed.item.endX <= minX || placed.item.startX >= maxX) continue;
    for (const seg of placed.segments) {
      const segTop = Math.min(seg.top0, seg.top1);
      const segBot = Math.max(seg.bot0, seg.bot1);
      if (
        segBot <= envTop + COLLISION_EDGE_EPSILON ||
        segTop >= envBot - COLLISION_EDGE_EPSILON
      ) {
        continue;
      }
      if (seg.x1 <= boundaryX) {
        maxFreeLeft = Math.min(maxFreeLeft, boundaryX - seg.x1);
      } else if (seg.x0 >= boundaryX) {
        maxFreeRight = Math.min(maxFreeRight, seg.x0 - boundaryX);
      } else {
        return { maxFreeLeft: 0, maxFreeRight: 0 };
      }
    }
  }

  return {
    maxFreeLeft: Math.max(0, maxFreeLeft),
    maxFreeRight: Math.max(0, maxFreeRight),
  };
}

function verifySegmentsCollisionFree(
  item: { startX: number; endX: number },
  segments: readonly RibbonBandSegment[],
  placedBars: ReadonlyArray<{
    item: { startX: number; endX: number };
    segments: RibbonBandSegment[];
  }>,
  gap: number,
): boolean {
  if (segments.length === 0) return false;
  // Verify strict segment continuity (no discontinuous jumps or gaps).
  for (let i = 1; i < segments.length; i += 1) {
    const prev = segments[i - 1]!;
    const cur = segments[i]!;
    if (
      Math.abs(cur.x0 - prev.x1) > 0.5 ||
      Math.abs(cur.top0 - prev.top1) > 0.5 ||
      Math.abs(cur.bot0 - prev.bot1) > 0.5
    ) {
      return false;
    }
  }

  const overlapping = placedBars.filter(
    (placed) =>
      placed.item.endX > item.startX && placed.item.startX < item.endX,
  );
  if (overlapping.length === 0) return true;

  const probeRibbon = {
    segments: segments as RibbonBandSegment[],
    bboxTop: 0,
    headTop: 0,
    headHeight: 1,
  };

  for (let x = item.startX; x <= item.endX; x += COLLISION_SAMPLE_STEP_PX) {
    const band = evaluateRibbonBandAtX(probeRibbon, x);
    for (const placed of overlapping) {
      if (x < placed.item.startX || x > placed.item.endX) continue;
      const other = evaluateRibbonBandAtX(
        {
          segments: placed.segments,
          bboxTop: 0,
          headTop: 0,
          headHeight: 1,
        },
        x,
      );
      if (
        band.top < other.bot + gap - COLLISION_CLEARANCE_TOLERANCE &&
        other.top < band.bot + gap - COLLISION_CLEARANCE_TOLERANCE
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Carves a collision-free flat corridor for `item` by trimming overlapping flat
 * bars strictly within their own existing vertical bounds (monotonic shrink).
 */
function tryCarveFlatCorridor({
  item,
  placedBars,
  placedByDay,
  placedSegmentsByKey,
  componentResults,
  gap,
  padding,
  maxY,
}: {
  item: {
    key: string;
    startRow: number;
    endRow: number;
    startX: number;
    endX: number;
    desiredHeight: number;
  };
  placedBars: Array<{
    item: {
      key: string;
      startRow: number;
      endRow: number;
      startX: number;
      endX: number;
    };
    segments: RibbonBandSegment[];
  }>;
  placedByDay: Map<
    number,
    Array<{ key: string; startX: number; endX: number; band: RibbonBand }>
  >;
  placedSegmentsByKey: Map<string, RibbonBandSegment[]>;
  componentResults: Map<
    string,
    { segments: RibbonBandSegment[]; hasTransitions: boolean }
  >;
  gap: number;
  padding: number;
  maxY: number;
}): RibbonBand | null {
  const overlapping = placedBars.filter(
    (placed) =>
      placed.item.endX > item.startX && placed.item.startX < item.endX,
  );
  if (overlapping.length === 0) return null;

  const candidateCorridors: RibbonBand[] = [];
  const flatBlockers = overlapping
    .filter(
      (placed) =>
        placed.segments.length === 1 && placed.segments[0]!.kind === "flat",
    )
    .sort((a, b) => {
      const hA = a.segments[0]!.bot0 - a.segments[0]!.top0;
      const hB = b.segments[0]!.bot0 - b.segments[0]!.top0;
      return hB - hA;
    });

  for (const blocker of flatBlockers) {
    const seg = blocker.segments[0]!;
    const halfH = Math.floor((seg.bot0 - seg.top0 - gap) / 2);
    if (halfH < RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT) continue;
    const carveH = Math.min(item.desiredHeight, halfH);
    candidateCorridors.push(
      { top: seg.bot0 - carveH, bot: seg.bot0 },
      { top: seg.top0, bot: seg.top0 + carveH },
    );
  }

  const minCarveH = Math.min(
    item.desiredHeight,
    RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT,
  );
  candidateCorridors.push(
    { top: maxY - minCarveH, bot: maxY },
    { top: padding, bot: padding + minCarveH },
  );

  for (const corridor of candidateCorridors) {
    if (
      corridor.top < padding - COORD_EPSILON ||
      corridor.bot > maxY + COORD_EPSILON
    ) {
      continue;
    }
    const envTop = corridor.top - gap;
    const envBot = corridor.bot + gap;

    const plannedTrims: Array<{
      placed: (typeof placedBars)[number];
      newBand: RibbonBand;
    }> = [];
    let feasible = true;

    for (const placed of overlapping) {
      let segTop = Number.POSITIVE_INFINITY;
      let segBot = Number.NEGATIVE_INFINITY;
      for (const s of placed.segments) {
        segTop = Math.min(segTop, s.top0, s.top1);
        segBot = Math.max(segBot, s.bot0, s.bot1);
      }
      if (
        segBot <= envTop + COLLISION_EDGE_EPSILON ||
        segTop >= envBot - COLLISION_EDGE_EPSILON
      ) {
        continue;
      }
      if (placed.segments.length !== 1 || placed.segments[0]!.kind !== "flat") {
        feasible = false;
        break;
      }
      const seg = placed.segments[0]!;
      const keepAbove = envTop - seg.top0;
      const keepBelow = seg.bot0 - envBot;
      if (
        keepAbove >= RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT &&
        keepAbove >= keepBelow
      ) {
        plannedTrims.push({ placed, newBand: { top: seg.top0, bot: envTop } });
      } else if (keepBelow >= RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT) {
        plannedTrims.push({ placed, newBand: { top: envBot, bot: seg.bot0 } });
      } else {
        feasible = false;
        break;
      }
    }

    if (!feasible) continue;

    for (const { placed, newBand } of plannedTrims) {
      const trimmedSeg: RibbonBandSegment = {
        ...placed.segments[0]!,
        top0: newBand.top,
        bot0: newBand.bot,
        top1: newBand.top,
        bot1: newBand.bot,
      };
      placed.segments = [trimmedSeg];
      placedSegmentsByKey.set(placed.item.key, placed.segments);
      if (componentResults.has(placed.item.key)) {
        componentResults.set(placed.item.key, {
          segments: placed.segments,
          hasTransitions: false,
        });
      }
      for (
        let day = placed.item.startRow;
        day <= placed.item.endRow;
        day += 1
      ) {
        const entries = placedByDay.get(day);
        if (!entries) continue;
        for (const entry of entries) {
          if (entry.key === placed.item.key) {
            entry.band = newBand;
          }
        }
      }
    }

    return corridor;
  }

  return null;
}

/**
 * Builds a strictly lane-ordered, 100% flat, non-crossing fallback layout for a
 * small connected overlap component when greedy 2D corridor packing hits an
 * impassable checkerboard. Because every bar keeps its conflict-free `lane` at
 * a uniform height fitting `maxLane + 1` lanes inside `trackHeight`, crossings,
 * overlaps, steep curves, and track overflow are all mathematically impossible.
 */
function buildNonCrossingFlatComponent({
  category,
  componentItems,
  gap,
  padding,
  trackHeight,
  flatMode,
}: {
  category: TimelineCategory;
  componentItems: ReadonlyArray<{
    key: string;
    lane: number;
    startX: number;
    endX: number;
  }>;
  gap: number;
  padding: number;
  trackHeight: number;
  flatMode: boolean;
}): Map<string, { segments: RibbonBandSegment[]; hasTransitions: boolean }> {
  let maxLane = 0;
  for (const item of componentItems) {
    if (item.lane > maxLane) maxLane = item.lane;
  }

  const slotHeight = regimeSlotHeight(category, maxLane + 1, {
    flatMode,
    trackHeight,
    gap,
    padding,
  });

  const segmentsByKey = new Map<
    string,
    { segments: RibbonBandSegment[]; hasTransitions: boolean }
  >();

  for (const item of componentItems) {
    const top = laneTopAtHeight(item.lane, slotHeight, gap, padding);
    const bot = top + slotHeight;
    segmentsByKey.set(item.key, {
      segments: [
        {
          kind: "flat",
          x0: item.startX,
          x1: item.endX,
          xMid: (item.startX + item.endX) / 2,
          top0: top,
          bot0: bot,
          top1: top,
          bot1: bot,
        },
      ],
      hasTransitions: false,
    });
  }

  return segmentsByKey;
}

export function computeTrackRibbons({
  category,
  items,
  dayCount,
  dayWidth,
  horizontalInset = 3,
  gap: requestedGap,
  padding = RIBBON_TRACK_PADDING,
  neckWidth = RIBBON_NECK_WIDTH,
  trackHeight: requestedTrackHeight,
  flatMode = false,
  flatSlotHeight,
}: {
  category: TimelineCategory;
  items: ReadonlyArray<{
    key: string;
    startRow: number;
    endRow: number;
    startDayFraction?: number;
    endDayFraction?: number;
    lane: number;
  }>;
  dayCount: number;
  dayWidth: number;
  horizontalInset?: number;
  gap?: number;
  padding?: number;
  neckWidth?: number;
  trackHeight?: number;
  flatMode?: boolean;
  flatSlotHeight?: number;
}): TrackRibbonLayout {
  const trackHeight = requestedTrackHeight ?? DEFAULT_TRACK_HEIGHT;
  const maxY = trackHeight - padding;

  // Detect exact-timestamp same-day handovers (two items sharing a lane where
  // prev.endRow === next.startRow) for a clean 6px horizontal split and
  // horizontal alignment between consecutive campaigns.
  const handoverLeftKeys = new Set<string>();
  const handoverRightKeys = new Set<string>();
  const handoverPartners = new Map<string, string[]>();
  const addHandoverPartner = (a: string, b: string) => {
    const listA = handoverPartners.get(a) ?? [];
    listA.push(b);
    handoverPartners.set(a, listA);
  };
  const itemsByLane = new Map<
    number,
    Array<{ key: string; startRow: number; endRow: number; lane: number }>
  >();
  for (const item of items) {
    const list = itemsByLane.get(item.lane) ?? [];
    list.push(item);
    itemsByLane.set(item.lane, list);
  }
  const bottomChainKeys = new Set<string>();
  for (const [lane, laneItems] of itemsByLane.entries()) {
    laneItems.sort((a, b) => a.startRow - b.startRow || a.endRow - b.endRow);
    let runStart = 0;
    for (let i = 1; i <= laneItems.length; i += 1) {
      const prev = laneItems[i - 1]!;
      const next = laneItems[i];
      const sameDayHandover = next?.startRow === prev.endRow;
      const adjacentDayHandover = next?.startRow === prev.endRow + 1;
      if (sameDayHandover) {
        handoverRightKeys.add(prev.key);
        handoverLeftKeys.add(next.key);
        addHandoverPartner(prev.key, next.key);
        addHandoverPartner(next.key, prev.key);
      } else if (adjacentDayHandover) {
        addHandoverPartner(prev.key, next.key);
        addHandoverPartner(next.key, prev.key);
      }
      if (!sameDayHandover && !adjacentDayHandover) {
        const eligibleForBottom = category === "SUMMONING_CAMPAIGN" || lane > 0;
        if (eligibleForBottom && i - runStart >= MIN_BOTTOM_CHAIN_LENGTH) {
          for (let k = runStart; k < i; k += 1) {
            bottomChainKeys.add(laneItems[k]!.key);
          }
        }
        runStart = i;
      }
    }
  }

  // Compute exact horizontal pixel spans for every item.
  type PositionedItem = {
    key: string;
    startRow: number;
    endRow: number;
    lane: number;
    startX: number;
    endX: number;
    peakConcurrent: number;
    desiredHeight: number;
  };

  const rawSpans = items
    .filter((item) => item.endRow >= 0 && item.startRow < dayCount)
    .map((item) => {
      const start = Math.max(0, item.startRow);
      const end = Math.min(dayCount - 1, item.endRow);
      let startX =
        item.startDayFraction !== undefined
          ? Math.round((item.startRow + item.startDayFraction) * dayWidth) +
            horizontalInset
          : handoverLeftKeys.has(item.key)
            ? item.startRow * dayWidth +
              Math.floor(dayWidth / 2) +
              HANDOVER_SPLIT_HALF_PX
            : item.startRow * dayWidth + horizontalInset;
      let endX =
        item.endDayFraction !== undefined
          ? Math.round((item.endRow + item.endDayFraction) * dayWidth) -
            horizontalInset
          : handoverRightKeys.has(item.key)
            ? item.endRow * dayWidth +
              Math.floor(dayWidth / 2) -
              HANDOVER_SPLIT_HALF_PX
            : (item.endRow + 1) * dayWidth - horizontalInset;
      if (endX - startX < MIN_RIBBON_WIDTH) {
        const dayRightLimit = (item.endRow + 1) * dayWidth - horizontalInset;
        endX = Math.min(dayRightLimit, startX + MIN_RIBBON_WIDTH);
        startX = Math.max(
          item.startRow * dayWidth + horizontalInset,
          endX - MIN_RIBBON_WIDTH,
        );
      }
      return { item, start, end, startX, endX };
    });

  const sweepEvents: Array<{ x: number; delta: number }> = [];
  for (const span of rawSpans) {
    sweepEvents.push({ x: span.startX, delta: 1 });
    sweepEvents.push({ x: span.endX, delta: -1 });
  }
  sweepEvents.sort((a, b) => a.x - b.x || a.delta - b.delta);

  const sweepPoints: Array<{ x: number; active: number }> = [];
  let runningActive = 0;
  let maxConcurrent = 0;
  for (let i = 0; i < sweepEvents.length;) {
    const x = sweepEvents[i]!.x;
    while (i < sweepEvents.length && sweepEvents[i]!.x === x) {
      runningActive += sweepEvents[i]!.delta;
      i += 1;
    }
    if (runningActive > maxConcurrent) maxConcurrent = runningActive;
    sweepPoints.push({ x, active: runningActive });
  }

  const gap =
    requestedGap ??
    (maxConcurrent >= COMPACT_GAP_LANE_THRESHOLD
      ? RIBBON_COMPACT_LANE_GAP
      : RIBBON_LANE_GAP);

  const positioned: PositionedItem[] = rawSpans.map(
    ({ item, start, end, startX, endX }) => {
      let peak = 1;
      for (const pt of sweepPoints) {
        if (pt.x >= endX) break;
        if (pt.x >= startX && pt.active > peak) {
          peak = pt.active;
        }
      }
      const desiredHeight = regimeSlotHeight(category, peak, {
        flatMode,
        flatSlotHeight,
        trackHeight,
        gap,
        padding,
      });
      return {
        key: item.key,
        startRow: start,
        endRow: end,
        lane: item.lane,
        startX,
        endX,
        peakConcurrent: peak,
        desiredHeight,
      };
    },
  );

  const necks: RibbonNeck[] = [];
  const ribbonsByKey = new Map<string, RibbonGeometry>();

  if (flatMode) {
    const FLAT_COMPACT_THRESHOLD_HEIGHT = 18;
    const FLAT_COMPACT_SPACING = 2;
    const FLAT_MIN_SLOT_HEIGHT = 12;
    const maxLane = positioned.reduce(
      (highest, item) => Math.max(highest, item.lane),
      0,
    );
    const laneCount = Math.max(1, maxLane + 1);
    const preferredHeight = flatSlotHeight ?? MOBILE_FLAT_SLOT_HEIGHT;
    const compactThreshold = laneCount * FLAT_COMPACT_THRESHOLD_HEIGHT;
    const effectiveGap =
      trackHeight > 0 &&
      laneCount > 1 &&
      trackHeight - padding * 2 - gap * (laneCount - 1) < compactThreshold
        ? Math.min(gap, FLAT_COMPACT_SPACING)
        : gap;
    const effectivePadding =
      trackHeight > 0 && trackHeight < padding * 2 + compactThreshold
        ? Math.min(padding, FLAT_COMPACT_SPACING)
        : padding;
    const availableForLanes = Math.max(
      0,
      trackHeight - effectivePadding * 2 - effectiveGap * (laneCount - 1),
    );
    const h =
      trackHeight > 0
        ? Math.max(
            FLAT_MIN_SLOT_HEIGHT,
            Math.min(
              preferredHeight,
              Math.floor(availableForLanes / laneCount),
            ),
          )
        : preferredHeight;
    for (const item of positioned) {
      const top = laneTopAtHeight(item.lane, h, effectiveGap, effectivePadding);
      const seg: RibbonBandSegment = {
        kind: "flat",
        x0: item.startX,
        x1: item.endX,
        xMid: (item.startX + item.endX) / 2,
        top0: top,
        bot0: top + h,
        top1: top,
        bot1: top + h,
      };
      ribbonsByKey.set(item.key, buildRibbonFromSegments(item, [seg], false));
    }
  } else {
    // Partition items into connected horizontal overlap components so any rare
    // fallback only affects its own local cluster and never smears across the
    // timeline.
    const sortedByStart = [...positioned].sort(
      (a, b) => a.startX - b.startX || a.endX - b.endX,
    );
    const components: PositionedItem[][] = [];
    for (const item of sortedByStart) {
      const current = components.at(-1);
      if (!current) {
        components.push([item]);
        continue;
      }
      let compMaxEndX = Number.NEGATIVE_INFINITY;
      for (const existing of current) {
        if (existing.endX > compMaxEndX) compMaxEndX = existing.endX;
      }
      if (item.startX < compMaxEndX) {
        current.push(item);
      } else {
        components.push([item]);
      }
    }

    // Also keep a global map of placed bands so handover partners across
    // adjacent components can still align horizontally!
    const placedSegmentsByKey = new Map<string, RibbonBandSegment[]>();

    for (const component of components) {
      // Flat-First 2D Vertical Corridor Packing within this component:
      // Place long bottom-anchored relay chains first (chronologically) so they
      // claim a clean unbroken bottom edge without standalone bars stealing it;
      // then sort remaining bars by highest peakConcurrent, longest duration,
      // and lane index ascending.
      const packingOrder = [...component].sort((a, b) => {
        const aBottom = bottomChainKeys.has(a.key);
        const bBottom = bottomChainKeys.has(b.key);
        if (aBottom !== bBottom) return aBottom ? -1 : 1;
        if (aBottom && bBottom) {
          return a.startRow - b.startRow || a.lane - b.lane;
        }
        if (b.peakConcurrent !== a.peakConcurrent) {
          return b.peakConcurrent - a.peakConcurrent;
        }
        const durA = a.endRow - a.startRow;
        const durB = b.endRow - b.startRow;
        if (durB !== durA) return durB - durA;
        if (a.lane !== b.lane) return a.lane - b.lane;
        return a.startRow - b.startRow || a.key.localeCompare(b.key);
      });

      type PlacedBar = {
        item: PositionedItem;
        segments: RibbonBandSegment[];
      };
      const placedBars: PlacedBar[] = [];
      const placedByDay = new Map<
        number,
        Array<{ key: string; startX: number; endX: number; band: RibbonBand }>
      >();
      const componentNecks: RibbonNeck[] = [];
      const componentResults = new Map<
        string,
        { segments: RibbonBandSegment[]; hasTransitions: boolean }
      >();
      let componentFailed = false;

      for (const item of packingOrder) {
        // Collect all already-placed vertical bands in this component that
        // horizontally overlap [startX, endX].
        const overlappingBands: RibbonBand[] = [];
        for (const placed of placedBars) {
          if (
            placed.item.endX <= item.startX ||
            placed.item.startX >= item.endX
          ) {
            continue;
          }
          for (const seg of placed.segments) {
            if (seg.x1 <= item.startX || seg.x0 >= item.endX) continue;
            overlappingBands.push({
              top: Math.min(seg.top0, seg.top1),
              bot: Math.max(seg.bot0, seg.bot1),
            });
          }
        }

        // Check if a handover partner is already placed so we can align cleanly
        // behind/ahead of it (e.g. Preparation Aid Campaign -> Main Event).
        let partnerBand: RibbonBand | null = null;
        const partners = handoverPartners.get(item.key);
        if (partners) {
          for (const partnerKey of partners) {
            const partnerSegs = placedSegmentsByKey.get(partnerKey);
            if (!partnerSegs || partnerSegs.length === 0) continue;
            const edgeSeg =
              partnerSegs[0]!.x0 >= item.endX
                ? partnerSegs[0]!
                : partnerSegs.at(-1)!;
            partnerBand = {
              top: edgeSeg.top0,
              bot: edgeSeg.bot0,
            };
            break;
          }
        }

        const isBottomChain = bottomChainKeys.has(item.key);
        const defaultPreferredTop = isBottomChain
          ? Math.max(padding, maxY - item.desiredHeight)
          : Math.min(
              Math.max(padding, maxY - item.desiredHeight),
              laneTopAtHeight(item.lane, item.desiredHeight, gap, padding),
            );
        const preferredTop = isBottomChain
          ? defaultPreferredTop
          : partnerBand
            ? Math.min(
                Math.max(padding, maxY - item.desiredHeight),
                Math.max(padding, partnerBand.top),
              )
            : defaultPreferredTop;

        const freeAcrossWholeBar = findFreeVerticalIntervals(
          overlappingBands,
          padding,
          maxY,
          gap,
        );

        // Tier 1: Full-height flat corridor.
        const minUsableGap = RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT + gap;
        let flatSlot = pickBestFlatSlot(
          freeAcrossWholeBar,
          item.desiredHeight,
          preferredTop,
          minUsableGap,
        );

        if (partnerBand && !isBottomChain) {
          const partnerH = partnerBand.bot - partnerBand.top;
          const partnerFits = freeAcrossWholeBar.some(
            (interval) =>
              interval.top <= partnerBand.top + COORD_EPSILON &&
              interval.bot >= partnerBand.bot - COORD_EPSILON,
          );
          if (
            partnerFits &&
            (!flatSlot || Math.abs(flatSlot.top - partnerBand.top) > 1) &&
            partnerH >=
              Math.max(
                PARTNER_ALIGN_MIN_HEIGHT,
                Math.floor(item.desiredHeight * PARTNER_ALIGN_MIN_RATIO),
              )
          ) {
            flatSlot = { top: partnerBand.top, bot: partnerBand.bot };
          }
        }

        if (!flatSlot) {
          const minShrinkFlat = Math.min(
            item.desiredHeight,
            MIN_SHRINK_FLAT_HEIGHT,
          );
          flatSlot = pickShrinkToFitFlatSlot(
            freeAcrossWholeBar,
            item.desiredHeight,
            minShrinkFlat,
            preferredTop,
            partnerBand,
            minUsableGap,
          );
        }

        let segments: RibbonBandSegment[] | null = null;
        let hasTransitions = false;
        const localNecks: RibbonNeck[] = [];

        if (flatSlot) {
          segments = [
            {
              kind: "flat",
              x0: item.startX,
              x1: item.endX,
              xMid: (item.startX + item.endX) / 2,
              top0: flatSlot.top,
              bot0: flatSlot.bot,
              top1: flatSlot.top,
              bot1: flatSlot.bot,
            },
          ];
          for (let day = item.startRow; day <= item.endRow; day += 1) {
            const list = placedByDay.get(day) ?? [];
            list.push({
              key: item.key,
              startX: item.startX,
              endX: item.endX,
              band: flatSlot,
            });
            placedByDay.set(day, list);
          }
        } else {
          // Tier 3: Reachability-aware, strictly non-crossing S-curve routing.
          const dayBands: RibbonBand[] = [];
          let prevBand: RibbonBand | null = null;
          let routingBlocked = false;

          for (let day = item.startRow; day <= item.endRow; day += 1) {
            const dayStartX = Math.max(item.startX, day * dayWidth);
            const dayEndX = Math.min(item.endX, (day + 1) * dayWidth);
            const dayEntries = placedByDay.get(day) ?? [];
            const dayBlocked = dayEntries
              .filter(
                (entry) => entry.endX > dayStartX && entry.startX < dayEndX,
              )
              .map((entry) => entry.band);
            const freeToday = findFreeVerticalIntervals(
              dayBlocked,
              padding,
              maxY,
              gap,
            );

            let chosen: RibbonBand | null = null;
            // 1. Stay completely flat at prevBand if still free today.
            if (prevBand) {
              const anchor: RibbonBand = prevBand;
              const prevStillFits = freeToday.some(
                (interval) =>
                  interval.top <= anchor.top + 0.5 &&
                  interval.bot >= anchor.bot - 0.5,
              );
              if (prevStillFits) {
                chosen = { top: anchor.top, bot: anchor.bot };
              }
            }

            // 2. Prefer staying in the SAME vertical channel (shrinking/growing
            //    in place without crossing any bar) before moving elsewhere.
            if (!chosen && prevBand) {
              const anchor: RibbonBand = prevBand;
              const sameChannel = freeToday.filter((interval) => {
                const overlap =
                  Math.min(interval.bot, anchor.bot) -
                  Math.max(interval.top, anchor.top);
                return (
                  overlap >= RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT - 0.5 &&
                  interval.bot - interval.top >=
                    RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT - 0.5
                );
              });
              if (sameChannel.length > 0) {
                const best = sameChannel.reduce((a, b) =>
                  b.bot - b.top > a.bot - a.top ? b : a,
                );
                const h = Math.min(item.desiredHeight, best.bot - best.top);
                const top = Math.min(
                  best.bot - h,
                  Math.max(best.top, anchor.top),
                );
                chosen = { top, bot: top + h };
              }
            }

            // 3. Otherwise, only consider free intervals reachable from prevBand
            //    via a verified collision-free neck window around boundaryX.
            if (!chosen) {
              const boundaryX = day * dayWidth;
              const viableToday = freeToday.filter(
                (interval) =>
                  interval.bot - interval.top >=
                  RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT - 0.5,
              );
              const anchorBand: RibbonBand | null = prevBand;
              const reachable: RibbonBand[] = anchorBand
                ? viableToday.filter((interval) => {
                    const h = Math.min(
                      item.desiredHeight,
                      interval.bot - interval.top,
                    );
                    const top = Math.min(
                      interval.bot - h,
                      Math.max(interval.top, anchorBand.top),
                    );
                    const cand: RibbonBand = { top, bot: top + h };
                    const win = computeFreeNeckWindow(
                      boundaryX,
                      item.startX,
                      item.endX,
                      anchorBand,
                      cand,
                      placedBars,
                      gap,
                    );
                    return (
                      win.maxFreeLeft + win.maxFreeRight >=
                      MIN_REACHABLE_NECK_WIDTH
                    );
                  })
                : viableToday;

              chosen =
                pickBestFlatSlot(
                  reachable,
                  item.desiredHeight,
                  prevBand ? prevBand.top : preferredTop,
                ) ??
                pickShrinkToFitFlatSlot(
                  reachable,
                  item.desiredHeight,
                  RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT,
                  prevBand ? prevBand.top : preferredTop,
                );
            }

            if (!chosen) {
              routingBlocked = true;
              break;
            }

            dayBands.push(chosen);
            prevBand = chosen;
          }

          if (!routingBlocked && dayBands.length > 0) {
            const candidateSegs: RibbonBandSegment[] = [];
            let cursorX = item.startX;
            let currentBand = dayBands[0]!;

            for (let idx = 1; idx < dayBands.length; idx += 1) {
              const nextBand = dayBands[idx]!;
              if (bandsEqual(currentBand, nextBand)) continue;

              const day = item.startRow + idx;
              const boundaryX = day * dayWidth;
              const deltaY = Math.max(
                Math.abs(nextBand.top - currentBand.top),
                Math.abs(nextBand.bot - currentBand.bot),
              );
              const desiredW = Math.min(
                RIBBON_MAX_NECK_WIDTH,
                Math.max(
                  RIBBON_MIN_NECK_WIDTH,
                  neckWidth,
                  Math.ceil(deltaY / RIBBON_MAX_NECK_SLOPE),
                ),
              );

              const { maxFreeLeft, maxFreeRight } = computeFreeNeckWindow(
                boundaryX,
                cursorX,
                item.endX,
                currentBand,
                nextBand,
                placedBars,
                gap,
              );

              const useLeft = Math.min(desiredW, maxFreeLeft);
              const useRight = Math.min(
                Math.max(0, desiredW - useLeft),
                maxFreeRight,
              );
              const x0 = boundaryX - useLeft;
              const x1 = boundaryX + useRight;

              if (x1 - x0 < MIN_CURVE_NECK_WIDTH) {
                routingBlocked = true;
                break;
              }

              if (x0 > cursorX) {
                candidateSegs.push({
                  kind: "flat",
                  x0: cursorX,
                  x1: x0,
                  xMid: (cursorX + x0) / 2,
                  top0: currentBand.top,
                  bot0: currentBand.bot,
                  top1: currentBand.top,
                  bot1: currentBand.bot,
                });
              }
              candidateSegs.push({
                kind: "curve",
                x0,
                x1,
                xMid: (x0 + x1) / 2,
                top0: currentBand.top,
                bot0: currentBand.bot,
                top1: nextBand.top,
                bot1: nextBand.bot,
              });
              localNecks.push({
                x0,
                x1,
                xMid: (x0 + x1) / 2,
                h0: currentBand.bot - currentBand.top,
                h1: nextBand.bot - nextBand.top,
              });
              hasTransitions = true;
              cursorX = x1;
              currentBand = nextBand;
            }

            if (!routingBlocked) {
              if (cursorX < item.endX) {
                candidateSegs.push({
                  kind: "flat",
                  x0: cursorX,
                  x1: item.endX,
                  xMid: (cursorX + item.endX) / 2,
                  top0: currentBand.top,
                  bot0: currentBand.bot,
                  top1: currentBand.top,
                  bot1: currentBand.bot,
                });
              }

              if (
                verifySegmentsCollisionFree(
                  item,
                  candidateSegs,
                  placedBars,
                  gap,
                )
              ) {
                segments = candidateSegs;
                for (let idx = 0; idx < dayBands.length; idx += 1) {
                  const day = item.startRow + idx;
                  const dayStartX = Math.max(item.startX, day * dayWidth);
                  const dayEndX = Math.min(item.endX, (day + 1) * dayWidth);
                  const list = placedByDay.get(day) ?? [];
                  list.push({
                    key: item.key,
                    startX: dayStartX,
                    endX: dayEndX,
                    band: dayBands[idx]!,
                  });
                  placedByDay.set(day, list);
                }
              }
            }
          }

          if (!segments) {
            const emergencyFlat = pickShrinkToFitFlatSlot(
              freeAcrossWholeBar,
              item.desiredHeight,
              EMERGENCY_FLAT_MIN_HEIGHT,
              preferredTop,
              partnerBand,
              minUsableGap,
            );
            if (emergencyFlat) {
              segments = [
                {
                  kind: "flat",
                  x0: item.startX,
                  x1: item.endX,
                  xMid: (item.startX + item.endX) / 2,
                  top0: emergencyFlat.top,
                  bot0: emergencyFlat.bot,
                  top1: emergencyFlat.top,
                  bot1: emergencyFlat.bot,
                },
              ];
              hasTransitions = false;
              localNecks.length = 0;
              for (let day = item.startRow; day <= item.endRow; day += 1) {
                const list = placedByDay.get(day) ?? [];
                list.push({
                  key: item.key,
                  startX: item.startX,
                  endX: item.endX,
                  band: emergencyFlat,
                });
                placedByDay.set(day, list);
              }
            }
          }
        }

        if (!segments) {
          if (component.length <= SMALL_COMPONENT_FALLBACK_LIMIT) {
            componentFailed = true;
            break;
          }
          const carved = tryCarveFlatCorridor({
            item,
            placedBars,
            placedByDay,
            placedSegmentsByKey,
            componentResults,
            gap,
            padding,
            maxY,
          });
          let band = carved;
          if (!band) {
            const fallbackH = Math.min(
              item.desiredHeight,
              Math.max(RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT, maxY - padding),
            );
            const fallbackTop = Math.min(
              maxY - fallbackH,
              Math.max(padding, preferredTop),
            );
            band = { top: fallbackTop, bot: fallbackTop + fallbackH };
          }
          segments = [
            {
              kind: "flat",
              x0: item.startX,
              x1: item.endX,
              xMid: (item.startX + item.endX) / 2,
              top0: band.top,
              bot0: band.bot,
              top1: band.top,
              bot1: band.bot,
            },
          ];
          hasTransitions = false;
          localNecks.length = 0;
          for (let day = item.startRow; day <= item.endRow; day += 1) {
            const list = placedByDay.get(day) ?? [];
            list.push({
              key: item.key,
              startX: item.startX,
              endX: item.endX,
              band,
            });
            placedByDay.set(day, list);
          }
        }

        placedBars.push({ item, segments });
        placedSegmentsByKey.set(item.key, segments);
        componentNecks.push(...localNecks);
        componentResults.set(item.key, { segments, hasTransitions });
      }

      if (componentFailed) {
        // Tier 4: Strictly lane-ordered, 100% flat non-crossing fallback for
        // this small component only — guarantees 0 overlaps, 0 crossings,
        // 0 steep curves, and 0 track overflow.
        const flatFallback = buildNonCrossingFlatComponent({
          category,
          componentItems: component,
          gap,
          padding,
          trackHeight,
          flatMode,
        });
        for (const item of component) {
          const res = flatFallback.get(item.key)!;
          placedSegmentsByKey.set(item.key, res.segments);
          ribbonsByKey.set(
            item.key,
            buildRibbonFromSegments(item, res.segments, res.hasTransitions),
          );
        }
      } else {
        const minUsableGap = RIBBON_ABSOLUTE_MIN_SLOT_HEIGHT + gap;
        const flatPlaced = placedBars
          .filter(
            (placed) =>
              placed.segments.length === 1 &&
              placed.segments[0]!.kind === "flat",
          )
          .sort((a, b) => {
            const hA = a.segments[0]!.bot0 - a.segments[0]!.top0;
            const hB = b.segments[0]!.bot0 - b.segments[0]!.top0;
            return hA - hB || a.item.startRow - b.item.startRow;
          });

        const findVerticalBounds = (target: PlacedBar) => {
          const tSeg = target.segments[0]!;
          let ceiling = padding;
          let floor = maxY;
          let hasUpperBlocker = false;
          let hasLowerBlocker = false;
          const ceilingBlockers: PlacedBar[] = [];
          for (const other of placedBars) {
            if (other === target) continue;
            if (
              other.item.endX <= target.item.startX ||
              other.item.startX >= target.item.endX
            ) {
              continue;
            }
            for (const oSeg of other.segments) {
              if (
                oSeg.x1 <= target.item.startX ||
                oSeg.x0 >= target.item.endX
              ) {
                continue;
              }
              const oTop = Math.min(oSeg.top0, oSeg.top1);
              const oBot = Math.max(oSeg.bot0, oSeg.bot1);
              if (oBot <= tSeg.top0 + COORD_EPSILON) {
                hasUpperBlocker = true;
                const nextCeiling = oBot + gap;
                if (nextCeiling > ceiling + COORD_EPSILON) {
                  ceiling = nextCeiling;
                  ceilingBlockers.length = 0;
                  ceilingBlockers.push(other);
                } else if (Math.abs(nextCeiling - ceiling) <= COORD_EPSILON) {
                  if (!ceilingBlockers.includes(other)) {
                    ceilingBlockers.push(other);
                  }
                }
              } else if (oTop >= tSeg.bot0 - COORD_EPSILON) {
                hasLowerBlocker = true;
                floor = Math.min(floor, oTop - gap);
              }
            }
          }
          return {
            ceiling,
            floor,
            hasUpperBlocker,
            hasLowerBlocker,
            ceilingBlockers,
          };
        };

        const applyFlatBand = (target: PlacedBar, top: number, bot: number) => {
          const seg = target.segments[0]!;
          const updated: RibbonBandSegment = {
            ...seg,
            top0: top,
            bot0: bot,
            top1: top,
            bot1: bot,
          };
          target.segments = [updated];
          placedSegmentsByKey.set(target.item.key, target.segments);
          componentResults.set(target.item.key, {
            segments: target.segments,
            hasTransitions: false,
          });
        };

        for (const placed of flatPlaced) {
          const seg = placed.segments[0]!;
          const initialBounds = findVerticalBounds(placed);
          let ceiling = initialBounds.ceiling;
          let floor = initialBounds.floor;
          let hasUpperBlocker = initialBounds.hasUpperBlocker;
          let hasLowerBlocker = initialBounds.hasLowerBlocker;
          const ceilingBlockers = initialBounds.ceilingBlockers;
          if (floor <= ceiling) continue;

          const deficit = placed.item.desiredHeight - (floor - ceiling);
          if (
            deficit > COORD_EPSILON &&
            ceilingBlockers.length > 0 &&
            ceilingBlockers.every(
              (blocker) =>
                blocker.segments.length === 1 &&
                blocker.segments[0]!.kind === "flat" &&
                !bottomChainKeys.has(blocker.item.key),
            )
          ) {
            let maxShift = deficit;
            for (const blocker of ceilingBlockers) {
              const bBounds = findVerticalBounds(blocker);
              const headroom = blocker.segments[0]!.top0 - bBounds.ceiling;
              maxShift = Math.min(maxShift, Math.max(0, headroom));
            }
            if (maxShift > COORD_EPSILON) {
              for (const blocker of ceilingBlockers) {
                const bSeg = blocker.segments[0]!;
                applyFlatBand(
                  blocker,
                  bSeg.top0 - maxShift,
                  bSeg.bot0 - maxShift,
                );
              }
              ({ ceiling, floor, hasUpperBlocker, hasLowerBlocker } =
                findVerticalBounds(placed));
            }
          }

          let newTop = seg.top0;
          let newBot = seg.bot0;
          const currentH = newBot - newTop;

          if (currentH < placed.item.desiredHeight - COORD_EPSILON) {
            const targetH = Math.min(
              placed.item.desiredHeight,
              floor - ceiling,
            );
            const extra = targetH - currentH;
            if (extra > COORD_EPSILON) {
              if (bottomChainKeys.has(placed.item.key)) {
                newBot = floor;
                newTop = Math.max(ceiling, newBot - targetH);
              } else {
                const roomAbove = Math.max(0, newTop - ceiling);
                const roomBelow = Math.max(0, floor - newBot);
                const takeAbove = Math.min(roomAbove, extra / 2);
                const takeBelow = Math.min(roomBelow, extra - takeAbove);
                const remAbove = Math.min(
                  roomAbove - takeAbove,
                  extra - takeAbove - takeBelow,
                );
                newTop -= takeAbove + remAbove;
                newBot += takeBelow;
              }
            }
          }

          const maxSlackClose = Math.max(
            minUsableGap,
            Math.floor(placed.item.desiredHeight * SLACK_CLOSE_MAX_RATIO),
          );
          if (
            newTop - ceiling > COORD_EPSILON &&
            (newTop - ceiling < minUsableGap ||
              (hasUpperBlocker && newTop - ceiling <= maxSlackClose))
          ) {
            newTop = ceiling;
          }
          if (
            floor - newBot > COORD_EPSILON &&
            (floor - newBot < minUsableGap ||
              (hasLowerBlocker && floor - newBot <= maxSlackClose))
          ) {
            newBot = floor;
          }

          if (
            Math.abs(newTop - seg.top0) >= COORD_EPSILON ||
            Math.abs(newBot - seg.bot0) >= COORD_EPSILON
          ) {
            applyFlatBand(placed, newTop, newBot);
          }
        }

        necks.push(...componentNecks);
        for (const item of component) {
          const res = componentResults.get(item.key)!;
          ribbonsByKey.set(
            item.key,
            buildRibbonFromSegments(item, res.segments, res.hasTransitions),
          );
        }
      }
    }
  }

  let maxBottom = 0;
  for (const ribbon of ribbonsByKey.values()) {
    const bot = ribbon.bboxTop + ribbon.bboxHeight;
    if (bot > maxBottom) maxBottom = bot;
  }
  const contentHeight = maxBottom > 0 ? Math.ceil(maxBottom + padding) : 0;

  return {
    category,
    gap,
    padding,
    necks,
    contentHeight,
    ribbonsByKey,
  };
}

function buildRibbonFromSegments(
  item: { key: string; lane: number; startX: number; endX: number },
  segments: RibbonBandSegment[],
  hasTransitions: boolean,
): RibbonGeometry {
  const width = Math.max(1, item.endX - item.startX);
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minSlotHeight = Number.POSITIVE_INFINITY;

  for (const seg of segments) {
    minY = Math.min(minY, seg.top0, seg.top1);
    maxY = Math.max(maxY, seg.bot0, seg.bot1);
    minSlotHeight = Math.min(
      minSlotHeight,
      seg.bot0 - seg.top0,
      seg.bot1 - seg.top1,
    );
  }

  const bboxTop = Math.floor(minY);
  const bboxHeight = Math.max(1, Math.ceil(maxY - bboxTop));

  const lx = (wx: number) => roundCoord(wx - item.startX);
  const ly = (wy: number) => roundCoord(wy - bboxTop);

  const firstSeg = segments[0]!;
  const lastSeg = segments.at(-1)!;
  const topParts: string[] = [`M 0 ${ly(firstSeg.top0)}`];
  const midParts: string[] = [`M 0 ${ly((firstSeg.top0 + firstSeg.bot0) / 2)}`];

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (i > 0) {
      const prev = segments[i - 1]!;
      if (Math.abs(seg.top0 - prev.top1) >= 0.5) {
        topParts.push(`L ${lx(seg.x0)} ${ly(seg.top0)}`);
        midParts.push(`L ${lx(seg.x0)} ${ly((seg.top0 + seg.bot0) / 2)}`);
      }
    }
    if (seg.kind === "flat") {
      topParts.push(`L ${lx(seg.x1)} ${ly(seg.top1)}`);
      midParts.push(`L ${lx(seg.x1)} ${ly((seg.top1 + seg.bot1) / 2)}`);
    } else {
      const xm = lx(seg.xMid);
      topParts.push(
        `C ${xm} ${ly(seg.top0)}, ${xm} ${ly(seg.top1)}, ${lx(seg.x1)} ${ly(seg.top1)}`,
      );
      midParts.push(
        `C ${xm} ${ly((seg.top0 + seg.bot0) / 2)}, ${xm} ${ly((seg.top1 + seg.bot1) / 2)}, ${lx(seg.x1)} ${ly((seg.top1 + seg.bot1) / 2)}`,
      );
    }
  }

  const botParts: string[] = [`L ${lx(lastSeg.x1)} ${ly(lastSeg.bot1)}`];
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i]!;
    if (i < segments.length - 1) {
      const next = segments[i + 1]!;
      if (Math.abs(seg.bot1 - next.bot0) >= 0.5) {
        botParts.push(`L ${lx(seg.x1)} ${ly(seg.bot1)}`);
      }
    }
    if (seg.kind === "flat") {
      botParts.push(`L ${lx(seg.x0)} ${ly(seg.bot0)}`);
    } else {
      const xm = lx(seg.xMid);
      botParts.push(
        `C ${xm} ${ly(seg.bot1)}, ${xm} ${ly(seg.bot0)}, ${lx(seg.x0)} ${ly(seg.bot0)}`,
      );
    }
  }

  const shapePath = `${topParts.join(" ")} ${botParts.join(" ")} Z`;
  const centerlinePath = midParts.join(" ");
  const startMidY = (firstSeg.top0 + firstSeg.bot0) / 2 - bboxTop;
  const endMidY = (lastSeg.top1 + lastSeg.bot1) / 2 - bboxTop;

  const primarySeg =
    segments.find(
      (seg) => seg.kind === "flat" && seg.x1 - seg.x0 >= MIN_FLAT_PLATEAU_WIDTH,
    ) ?? firstSeg;

  return {
    key: item.key,
    lane: item.lane,
    startX: item.startX,
    endX: item.endX,
    width,
    bboxTop,
    bboxHeight,
    shapePath,
    centerlinePath,
    startMidY,
    endMidY,
    segments,
    headTop: primarySeg.top0 - bboxTop,
    headHeight: primarySeg.bot0 - primarySeg.top0,
    minSlotHeight,
    hasTransitions,
  };
}

/**
 * Builds the exact stepped SVG `<path>` for an inner opaque label pill spanning
 * `[localLeft, localRight]` (relative to `ribbon.startX`), inset vertically by
 * `verticalInset` inside the outer ribbon silhouette.
 */
export function buildRibbonSubPath({
  ribbon,
  localLeft,
  localRight,
  verticalInset = 2,
}: {
  ribbon: Pick<
    RibbonGeometry,
    "startX" | "bboxTop" | "width" | "segments" | "headTop" | "headHeight"
  >;
  localLeft: number;
  localRight: number;
  verticalInset?: number;
}): {
  path: string;
  leftTop: number;
  leftHeight: number;
} {
  const worldLeft = ribbon.startX + Math.max(0, localLeft);
  const worldRight =
    ribbon.startX + Math.min(ribbon.width, Math.max(localLeft + 1, localRight));

  const insetTop = (top: number, bot: number) => {
    const h = bot - top;
    const inset = Math.min(
      verticalInset,
      Math.max(0, (h - MIN_INSET_CONTENT_HEIGHT) / 2),
    );
    return top - ribbon.bboxTop + inset;
  };
  const insetBot = (top: number, bot: number) => {
    const h = bot - top;
    const inset = Math.min(
      verticalInset,
      Math.max(0, (h - MIN_INSET_CONTENT_HEIGHT) / 2),
    );
    return bot - ribbon.bboxTop - inset;
  };
  const lx = (wx: number) => roundCoord(wx - ribbon.startX);

  const subSegs: RibbonBandSegment[] = [];
  for (const seg of ribbon.segments) {
    if (seg.x1 <= worldLeft || seg.x0 >= worldRight) continue;
    const c0 = Math.max(worldLeft, seg.x0);
    const c1 = Math.min(worldRight, seg.x1);
    if (c1 <= c0) continue;

    if (seg.kind === "flat") {
      subSegs.push({
        kind: "flat",
        x0: c0,
        x1: c1,
        xMid: (c0 + c1) / 2,
        top0: seg.top0,
        bot0: seg.bot0,
        top1: seg.top1,
        bot1: seg.bot1,
      });
    } else if (c0 === seg.x0 && c1 === seg.x1) {
      subSegs.push(seg);
    } else {
      for (let step = 0; step < SUBPATH_CURVE_STEPS; step += 1) {
        const sx0 = c0 + ((c1 - c0) * step) / SUBPATH_CURVE_STEPS;
        const sx1 = c0 + ((c1 - c0) * (step + 1)) / SUBPATH_CURVE_STEPS;
        const b0 = evaluateRibbonBandAtX(ribbon, sx0);
        const b1 = evaluateRibbonBandAtX(ribbon, sx1);
        subSegs.push({
          kind: "flat",
          x0: sx0,
          x1: sx1,
          xMid: (sx0 + sx1) / 2,
          top0: b0.top,
          bot0: b0.bot,
          top1: b1.top,
          bot1: b1.bot,
        });
      }
    }
  }

  if (subSegs.length === 0) {
    const b0 = evaluateRibbonBandAtX(ribbon, worldLeft);
    const b1 = evaluateRibbonBandAtX(ribbon, worldRight);
    subSegs.push({
      kind: "flat",
      x0: worldLeft,
      x1: worldRight,
      xMid: (worldLeft + worldRight) / 2,
      top0: b0.top,
      bot0: b0.bot,
      top1: b1.top,
      bot1: b1.bot,
    });
  }

  const first = subSegs[0]!;
  const last = subSegs.at(-1)!;
  const topParts: string[] = [
    `M ${lx(first.x0)} ${roundCoord(insetTop(first.top0, first.bot0))}`,
  ];
  for (const seg of subSegs) {
    if (seg.kind === "flat") {
      topParts.push(
        `L ${lx(seg.x1)} ${roundCoord(insetTop(seg.top1, seg.bot1))}`,
      );
    } else {
      const xm = lx(seg.xMid);
      topParts.push(
        `C ${xm} ${roundCoord(insetTop(seg.top0, seg.bot0))}, ${xm} ${roundCoord(insetTop(seg.top1, seg.bot1))}, ${lx(seg.x1)} ${roundCoord(insetTop(seg.top1, seg.bot1))}`,
      );
    }
  }

  const botParts: string[] = [
    `L ${lx(last.x1)} ${roundCoord(insetBot(last.top1, last.bot1))}`,
  ];
  for (let i = subSegs.length - 1; i >= 0; i -= 1) {
    const seg = subSegs[i]!;
    if (seg.kind === "flat") {
      botParts.push(
        `L ${lx(seg.x0)} ${roundCoord(insetBot(seg.top0, seg.bot0))}`,
      );
    } else {
      const xm = lx(seg.xMid);
      botParts.push(
        `C ${xm} ${roundCoord(insetBot(seg.top1, seg.bot1))}, ${xm} ${roundCoord(insetBot(seg.top0, seg.bot0))}, ${lx(seg.x0)} ${roundCoord(insetBot(seg.top0, seg.bot0))}`,
      );
    }
  }

  const leftTop = insetTop(first.top0, first.bot0);
  const leftHeight = Math.max(1, insetBot(first.top0, first.bot0) - leftTop);

  return {
    path: `${topParts.join(" ")} ${botParts.join(" ")} Z`,
    leftTop,
    leftHeight,
  };
}
