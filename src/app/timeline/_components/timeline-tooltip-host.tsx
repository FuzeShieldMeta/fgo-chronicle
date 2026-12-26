"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { positionViewportTooltip } from "~/app/timeline/_lib/viewport-tooltip";

type TimelineTooltip = {
  lines: string[];
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  placement: "above" | "below";
  pinned: boolean;
};

const timelineTooltipSelector = "[data-timeline-tooltip]";
const HOVER_OPEN_DELAY_MS = 160;
const ADJACENT_GRACE_MS = 120;
const WIDE_BAR_THRESHOLD_PX = 160;
const POINTER_FOLLOW_STEP_PX = 16;

function timelineTooltipTarget(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(timelineTooltipSelector)
    : null;
}

function readSafeTop() {
  return (
    document
      .querySelector<HTMLElement>(".timeline-app-bar")
      ?.getBoundingClientRect().bottom ?? 0
  );
}

function renderTooltipLine(line: string) {
  if (!line.includes("**")) return line;
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <b key={index} className="timeline-tooltip-em">
        {part.slice(2, -2)}
      </b>
    ) : (
      part
    ),
  );
}

export function TimelineTooltipHost({
  frameRef,
  scrollRef,
  categoryRailCompact = false,
  children,
}: {
  frameRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  categoryRailCompact?: boolean;
  children: ReactNode;
}) {
  const [tooltip, setTooltip] = useState<TimelineTooltip | null>(null);
  const tooltipElRef = useRef<HTMLDivElement>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const activeTargetIsWideRef = useRef(false);
  const cachedSafeTopRef = useRef(0);
  const cachedTooltipSizeRef = useRef<{ width?: number; height: number }>({
    height: 0,
  });
  const pinnedTargetRef = useRef<HTMLElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const lastClosedAtRef = useRef(0);
  const lastFollowXRef = useRef(0);
  const hasTooltipRef = useRef(false);
  hasTooltipRef.current = tooltip !== null;

  const clearPendingOpen = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const dismissTooltip = useCallback(() => {
    clearPendingOpen();
    if (hasTooltipRef.current) {
      lastClosedAtRef.current = Date.now();
    }
    activeTargetRef.current = null;
    activeTargetIsWideRef.current = false;
    pinnedTargetRef.current = null;
    setTooltip(null);
  }, [clearPendingOpen]);

  const showTooltip = useCallback(
    (
      target: HTMLElement,
      pointerX?: number,
      pointerY?: number,
      options?: { pinned?: boolean },
    ) => {
      clearPendingOpen();
      const content = target.dataset.timelineTooltip;
      if (!content) return;
      const bounds = target.getBoundingClientRect();
      const scrollLeft = scrollRef.current?.getBoundingClientRect().left ?? 0;
      const visibleLeft = Math.max(bounds.left, scrollLeft);
      const visibleRight = Math.min(bounds.right, window.innerWidth);
      const anchorX =
        pointerX ??
        (visibleRight > visibleLeft
          ? (visibleLeft + visibleRight) / 2
          : bounds.left + bounds.width / 2);
      const anchorY = pointerY ?? bounds.top + Math.min(24, bounds.height / 2);
      const safeTop = readSafeTop();
      cachedSafeTopRef.current = safeTop;
      cachedTooltipSizeRef.current = { height: 0 };
      const position = positionViewportTooltip({
        anchorX,
        anchorY,
        safeTop,
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
      });

      const pinned = options?.pinned ?? false;
      activeTargetRef.current = target;
      activeTargetIsWideRef.current = bounds.width > WIDE_BAR_THRESHOLD_PX;
      pinnedTargetRef.current = pinned ? target : null;
      lastFollowXRef.current = anchorX;
      setTooltip({
        lines: content.split("\n"),
        anchorX,
        anchorY,
        pinned,
        ...position,
      });
    },
    [clearPendingOpen, scrollRef],
  );

  // Height-aware vertical clamping once the tooltip DOM renders.
  useLayoutEffect(() => {
    if (!tooltip || !tooltipElRef.current) return;
    const rect = tooltipElRef.current.getBoundingClientRect();
    if (rect.height <= 0 && rect.width <= 0) return;
    cachedTooltipSizeRef.current = { width: rect.width, height: rect.height };
    const clamped = positionViewportTooltip({
      anchorX: tooltip.anchorX,
      anchorY: tooltip.anchorY,
      safeTop: cachedSafeTopRef.current,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      tooltipHeight: rect.height,
      tooltipWidth: rect.width,
    });
    if (
      Math.abs(clamped.x - tooltip.x) > 0.5 ||
      Math.abs(clamped.y - tooltip.y) > 0.5 ||
      clamped.placement !== tooltip.placement
    ) {
      setTooltip((current) =>
        current
          ? {
              ...current,
              x: clamped.x,
              y: clamped.y,
              placement: clamped.placement,
            }
          : null,
      );
    }
  }, [tooltip]);

  // Dismiss pinned or active tooltips on outside click anywhere in the document
  // (including top app bar and sidebar) or Escape key.
  useEffect(() => {
    if (!tooltip) return;
    const handleDocumentPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        dismissTooltip();
        return;
      }
      if (tooltipElRef.current?.contains(target)) return;
      if (pinnedTargetRef.current?.contains(target)) {
        return;
      }
      if (target.closest('[data-timeline-tooltip-toggle="true"]')) return;
      dismissTooltip();
    };
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismissTooltip();
    };
    document.addEventListener("pointerdown", handleDocumentPointerDown, true);
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => {
      document.removeEventListener(
        "pointerdown",
        handleDocumentPointerDown,
        true,
      );
      document.removeEventListener("keydown", handleDocumentKeyDown, true);
    };
  }, [dismissTooltip, tooltip]);

  useEffect(() => () => clearPendingOpen(), [clearPendingOpen]);

  return (
    <div
      ref={frameRef}
      className="timeline-scroll-frame"
      data-rail-compact={categoryRailCompact ? "true" : undefined}
      onScrollCapture={() => {
        if (hasTooltipRef.current || openTimerRef.current !== null) {
          dismissTooltip();
        }
      }}
      onPointerOver={(event) => {
        if (
          event.pointerType === "touch" ||
          (event.buttons & 1) !== 0 ||
          scrollRef.current?.dataset.panning === "true"
        )
          return;
        const target = timelineTooltipTarget(event.target);
        if (!target || target === timelineTooltipTarget(event.relatedTarget)) {
          return;
        }
        // Keep a pinned tooltip undisturbed until explicitly dismissed.
        if (pinnedTargetRef.current !== null) return;
        const clientX = event.clientX;
        const clientY = event.clientY;
        const recentlyOpen =
          hasTooltipRef.current ||
          Date.now() - lastClosedAtRef.current <= ADJACENT_GRACE_MS;
        if (recentlyOpen) {
          showTooltip(target, clientX, clientY);
          return;
        }
        clearPendingOpen();
        openTimerRef.current = window.setTimeout(() => {
          openTimerRef.current = null;
          if (!target.isConnected) return;
          showTooltip(target, clientX, clientY);
        }, HOVER_OPEN_DELAY_MS);
      }}
      onPointerMove={(event) => {
        if (
          !hasTooltipRef.current ||
          !activeTargetIsWideRef.current ||
          pinnedTargetRef.current !== null ||
          (event.buttons & 1) !== 0 ||
          event.pointerType === "touch" ||
          scrollRef.current?.dataset.panning === "true"
        ) {
          return;
        }
        if (
          Math.abs(event.clientX - lastFollowXRef.current) <
          POINTER_FOLLOW_STEP_PX
        ) {
          return;
        }
        const activeTarget = activeTargetRef.current;
        if (!activeTarget) return;
        const target = timelineTooltipTarget(event.target);
        if (target !== activeTarget) return;
        lastFollowXRef.current = event.clientX;
        const position = positionViewportTooltip({
          anchorX: event.clientX,
          anchorY: event.clientY,
          safeTop: cachedSafeTopRef.current,
          viewportHeight: window.innerHeight,
          viewportWidth: window.innerWidth,
          tooltipHeight: cachedTooltipSizeRef.current.height,
          tooltipWidth: cachedTooltipSizeRef.current.width,
        });
        setTooltip((current) =>
          current
            ? {
                ...current,
                anchorX: event.clientX,
                anchorY: event.clientY,
                ...position,
              }
            : null,
        );
      }}
      onPointerOut={(event) => {
        const target = timelineTooltipTarget(event.target);
        if (!target || target === timelineTooltipTarget(event.relatedTarget)) {
          return;
        }
        if (pinnedTargetRef.current === target) return;
        dismissTooltip();
      }}
      onFocus={(event) => {
        const target = timelineTooltipTarget(event.target);
        if (target?.matches(":focus-visible")) showTooltip(target);
      }}
      onBlur={() => {
        if (pinnedTargetRef.current === null) {
          dismissTooltip();
        }
      }}
      onClickCapture={(event) => {
        const toggle =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(
                '[data-timeline-tooltip-toggle="true"]',
              )
            : null;
        if (toggle) {
          if (pinnedTargetRef.current === toggle && hasTooltipRef.current) {
            dismissTooltip();
          } else {
            showTooltip(toggle, undefined, undefined, { pinned: true });
          }
          return;
        }
        dismissTooltip();
      }}
    >
      {children}
      {tooltip
        ? createPortal(
            <div
              ref={tooltipElRef}
              className="timeline-tooltip"
              data-placement={tooltip.placement}
              style={{ left: tooltip.x, top: tooltip.y }}
              aria-hidden="true"
            >
              <strong>{tooltip.lines[0]}</strong>
              {tooltip.lines.slice(1).map((line, index) => (
                <span key={index}>{renderTooltipLine(line)}</span>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
