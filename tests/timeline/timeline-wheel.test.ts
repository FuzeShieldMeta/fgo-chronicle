import { describe, expect, it } from "vitest";

import { horizontalWheelDelta } from "~/app/timeline/_lib/timeline-wheel";

const baseState = {
  deltaX: 0,
  deltaY: 80,
  isZoomGesture: false,
  scrollLeft: 100,
  scrollWidth: 1_000,
  clientWidth: 500,
};

describe("horizontalWheelDelta", () => {
  it("converts a vertical wheel gesture when the timeline does not scroll vertically", () => {
    expect(horizontalWheelDelta(baseState)).toBe(80);
  });

  it("keeps native horizontal trackpad gestures", () => {
    expect(horizontalWheelDelta({ ...baseState, deltaX: 90 })).toBe(0);
  });

  it("keeps browser zoom gestures", () => {
    expect(horizontalWheelDelta({ ...baseState, isZoomGesture: true })).toBe(0);
  });

  it("returns control to the page at the horizontal boundary", () => {
    expect(
      horizontalWheelDelta({
        ...baseState,
        scrollLeft: 500,
      }),
    ).toBe(0);
  });

  it("normalises DOM_DELTA_LINE and DOM_DELTA_PAGE wheel units", () => {
    expect(
      horizontalWheelDelta({
        ...baseState,
        deltaY: 3,
        deltaMode: 1,
      }),
    ).toBe(120);
    expect(
      horizontalWheelDelta({
        ...baseState,
        deltaY: 1,
        deltaMode: 2,
      }),
    ).toBe(400);
  });

  it("preserves vertical scrolling when the container can scroll vertically in that direction", () => {
    expect(
      horizontalWheelDelta({
        ...baseState,
        deltaY: 60,
        scrollTop: 0,
        scrollHeight: 900,
        clientHeight: 400,
      }),
    ).toBe(0);
    expect(
      horizontalWheelDelta({
        ...baseState,
        deltaY: -60,
        scrollTop: 50,
        scrollHeight: 900,
        clientHeight: 400,
      }),
    ).toBe(0);
    expect(
      horizontalWheelDelta({
        ...baseState,
        deltaY: 60,
        scrollTop: 500,
        scrollHeight: 900,
        clientHeight: 400,
      }),
    ).toBe(60);
  });
});
