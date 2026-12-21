const PRIORITY_START_WINDOW_DAYS = 5;
const LONG_INTERVAL_PRIORITY_DAYS = 10;
const EXACT_HANDOVER_MAX_GAP_MS = 2 * 60 * 60 * 1000;
const HANDOVER_CONTINUATION_MAX_GAP_MS = 36 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;

export const timelineCategories = [
  "EVENT",
  "SUMMONING_CAMPAIGN",
  "INCOME_SOURCE",
] as const;

export type TimelineCategory = (typeof timelineCategories)[number];
export type ScheduleTimePrecision = "DATE_ONLY" | "EXACT";

export type ScheduleInterval = {
  key: string;
  category: TimelineCategory;
  startsAt: Date;
  startsAtPrecision: ScheduleTimePrecision;
  endsAt: Date | null;
  endsAtPrecision: ScheduleTimePrecision | null;
};

export type ScheduleLayoutItem<T extends ScheduleInterval> = T & {
  startDay: string;
  endDay: string;
  startRow: number;
  endRow: number;
  startDayFraction: number;
  endDayFraction: number;
  lane: number;
  groupLaneCount: number;
  startsBeforeRange: boolean;
  endsAfterRange: boolean;
};

export type ScheduleCategoryLayout<T extends ScheduleInterval> = {
  category: TimelineCategory;
  laneCount: number;
  items: Array<ScheduleLayoutItem<T>>;
};

type LayoutOptions<T extends ScheduleInterval = ScheduleInterval> = {
  startDay: string;
  endDay: string;
  timeZone: string;
  getPriority?: (interval: T) => number;
  allowSameDayHandover?: boolean;
  preserveChronologicalOrder?: boolean;
};

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_VISIBLE_LANES = 3;

export function laneSharePercent(laneCount: number) {
  if (!Number.isInteger(laneCount) || laneCount < 0) {
    throw new Error("The timeline lane count must be a non-negative integer.");
  }

  return 100 / Math.max(laneCount, DEFAULT_VISIBLE_LANES);
}

export function isValidCalendarDay(dayKey: string) {
  if (!DAY_KEY_PATTERN.test(dayKey)) return false;
  const value = Date.parse(`${dayKey}T00:00:00.000Z`);
  return (
    Number.isFinite(value) &&
    new Date(value).toISOString().slice(0, 10) === dayKey
  );
}

function dayNumber(dayKey: string) {
  if (!isValidCalendarDay(dayKey)) {
    throw new Error(`Invalid calendar day: ${dayKey}`);
  }

  return Math.floor(Date.parse(`${dayKey}T00:00:00.000Z`) / DAY_MS);
}

function dayKeyFromNumber(value: number) {
  return new Date(value * DAY_MS).toISOString().slice(0, 10);
}

const calendarDayFormatCache = new Map<string, Intl.DateTimeFormat>();

function getCalendarDayFormat(timeZone: string) {
  let formatter = calendarDayFormatCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-NZ", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    if (calendarDayFormatCache.size < 100) {
      calendarDayFormatCache.set(timeZone, formatter);
    }
  }
  return formatter;
}

export function calendarDayKey(
  value: Date,
  precision: ScheduleTimePrecision,
  timeZone: string,
) {
  if (precision === "DATE_ONLY") {
    return value.toISOString().slice(0, 10);
  }

  const parts = getCalendarDayFormat(timeZone).formatToParts(value);
  const values = new Map(parts.map(({ type, value: part }) => [type, part]));

  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

export function calendarDays(startDay: string, endDay: string) {
  const start = dayNumber(startDay);
  const end = dayNumber(endDay);

  if (end < start) {
    throw new Error("The timeline end day must not be before its start day.");
  }

  return Array.from({ length: end - start + 1 }, (_, index) =>
    dayKeyFromNumber(start + index),
  );
}

export function calendarDayDistance(fromDay: string, toDay: string) {
  return dayNumber(toDay) - dayNumber(fromDay);
}

export function visibleDayIndex({
  scrollLeft,
  viewportWidth,
  dayWidth,
  dayCount,
}: {
  scrollLeft: number;
  viewportWidth: number;
  dayWidth: number;
  dayCount: number;
}) {
  if (!Number.isFinite(dayWidth) || dayWidth <= 0) {
    throw new RangeError("day width must be greater than zero");
  }
  if (!Number.isSafeInteger(dayCount) || dayCount < 0) {
    throw new RangeError("day count must be a non-negative integer");
  }
  if (dayCount === 0) return -1;

  const viewportCentre =
    Math.max(0, scrollLeft) + Math.max(0, viewportWidth) / 2;
  return Math.min(dayCount - 1, Math.floor(viewportCentre / dayWidth));
}

export function layoutSchedule<T extends ScheduleInterval>(
  intervals: T[],
  options: LayoutOptions<T>,
) {
  const rangeStart = dayNumber(options.startDay);
  const rangeEnd = dayNumber(options.endDay);

  if (rangeEnd < rangeStart) {
    throw new Error("The timeline end day must not be before its start day.");
  }

  const timeOfDayFormat = new Intl.DateTimeFormat("en-NZ", {
    timeZone: options.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const dayAndFraction = (
    value: Date,
    precision: ScheduleTimePrecision,
    edge: "start" | "end",
  ) => {
    if (precision === "DATE_ONLY") {
      return {
        day: value.toISOString().slice(0, 10),
        fraction: edge === "start" ? 0 : 1,
      };
    }
    const parts = timeOfDayFormat.formatToParts(value);
    const values = new Map(parts.map(({ type, value: part }) => [type, part]));
    const day = `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
    const hour = Number(values.get("hour") ?? 0) % 24;
    const minute = Number(values.get("minute") ?? 0);
    return {
      day,
      fraction: Math.min(
        1,
        Math.max(0, (hour * 60 + minute) / MINUTES_PER_DAY),
      ),
    };
  };

  const visible = intervals.flatMap((interval) => {
    const startInfo = dayAndFraction(
      interval.startsAt,
      interval.startsAtPrecision,
      "start",
    );
    const endInfo = interval.endsAt
      ? dayAndFraction(
          interval.endsAt,
          interval.endsAtPrecision ?? "EXACT",
          "end",
        )
      : { day: startInfo.day, fraction: 1 };
    const start = dayNumber(startInfo.day);
    const end = Math.max(start, dayNumber(endInfo.day));

    if (end < rangeStart || start > rangeEnd) {
      return [];
    }

    const startsBeforeRange = start < rangeStart;
    const endsAfterRange = end > rangeEnd;

    return [
      {
        ...interval,
        startDay: startInfo.day,
        endDay: endInfo.day,
        startRow: Math.max(start, rangeStart) - rangeStart,
        endRow: Math.min(end, rangeEnd) - rangeStart,
        startDayFraction: startsBeforeRange ? 0 : startInfo.fraction,
        endDayFraction: endsAfterRange ? 1 : endInfo.fraction,
        lane: -1,
        startsBeforeRange,
        endsAfterRange,
      },
    ];
  });

  return timelineCategories.map((category) => {
    const categoryIntervals = visible
      .filter((interval) => interval.category === category)
      .sort(
        (left, right) =>
          left.startRow - right.startRow ||
          left.endRow - right.endRow ||
          left.key.localeCompare(right.key),
      );
    const overlapGroups: Array<typeof categoryIntervals> = [];
    let currentGroup: typeof categoryIntervals = [];
    let currentGroupEnd = -1;

    for (const interval of categoryIntervals) {
      if (currentGroup.length > 0 && interval.startRow > currentGroupEnd) {
        overlapGroups.push(currentGroup);
        currentGroup = [];
        currentGroupEnd = -1;
      }

      currentGroup.push(interval);
      currentGroupEnd = Math.max(currentGroupEnd, interval.endRow);
    }

    if (currentGroup.length > 0) {
      overlapGroups.push(currentGroup);
    }

    let categoryLaneCount = 0;
    const allowSameDayHandover = options.allowSameDayHandover ?? false;
    const items = overlapGroups.flatMap((group) => {
      const ordered = options.getPriority
        ? options.preserveChronologicalOrder
          ? [...group].sort((left, right) => {
              const priorityDiff =
                options.getPriority!(left) - options.getPriority!(right);
              if (priorityDiff !== 0) return priorityDiff;
              return (
                left.startRow - right.startRow ||
                left.endRow - right.endRow ||
                left.key.localeCompare(right.key)
              );
            })
          : [...group].sort((left, right) => {
              const windowDiff =
                Math.floor(left.startRow / PRIORITY_START_WINDOW_DAYS) -
                Math.floor(right.startRow / PRIORITY_START_WINDOW_DAYS);
              if (windowDiff !== 0) return windowDiff;
              const leftDuration = left.endRow - left.startRow;
              const rightDuration = right.endRow - right.startRow;
              const leftLong =
                leftDuration >= LONG_INTERVAL_PRIORITY_DAYS ? 0 : 1;
              const rightLong =
                rightDuration >= LONG_INTERVAL_PRIORITY_DAYS ? 0 : 1;
              if (leftLong !== rightLong) return leftLong - rightLong;
              const priorityDiff =
                options.getPriority!(left) - options.getPriority!(right);
              if (priorityDiff !== 0) return priorityDiff;
              if (rightDuration !== leftDuration) {
                return rightDuration - leftDuration;
              }
              return (
                left.startRow - right.startRow ||
                left.key.localeCompare(right.key)
              );
            })
        : group;
      type LaneSlot = {
        startRow: number;
        endRow: number;
        startsAtMs: number;
        endsAtMs: number | null;
      };
      const laneOccupancy: LaneSlot[][] = [];
      const orderedTimestamps = ordered.map((item) => ({
        startRow: item.startRow,
        endRow: item.endRow,
        startsAtMs: item.startsAt.getTime(),
      }));
      const allocated = ordered.map((interval, index) => {
        const startsAtMs = orderedTimestamps[index]!.startsAtMs;
        const endsAtMs = interval.endsAt ? interval.endsAt.getTime() : null;
        const canFitInLane = (occupied: LaneSlot[]) =>
          occupied.every((slot) => {
            if (
              slot.endRow < interval.startRow ||
              slot.startRow > interval.endRow
            ) {
              return true;
            }
            if (!allowSameDayHandover) return false;
            if (
              slot.endRow === interval.startRow &&
              slot.endsAtMs !== null &&
              slot.endsAtMs <= startsAtMs
            ) {
              return true;
            }
            if (
              interval.endRow === slot.startRow &&
              endsAtMs !== null &&
              endsAtMs <= slot.startsAtMs
            ) {
              return true;
            }
            return false;
          });
        const handoverGapMs = (slot: LaneSlot): number | null => {
          if (slot.endsAtMs === null || slot.endsAtMs > startsAtMs) {
            return null;
          }
          const gapMs = startsAtMs - slot.endsAtMs;
          if (slot.endRow === interval.startRow) return gapMs;
          if (
            slot.endRow + 1 === interval.startRow &&
            gapMs <= HANDOVER_CONTINUATION_MAX_GAP_MS
          ) {
            return gapMs;
          }
          return null;
        };

        let handoverLane = -1;
        let bestHandoverGap = Number.POSITIVE_INFINITY;
        if (allowSameDayHandover) {
          for (
            let laneIndex = 0;
            laneIndex < laneOccupancy.length;
            laneIndex += 1
          ) {
            const occupied = laneOccupancy[laneIndex]!;
            if (!canFitInLane(occupied)) continue;
            for (const slot of occupied) {
              const gapMs = handoverGapMs(slot);
              if (gapMs !== null && gapMs < bestHandoverGap) {
                bestHandoverGap = gapMs;
                handoverLane = laneIndex;
              }
            }
          }
        }

        const isReservedForPendingHandover = (occupied: LaneSlot[]) => {
          if (!allowSameDayHandover) return false;
          for (const slot of occupied) {
            if (slot.endsAtMs === null) continue;
            for (
              let nextIdx = index + 1;
              nextIdx < orderedTimestamps.length;
              nextIdx += 1
            ) {
              const pending = orderedTimestamps[nextIdx]!;
              if (pending.startsAtMs >= startsAtMs) continue;
              if (interval.startRow > pending.endRow) continue;
              const gapMs = pending.startsAtMs - slot.endsAtMs;
              if (gapMs >= 0 && gapMs <= EXACT_HANDOVER_MAX_GAP_MS) {
                return true;
              }
            }
          }
          return false;
        };

        const reusableLane =
          handoverLane !== -1
            ? handoverLane
            : laneOccupancy.findIndex(
                (occupied) =>
                  canFitInLane(occupied) &&
                  !isReservedForPendingHandover(occupied),
              );
        const lane = reusableLane !== -1 ? reusableLane : laneOccupancy.length;
        if (lane === laneOccupancy.length) {
          laneOccupancy.push([]);
        }
        laneOccupancy[lane]!.push({
          startRow: interval.startRow,
          endRow: interval.endRow,
          startsAtMs,
          endsAtMs,
        });

        return { ...interval, lane };
      });
      const groupLaneCount = Math.max(
        laneOccupancy.length,
        DEFAULT_VISIBLE_LANES,
      );
      categoryLaneCount = Math.max(categoryLaneCount, laneOccupancy.length);

      return allocated.map((interval) => ({
        ...interval,
        groupLaneCount,
      }));
    });

    return {
      category,
      laneCount: categoryLaneCount,
      items,
    } satisfies ScheduleCategoryLayout<T>;
  });
}
