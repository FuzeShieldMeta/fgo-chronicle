"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import {
  fitServantThumbnails,
  fitStackedServantGrid,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { ServantThumbnail } from "./servant-thumbnail";

export type StackedGridMode = "none" | "wide" | "narrow" | "compact";

const viewportObservers = new WeakMap<
  HTMLElement,
  {
    callbacks: Map<Element, () => void>;
    observer: IntersectionObserver;
  }
>();

const viewportResizeObservers = new WeakMap<
  HTMLElement,
  {
    callbacks: Map<Element, () => void>;
    observer: ResizeObserver;
  }
>();

function observeRailVisibility(
  viewport: HTMLElement,
  rail: Element,
  onVisible: () => void,
) {
  let entry = viewportObservers.get(viewport);
  if (!entry) {
    const callbacks = new Map<Element, () => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const change of entries) {
          if (change.isIntersecting) {
            callbacks.get(change.target)?.();
          }
        }
      },
      { root: viewport, rootMargin: "0px 300px" },
    );
    entry = { callbacks, observer };
    viewportObservers.set(viewport, entry);
  }
  const subscribed = entry;
  subscribed.callbacks.set(rail, onVisible);
  subscribed.observer.observe(rail);
  return () => {
    subscribed.callbacks.delete(rail);
    subscribed.observer.unobserve(rail);
    if (!subscribed.callbacks.size) {
      subscribed.observer.disconnect();
      viewportObservers.delete(viewport);
    }
  };
}

function observeRailResize(
  viewport: HTMLElement,
  elements: Element[],
  onResize: () => void,
) {
  let entry = viewportResizeObservers.get(viewport);
  if (!entry) {
    const callbacks = new Map<Element, () => void>();
    const observer = new ResizeObserver((entries) => {
      const invoked = new Set<() => void>();
      for (const change of entries) {
        const cb = callbacks.get(change.target);
        if (cb && !invoked.has(cb)) {
          invoked.add(cb);
          cb();
        }
      }
    });
    entry = { callbacks, observer };
    viewportResizeObservers.set(viewport, entry);
  }
  const subscribed = entry;
  for (const element of elements) {
    subscribed.callbacks.set(element, onResize);
    subscribed.observer.observe(element);
  }
  return () => {
    for (const element of elements) {
      subscribed.callbacks.delete(element);
      subscribed.observer.unobserve?.(element);
    }
    if (!subscribed.callbacks.size) {
      subscribed.observer.disconnect();
      viewportResizeObservers.delete(viewport);
    }
  };
}

export function RailServantThumbnails({
  servants,
  trackRef,
  titleRef,
  allowStackedGrid = true,
  onStackedGridChange,
  onStackedGridModeChange,
  onStackedGridRowCountChange,
}: {
  servants: readonly FeaturedServant[];
  trackRef: RefObject<HTMLSpanElement | null>;
  titleRef: RefObject<HTMLSpanElement | null>;
  allowStackedGrid?: boolean;
  onStackedGridChange?: (stacked: boolean) => void;
  onStackedGridModeChange?: (mode: StackedGridMode) => void;
  onStackedGridRowCountChange?: (rows: number) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const sorted = useMemo(() => sortFeaturedServants(servants), [servants]);
  const onStackedGridChangeRef = useRef(onStackedGridChange);
  onStackedGridChangeRef.current = onStackedGridChange;
  const onStackedGridModeChangeRef = useRef(onStackedGridModeChange);
  onStackedGridModeChangeRef.current = onStackedGridModeChange;
  const onStackedGridRowCountChangeRef = useRef(onStackedGridRowCountChange);
  onStackedGridRowCountChangeRef.current = onStackedGridRowCountChange;
  const [space, setSpace] = useState<{
    count: number;
    overflowCount: number;
    mountedCount: number;
    size: number;
    stacked: boolean;
    columns: number;
    gridWidth: number;
  }>({
    count: 0,
    overflowCount: 0,
    mountedCount: 0,
    size: timelineLayout.servantThumbnailSize,
    stacked: false,
    columns: 0,
    gridWidth: 0,
  });

  useEffect(() => {
    const track = trackRef.current;
    const title = titleRef.current;
    const viewport = track?.closest<HTMLElement>(".timeline-scroll");
    if (!track || !title || !viewport) return;
    const rail = track.closest(".timeline-rail") ?? track;
    let activated = false;
    let lastMode: StackedGridMode | null = null;
    let lastRows: number | null = null;

    const measure = () => {
      if (!activated) return;
      const trackRect = track.getBoundingClientRect();
      const trackHeight =
        Math.floor(trackRect.height) || Math.floor(track.clientHeight);
      const trackWidth = Math.floor(trackRect.width) || track.clientWidth;
      const stacked =
        allowStackedGrid &&
        trackHeight >= timelineLayout.servantGridStackHeightThreshold;
      const mode: StackedGridMode = !stacked
        ? "none"
        : trackWidth < timelineLayout.servantGridCompactWidthThreshold
          ? "compact"
          : trackWidth < timelineLayout.servantGridNarrowWidthThreshold
            ? "narrow"
            : "wide";

      if (lastMode !== mode) {
        const isFirst = lastMode === null;
        const wasStacked = !isFirst && lastMode !== "none";
        lastMode = mode;
        onStackedGridModeChangeRef.current?.(mode);
        if (isFirst || wasStacked !== stacked) {
          onStackedGridChangeRef.current?.(stacked);
        }
      }

      if (stacked) {
        const maxViewportTrackWidth =
          viewport.clientWidth - timelineLayout.servantGridViewportMargin;
        const effectiveTrackWidth =
          maxViewportTrackWidth > timelineLayout.servantThumbnailMinimumSize
            ? Math.min(trackWidth, maxViewportTrackWidth)
            : trackWidth;
        const paddingInline =
          mode === "compact"
            ? timelineLayout.servantGridCompactPaddingInline
            : mode === "narrow"
              ? timelineLayout.servantGridNarrowPaddingInline
              : timelineLayout.servantGridPaddingInline;
        const paddingBlock =
          mode === "wide"
            ? timelineLayout.servantGridPaddingBlock
            : timelineLayout.servantGridNarrowPaddingBlock;
        const headerGap =
          mode === "wide"
            ? timelineLayout.servantGridHeaderGap
            : timelineLayout.servantGridNarrowHeaderGap;
        const borderAllowance =
          mode === "wide"
            ? timelineLayout.servantGridHorizontalBorderAllowance
            : timelineLayout.servantGridNarrowBorderAllowance;
        const innerWidth =
          effectiveTrackWidth - paddingInline * 2 - borderAllowance;
        const measuredTitleHeight = Math.ceil(
          title.getBoundingClientRect().height,
        );
        const titleRowHeight =
          measuredTitleHeight > 0 && measuredTitleHeight < trackHeight
            ? measuredTitleHeight
            : timelineLayout.servantGridDefaultTitleHeight;
        const availableGridHeight =
          trackHeight - paddingBlock * 2 - titleRowHeight - headerGap;
        const fit = fitStackedServantGrid({
          count: sorted.length,
          innerWidth,
          availableGridHeight,
          maxSize: timelineLayout.servantThumbnailMaximumSize,
          minSize: timelineLayout.servantThumbnailMinimumSize,
          gap: timelineLayout.servantGridGap,
        });
        if (lastRows !== fit.rows) {
          lastRows = fit.rows;
          onStackedGridRowCountChangeRef.current?.(fit.rows);
        }
        setSpace((previous) => {
          const fittedSize =
            fit.visibleCount > 0 || fit.overflowCount > 0
              ? fit.size
              : previous.size;
          return previous.count === fit.visibleCount &&
            previous.overflowCount === fit.overflowCount &&
            previous.size === fittedSize &&
            previous.stacked === true &&
            previous.columns === fit.columns &&
            previous.gridWidth === fit.width
            ? previous
            : {
                count: fit.visibleCount,
                overflowCount: fit.overflowCount,
                size: fittedSize,
                mountedCount: Math.max(previous.mountedCount, fit.visibleCount),
                stacked: true,
                columns: fit.columns,
                gridWidth: fit.width,
              };
        });
        return;
      }

      if (lastRows !== 0) {
        lastRows = 0;
        onStackedGridRowCountChangeRef.current?.(0);
      }

      const availableHeight =
        trackHeight - timelineLayout.servantThumbnailVerticalPadding * 2;
      const size = Math.min(
        timelineLayout.servantThumbnailMaximumSize,
        availableHeight,
      );
      const titleWidth =
        title.offsetWidth || Math.ceil(title.getBoundingClientRect().width);
      const maxViewportInlineWidth =
        viewport.clientWidth - timelineLayout.servantGridViewportMargin;
      const effectiveInlineTrackWidth =
        maxViewportInlineWidth > timelineLayout.servantThumbnailMinimumSize
          ? Math.min(trackWidth, maxViewportInlineWidth)
          : trackWidth;
      const freeWidth =
        effectiveInlineTrackWidth -
        titleWidth -
        timelineLayout.servantThumbnailLabelPadding;
      const fittedCount =
        size < timelineLayout.servantThumbnailMinimumSize
          ? 0
          : fitServantThumbnails({
              count: sorted.length,
              freeWidth,
              size,
              gap: timelineLayout.servantThumbnailGap,
              overflowWidth: timelineLayout.servantThumbnailOverflowWidth,
            });
      const overflowCount =
        size < timelineLayout.servantThumbnailMinimumSize
          ? 0
          : fittedCount > 0
            ? Math.max(0, sorted.length - fittedCount)
            : freeWidth >= timelineLayout.servantThumbnailOverflowWidth
              ? sorted.length
              : 0;
      setSpace((previous) => {
        const fittedSize = fittedCount > 0 ? size : previous.size;
        return previous.count === fittedCount &&
          previous.overflowCount === overflowCount &&
          previous.size === fittedSize &&
          previous.stacked === false &&
          previous.columns === 0 &&
          previous.gridWidth === 0
          ? previous
          : {
              count: fittedCount,
              overflowCount,
              size: fittedSize,
              mountedCount: Math.max(previous.mountedCount, fittedCount),
              stacked: false,
              columns: 0,
              gridWidth: 0,
            };
      });
    };

    const unsubscribeResize = observeRailResize(
      viewport,
      [track, title],
      measure,
    );
    const unsubscribeVisibility = observeRailVisibility(viewport, rail, () => {
      activated = true;
      measure();
    });

    return () => {
      unsubscribeResize();
      unsubscribeVisibility();
    };
  }, [allowStackedGrid, sorted.length, trackRef, titleRef]);

  const hasVisibleItems = space.count > 0 || space.overflowCount > 0;
  if (!space.mountedCount && !hasVisibleItems) return null;
  return (
    <span
      className="timeline-rail-servants"
      data-layout={space.stacked ? "grid" : undefined}
      hidden={!hasVisibleItems}
      aria-hidden="true"
      style={
        space.stacked
          ? {
              gap: timelineLayout.servantGridGap,
              width: space.gridWidth,
              gridTemplateColumns:
                space.columns > 0
                  ? `repeat(${space.columns}, ${space.size}px)`
                  : undefined,
            }
          : { gap: timelineLayout.servantThumbnailGap }
      }
    >
      {sorted.slice(0, space.mountedCount).map((servant, index) => (
        <span
          key={servant.id}
          hidden={index >= space.count}
          className="timeline-rail-servant-slot"
        >
          <ServantThumbnail
            url={servant.thumbnailUrl}
            name={formatServantName(servant.name)}
            size={space.size}
            eager
          />
        </span>
      ))}
      {space.overflowCount > 0 ? (
        <span
          className="timeline-rail-servants-more"
          style={
            space.stacked
              ? { width: space.size, height: space.size }
              : { minWidth: timelineLayout.servantThumbnailOverflowWidth }
          }
        >
          +{space.overflowCount}
        </span>
      ) : null}
    </span>
  );
}
