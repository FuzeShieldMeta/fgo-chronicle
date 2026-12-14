import { describe, expect, it } from "vitest";

import { positionViewportTooltip } from "~/app/timeline/_lib/viewport-tooltip";

describe("positionViewportTooltip", () => {
  it("keeps a desktop tooltip inside both horizontal page edges", () => {
    const left = positionViewportTooltip({
      anchorX: 0,
      anchorY: 200,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
    });
    const right = positionViewportTooltip({
      anchorX: 1366,
      anchorY: 200,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
    });

    expect(left.x).toBe(152);
    expect(right.x).toBe(1214);
  });

  it("centres a maximum-width tooltip within a narrow mobile viewport", () => {
    expect(
      positionViewportTooltip({
        anchorX: -100,
        anchorY: 180,
        safeTop: 76,
        viewportHeight: 844,
        viewportWidth: 280,
      }).x,
    ).toBe(140);
  });

  it("places lower anchors above and upper anchors below", () => {
    const upper = positionViewportTooltip({
      anchorX: 300,
      anchorY: 180,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
    });
    const lower = positionViewportTooltip({
      anchorX: 300,
      anchorY: 700,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
    });

    expect(upper.placement).toBe("below");
    expect(lower.placement).toBe("above");
  });

  it("clamps tall multi-line tooltips inside safeTop and bottom viewport edges", () => {
    const nearTop = positionViewportTooltip({
      anchorX: 300,
      anchorY: 110,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
      tooltipHeight: 180,
    });
    expect(nearTop.placement).toBe("below");
    expect(nearTop.y + 10).toBeGreaterThanOrEqual(84 + 12);

    const nearBottom = positionViewportTooltip({
      anchorX: 300,
      anchorY: 720,
      safeTop: 84,
      viewportHeight: 768,
      viewportWidth: 1366,
      tooltipHeight: 180,
    });
    expect(nearBottom.placement).toBe("above");
    expect(nearBottom.y - 10 - 180).toBeGreaterThanOrEqual(84 + 12);
    expect(nearBottom.y - 10).toBeLessThanOrEqual(768 - 12);
  });
});
