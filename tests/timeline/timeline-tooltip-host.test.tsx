// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createRef } from "react";
import { TimelineTooltipHost } from "~/app/timeline/_components/timeline-tooltip-host";

describe("TimelineTooltipHost", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("delays hover opening from idle and opens immediately when moving between adjacent targets", () => {
    vi.useFakeTimers();
    const frameRef = createRef<HTMLDivElement>();
    const scrollRef = createRef<HTMLDivElement>();

    render(
      <TimelineTooltipHost frameRef={frameRef} scrollRef={scrollRef}>
        <button type="button" data-timeline-tooltip={"Cell A\nFirst line"}>
          Cell A
        </button>
        <button type="button" data-timeline-tooltip={"Cell B\nSecond line"}>
          Cell B
        </button>
      </TimelineTooltipHost>,
    );

    const cellA = screen.getByRole("button", { name: "Cell A" });
    const cellB = screen.getByRole("button", { name: "Cell B" });

    // Fast scrub across Cell A (< 160ms) never opens a tooltip
    fireEvent.pointerOver(cellA, {
      clientX: 100,
      clientY: 120,
      pointerType: "mouse",
    });
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(document.querySelector(".timeline-tooltip")).toBeNull();
    fireEvent.pointerOut(cellA, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.querySelector(".timeline-tooltip")).toBeNull();

    // Settled hover opens after delay
    fireEvent.pointerOver(cellA, {
      clientX: 100,
      clientY: 120,
      pointerType: "mouse",
    });
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(document.querySelector(".timeline-tooltip")?.textContent).toContain(
      "Cell A",
    );

    // Adjacent transition opens immediately with 0ms delay
    fireEvent.pointerOut(cellA, { relatedTarget: cellB, pointerType: "mouse" });
    fireEvent.pointerOver(cellB, {
      relatedTarget: cellA,
      clientX: 140,
      clientY: 120,
      pointerType: "mouse",
    });
    expect(document.querySelector(".timeline-tooltip")?.textContent).toContain(
      "Cell B",
    );
  });

  it("pins the Total pulls info tooltip on hover-then-click and dismisses on outside click or Escape", () => {
    vi.useFakeTimers();
    const frameRef = createRef<HTMLDivElement>();
    const scrollRef = createRef<HTMLDivElement>();

    render(
      <div>
        <header data-testid="outside-app-bar">App bar</header>
        <TimelineTooltipHost frameRef={frameRef} scrollRef={scrollRef}>
          <button
            type="button"
            aria-label="About total pulls"
            data-timeline-tooltip={"Total pulls\nExplanation text"}
            data-timeline-tooltip-toggle="true"
          >
            i
          </button>
        </TimelineTooltipHost>
      </div>,
    );

    const infoButton = screen.getByRole("button", {
      name: "About total pulls",
    });

    // Hover opens tooltip
    fireEvent.pointerOver(infoButton, {
      clientX: 80,
      clientY: 200,
      pointerType: "mouse",
    });
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(document.querySelector(".timeline-tooltip")?.textContent).toContain(
      "Explanation text",
    );

    // Clicking while hovered pins it instead of immediately closing it
    fireEvent.pointerDown(infoButton);
    fireEvent.click(infoButton);
    expect(document.querySelector(".timeline-tooltip")?.textContent).toContain(
      "Explanation text",
    );

    // Moving pointer away keeps pinned tooltip visible
    fireEvent.pointerOut(infoButton, { pointerType: "mouse" });
    expect(document.querySelector(".timeline-tooltip")?.textContent).toContain(
      "Explanation text",
    );

    // Clicking outside the timeline scroll frame (e.g. app bar) dismisses it
    fireEvent.pointerDown(screen.getByTestId("outside-app-bar"));
    expect(document.querySelector(".timeline-tooltip")).toBeNull();

    // Re-pin and dismiss with Escape
    fireEvent.pointerDown(infoButton);
    fireEvent.click(infoButton);
    expect(document.querySelector(".timeline-tooltip")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".timeline-tooltip")).toBeNull();
  });

  it("tracks pointer movement along wide bars", () => {
    vi.useFakeTimers();
    const frameRef = createRef<HTMLDivElement>();
    const scrollRef = createRef<HTMLDivElement>();

    render(
      <TimelineTooltipHost frameRef={frameRef} scrollRef={scrollRef}>
        <button
          type="button"
          className="timeline-rail-action"
          data-timeline-tooltip={"Long Event\nOfficial"}
        >
          Long Event
        </button>
      </TimelineTooltipHost>,
    );

    const bar = screen.getByRole("button", { name: "Long Event" });
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({
      left: 50,
      right: 750,
      top: 150,
      bottom: 200,
      width: 700,
      height: 50,
      x: 50,
      y: 150,
      toJSON: () => ({}),
    });

    fireEvent.pointerOver(bar, {
      clientX: 200,
      clientY: 175,
      pointerType: "mouse",
    });
    act(() => {
      vi.advanceTimersByTime(160);
    });
    const initialLeft =
      document.querySelector<HTMLElement>(".timeline-tooltip")!.style.left;

    fireEvent.pointerMove(bar, {
      clientX: 520,
      clientY: 175,
      pointerType: "mouse",
    });
    const movedLeft =
      document.querySelector<HTMLElement>(".timeline-tooltip")!.style.left;

    expect(Number.parseFloat(movedLeft)).toBeGreaterThan(
      Number.parseFloat(initialLeft),
    );
  });

  it("toggles data-rail-compact on the scroll frame when categoryRailCompact changes", () => {
    const frameRef = createRef<HTMLDivElement>();
    const scrollRef = createRef<HTMLDivElement>();

    const { rerender } = render(
      <TimelineTooltipHost
        frameRef={frameRef}
        scrollRef={scrollRef}
        categoryRailCompact={false}
      >
        <div />
      </TimelineTooltipHost>,
    );
    expect(frameRef.current?.getAttribute("data-rail-compact")).toBeNull();

    rerender(
      <TimelineTooltipHost
        frameRef={frameRef}
        scrollRef={scrollRef}
        categoryRailCompact={true}
      >
        <div />
      </TimelineTooltipHost>,
    );
    expect(frameRef.current?.getAttribute("data-rail-compact")).toBe("true");
  });
});
