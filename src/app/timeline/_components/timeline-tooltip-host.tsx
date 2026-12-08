"use client";

import {
  useCallback,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { positionViewportTooltip } from "~/app/timeline/_lib/viewport-tooltip";

type TimelineTooltip = {
  lines: string[];
  x: number;
  y: number;
  placement: "above" | "below";
};

const timelineTooltipSelector = "[data-timeline-tooltip]";

function timelineTooltipTarget(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(timelineTooltipSelector)
    : null;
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
  children,
}: {
  frameRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const [tooltip, setTooltip] = useState<TimelineTooltip | null>(null);
  const hasTooltipRef = useRef(false);
  hasTooltipRef.current = tooltip !== null;

  const showTooltip = useCallback(
    (target: HTMLElement, pointerX?: number, pointerY?: number) => {
      const content = target.dataset.timelineTooltip;
      if (!content) return;
      const bounds = target.getBoundingClientRect();
      const scrollLeft = scrollRef.current?.getBoundingClientRect().left ?? 0;
      const visibleLeft = Math.max(bounds.left, scrollLeft);
      const visibleRight = Math.min(bounds.right, window.innerWidth);
      const position = positionViewportTooltip({
        anchorX:
          pointerX ??
          (visibleRight > visibleLeft
            ? (visibleLeft + visibleRight) / 2
            : bounds.left + bounds.width / 2),
        anchorY: pointerY ?? bounds.top + 24,
        safeTop:
          document
            .querySelector<HTMLElement>(".timeline-app-bar")
            ?.getBoundingClientRect().bottom ?? 0,
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
      });

      setTooltip({ lines: content.split("\n"), ...position });
    },
    [scrollRef],
  );

  return (
    <div
      ref={frameRef}
      className="timeline-scroll-frame"
      onScrollCapture={() => {
        if (hasTooltipRef.current) setTooltip(null);
      }}
      onPointerOver={(event) => {
        if (
          event.pointerType === "touch" ||
          scrollRef.current?.dataset.panning === "true"
        )
          return;
        const target = timelineTooltipTarget(event.target);
        if (target && target !== timelineTooltipTarget(event.relatedTarget)) {
          showTooltip(target, event.clientX, event.clientY);
        }
      }}
      onPointerOut={(event) => {
        const target = timelineTooltipTarget(event.target);
        if (target && target !== timelineTooltipTarget(event.relatedTarget)) {
          setTooltip(null);
        }
      }}
      onFocus={(event) => {
        const target = timelineTooltipTarget(event.target);
        if (target?.matches(":focus-visible")) showTooltip(target);
      }}
      onBlur={() => setTooltip(null)}
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || !tooltip) return;
        event.preventDefault();
        setTooltip(null);
      }}
      onClickCapture={(event) => {
        const toggle =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(
                '[data-timeline-tooltip-toggle="true"]',
              )
            : null;
        if (toggle) {
          const title = toggle.dataset.timelineTooltip?.split("\n")[0];
          if (title && tooltip?.lines[0] === title) {
            setTooltip(null);
          } else {
            showTooltip(toggle);
          }
          return;
        }
        setTooltip(null);
      }}
    >
      {children}
      {tooltip
        ? createPortal(
            <div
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
