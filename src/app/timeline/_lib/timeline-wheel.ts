type WheelScrollState = {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  isZoomGesture: boolean;
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
  scrollTop?: number;
  scrollHeight?: number;
  clientHeight?: number;
};

const wheelLinePixels = 40;

function canScroll(value: number, maximum: number, delta: number) {
  return delta < 0 ? value > 0 : value < maximum;
}

function normaliseWheelDelta(
  value: number,
  deltaMode: number,
  pageSize: number,
) {
  if (deltaMode === 1) return value * wheelLinePixels;
  if (deltaMode === 2) return value * Math.max(wheelLinePixels, pageSize * 0.8);
  return value;
}

export function horizontalWheelDelta({
  deltaX,
  deltaY,
  deltaMode = 0,
  isZoomGesture,
  scrollLeft,
  scrollWidth,
  clientWidth,
  scrollTop = 0,
  scrollHeight = 0,
  clientHeight = 0,
}: WheelScrollState) {
  if (isZoomGesture || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY)) {
    return 0;
  }

  const normalisedY = normaliseWheelDelta(deltaY, deltaMode, clientWidth);
  const maximumVerticalScroll = Math.max(0, scrollHeight - clientHeight);
  if (
    maximumVerticalScroll > 1 &&
    canScroll(scrollTop, maximumVerticalScroll, normalisedY)
  ) {
    return 0;
  }

  const maximumHorizontalScroll = Math.max(0, scrollWidth - clientWidth);
  return canScroll(scrollLeft, maximumHorizontalScroll, normalisedY)
    ? normalisedY
    : 0;
}
