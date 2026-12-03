"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  fitServantThumbnails,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { ServantThumbnail } from "./servant-thumbnail";

// One shared IntersectionObserver per scroll viewport so rails only mount
// portraits once they approach or enter view — never measuring on scroll.
const viewportObservers = new WeakMap<
  HTMLElement,
  {
    callbacks: Map<Element, () => void>;
    observer: IntersectionObserver;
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

export function RailServantThumbnails({
  servants,
  trackRef,
  titleRef,
}: {
  servants: readonly FeaturedServant[];
  trackRef: RefObject<HTMLSpanElement | null>;
  titleRef: RefObject<HTMLSpanElement | null>;
}) {
  const sorted = useMemo(() => sortFeaturedServants(servants), [servants]);
  const [space, setSpace] = useState<{
    count: number;
    mountedCount: number;
    size: number;
  }>({
    count: 0,
    mountedCount: 0,
    size: timelineLayout.servantThumbnailSize,
  });

  // The track is an ancestor owned by Rail: its ref attaches after child
  // layout effects. Measure once on first intersection and again only when
  // the rail track or title resizes — never on horizontal scroll events.
  useEffect(() => {
    const track = trackRef.current;
    const title = titleRef.current;
    const viewport = track?.closest<HTMLElement>(".timeline-scroll");
    if (!track || !title || !viewport) return;
    const rail = track.closest(".timeline-rail") ?? track;
    let activated = false;

    const measure = () => {
      if (!activated) return;
      const availableHeight =
        Math.floor(track.clientHeight) -
        timelineLayout.servantThumbnailVerticalPadding * 2;
      const size = Math.min(
        timelineLayout.servantThumbnailMaximumSize,
        availableHeight,
      );
      const trackWidth =
        track.clientWidth || Math.floor(track.getBoundingClientRect().width);
      const titleWidth =
        title.offsetWidth || Math.ceil(title.getBoundingClientRect().width);
      const freeWidth =
        trackWidth - titleWidth - timelineLayout.servantThumbnailLabelPadding;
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
      setSpace((previous) => {
        const fittedSize = fittedCount > 0 ? size : previous.size;
        return previous.count === fittedCount && previous.size === fittedSize
          ? previous
          : {
              count: fittedCount,
              size: fittedSize,
              mountedCount: Math.max(previous.mountedCount, fittedCount),
            };
      });
    };

    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(track);
    resizeObserver.observe(title);

    const unsubscribe = observeRailVisibility(viewport, rail, () => {
      activated = true;
      measure();
    });

    return () => {
      resizeObserver.disconnect();
      unsubscribe();
    };
  }, [sorted.length, trackRef, titleRef]);

  if (!space.mountedCount) return null;
  return (
    <span
      className="timeline-rail-servants"
      hidden={space.count === 0}
      aria-hidden="true"
      style={{ gap: timelineLayout.servantThumbnailGap }}
    >
      {sorted.slice(0, space.mountedCount).map((servant, index) => (
        <span
          key={servant.id}
          hidden={index >= space.count}
          className="timeline-rail-servant-slot"
        >
          <ServantThumbnail
            url={servant.thumbnailUrl}
            name={servant.name}
            size={space.size}
            priority="low"
          />
        </span>
      ))}
      {sorted.length > space.count ? (
        <span
          className="timeline-rail-servants-more"
          style={{ minWidth: timelineLayout.servantThumbnailOverflowWidth }}
        >
          +{sorted.length - space.count}
        </span>
      ) : null}
    </span>
  );
}
