"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";

export function TimelinePanelHeader({
  title,
  headingId,
  eyebrow,
  onClose,
  closeLabel = "Close",
  back,
  actions,
  className = "",
}: {
  title: string;
  headingId: string;
  eyebrow?: string;
  onClose: () => void;
  closeLabel?: string;
  back?: { label: string; onClick: () => void };
  actions?: ReactNode;
  className?: string;
}) {
  const headerRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current;
    const scroller = header?.closest<HTMLElement>(".timeline-details");
    if (!header || !scroller) return;
    const property = "--timeline-panel-header-height";
    const previous = scroller.style.getPropertyValue(property);
    const update = () =>
      scroller.style.setProperty(
        property,
        `${header.getBoundingClientRect().height}px`,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => {
      observer.disconnect();
      if (previous) scroller.style.setProperty(property, previous);
      else scroller.style.removeProperty(property);
    };
  }, []);
  return (
    <header
      ref={headerRef}
      className={`timeline-panel-header ${className}`}
      data-has-back={back ? "true" : undefined}
    >
      <div className="timeline-entry-actions">
        {actions}
        {back ? (
          <button
            type="button"
            className="timeline-search-back"
            onClick={back.onClick}
            aria-label={back.label}
            title={back.label}
          >
            <span aria-hidden="true">←</span>
          </button>
        ) : null}
        <button
          type="button"
          className="timeline-close-button"
          onClick={onClose}
          aria-label={closeLabel}
          title={closeLabel}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className="timeline-panel-title">
        {eyebrow ? (
          <span className="timeline-type-label">{eyebrow}</span>
        ) : null}
        <h2 id={headingId} tabIndex={-1}>
          {title}
          {hasJapaneseScheduleTitle(title) ? (
            <>
              {" "}
              <span className="timeline-jp-title" title="Japanese title">
                JP
              </span>
            </>
          ) : null}
        </h2>
      </div>
    </header>
  );
}
