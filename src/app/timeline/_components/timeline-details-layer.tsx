"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { timelineLayout } from "../_lib/timeline-layout-config";

const mobileDetailsQuery = `(max-width: ${timelineLayout.mobileDetailsBreakpointWidth}px), (max-height: ${timelineLayout.mobileLandscapeHeightThreshold}px) and (max-width: ${timelineLayout.mobileLandscapeMaxWidth}px)`;
const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function getDetailsFocusableElements(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(focusableSelector),
  ).filter((element) => {
    for (
      let ancestor: HTMLElement | null = element;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      if (ancestor.hidden || ancestor.getAttribute("aria-hidden") === "true")
        return false;
      if (ancestor.tagName === "DETAILS" && !ancestor.hasAttribute("open")) {
        const summary = ancestor.querySelector(":scope > summary");
        if (!summary?.contains(element)) return false;
      }
    }
    return true;
  });
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);

    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

export function TimelineDetailsLayer({
  active,
  labelledBy,
  selectionKey,
  returnFocusId,
  onClose,
  children,
}: {
  active: boolean;
  labelledBy: string;
  selectionKey: string;
  returnFocusId?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const returnFocusIdRef = useRef(returnFocusId);
  const isMobile = useMediaQuery(mobileDetailsQuery);
  const isModal = active && isMobile;

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    returnFocusIdRef.current = returnFocusId;
  }, [returnFocusId]);

  useEffect(() => {
    if (selectionKey === "search") return;
    const panel = document.querySelector<HTMLElement>(".timeline-details");
    if (panel) panel.scrollTop = 0;
  }, [selectionKey]);

  useEffect(() => {
    if (!isModal) return;

    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const page = document.querySelector<HTMLElement>(".timeline-page");
    const previousOverflow = document.body.style.overflow;

    if (page) page.inert = true;
    document.body.style.overflow = "hidden";

    return () => {
      if (page) page.inert = false;
      document.body.style.overflow = previousOverflow;
      const focusId = returnFocusIdRef.current;
      window.setTimeout(() => {
        const target = focusId
          ? (document.getElementById(focusId) ??
            document.querySelector<HTMLElement>(".timeline-day"))
          : opener;
        if (target?.isConnected) target.focus();
      }, 0);
    };
  }, [isModal]);

  useEffect(() => {
    if (!isModal) return;

    const frame = window.requestAnimationFrame(() => {
      const layer = layerRef.current;
      if (!layer) return;
      const target =
        layer.querySelector<HTMLElement>(".timeline-close-button") ??
        getDetailsFocusableElements(layer)[0] ??
        layer;
      target.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isModal, selectionKey]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeRef.current();
      return;
    }

    if (event.key !== "Tab") return;

    const focusable = getDetailsFocusableElements(event.currentTarget);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) {
      event.preventDefault();
      event.currentTarget.focus();
      return;
    }

    const activeIndex =
      document.activeElement instanceof HTMLElement
        ? focusable.indexOf(document.activeElement)
        : -1;
    if (event.shiftKey && activeIndex <= 0) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (activeIndex === -1 || activeIndex === focusable.length - 1)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  if (!isModal) return children;

  return createPortal(
    <div
      ref={layerRef}
      className="timeline-details-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeRef.current();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
