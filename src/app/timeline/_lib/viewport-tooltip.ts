import { timelineLayout } from "./timeline-layout-config";

type ViewportTooltipInput = {
  anchorX: number;
  anchorY: number;
  safeTop: number;
  viewportHeight: number;
  viewportWidth: number;
  tooltipHeight?: number;
  tooltipWidth?: number;
};

const TOOLTIP_MAX_WIDTH = timelineLayout.tooltipMaxWidth;
const VIEWPORT_GUTTER = timelineLayout.tooltipViewportGutter;
const TOOLTIP_OFFSET = 10;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function positionViewportTooltip({
  anchorX,
  anchorY,
  safeTop,
  viewportHeight,
  viewportWidth,
  tooltipHeight = 0,
  tooltipWidth,
}: ViewportTooltipInput) {
  const availableWidth = Math.max(0, viewportWidth - VIEWPORT_GUTTER * 2);
  const measuredWidth =
    tooltipWidth !== undefined && tooltipWidth > 0
      ? Math.min(tooltipWidth, availableWidth)
      : Math.min(TOOLTIP_MAX_WIDTH, availableWidth);
  const halfWidth = measuredWidth / 2;
  const minimumX = VIEWPORT_GUTTER + halfWidth;
  const maximumX = viewportWidth - VIEWPORT_GUTTER - halfWidth;
  const x =
    maximumX < minimumX
      ? viewportWidth / 2
      : clamp(anchorX, minimumX, maximumX);

  const topLimit = safeTop + VIEWPORT_GUTTER;
  const bottomLimit = Math.max(topLimit, viewportHeight - VIEWPORT_GUTTER);
  const clampedAnchorY = clamp(
    anchorY,
    safeTop,
    Math.max(safeTop, viewportHeight - VIEWPORT_GUTTER * 2),
  );

  const spaceAbove = clampedAnchorY - TOOLTIP_OFFSET - topLimit;
  const spaceBelow = bottomLimit - (clampedAnchorY + TOOLTIP_OFFSET);

  let placement: "above" | "below";
  if (tooltipHeight > 0) {
    const fitsBelow = spaceBelow >= tooltipHeight;
    const fitsAbove = spaceAbove >= tooltipHeight;
    if (fitsAbove && !fitsBelow) {
      placement = "above";
    } else if (fitsBelow && !fitsAbove) {
      placement = "below";
    } else if (fitsAbove && fitsBelow) {
      placement = clampedAnchorY > viewportHeight / 2 ? "above" : "below";
    } else {
      placement = spaceAbove >= spaceBelow ? "above" : "below";
    }
  } else {
    placement = clampedAnchorY > viewportHeight / 2 ? "above" : "below";
  }

  let y = clampedAnchorY;
  if (tooltipHeight > 0) {
    if (placement === "below") {
      const minY = topLimit - TOOLTIP_OFFSET;
      const maxY = Math.max(minY, bottomLimit - tooltipHeight - TOOLTIP_OFFSET);
      y = clamp(clampedAnchorY, minY, maxY);
    } else {
      const minY = topLimit + tooltipHeight + TOOLTIP_OFFSET;
      const maxY = Math.max(minY, bottomLimit + TOOLTIP_OFFSET);
      y = clamp(clampedAnchorY, minY, maxY);
    }
  }

  return {
    x,
    y,
    placement,
  };
}
