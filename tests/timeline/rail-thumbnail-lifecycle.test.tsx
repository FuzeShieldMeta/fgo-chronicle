// @vitest-environment jsdom
import { useRef } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RailServantThumbnails } from "~/app/timeline/_components/rail-servant-thumbnails";

let height: number;
let intersect: IntersectionObserverCallback;
const observe = vi.fn();
const resizeDisconnect = vi.fn();
const intersectionDisconnect = vi.fn();
const unobserve = vi.fn();
const servants = [1, 2, 3, 4].map((id) => ({
  id,
  name: `Servant ${id}`,
  rarity: 5,
}));

function Rail() {
  const trackRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  return (
    <div className="timeline-scroll">
      <div className="timeline-rail" data-testid="rail">
        <span ref={trackRef} data-testid="track">
          <span ref={titleRef} data-testid="title">
            Campaign
          </span>
          <RailServantThumbnails
            servants={servants}
            trackRef={trackRef}
            titleRef={titleRef}
          />
        </span>
      </div>
    </div>
  );
}

beforeEach(() => {
  height = 44;
  observe.mockClear();
  resizeDisconnect.mockClear();
  intersectionDisconnect.mockClear();
  unobserve.mockClear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observe;
      disconnect = resizeDisconnect;
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = callback;
      }
      observe = observe;
      unobserve = unobserve;
      disconnect = intersectionDisconnect;
    },
  );
  // jsdom does not lay out elements: these fixtures test React lifecycle and
  // observer behaviour, not whether the production CSS fits a real viewport.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    () => height,
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title")
        return new DOMRect(6, 0, 160, height);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 1000 : 1200,
        height,
      );
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setVisible(isIntersecting: boolean) {
  act(() =>
    intersect(
      [
        {
          target: screen.getByTestId("rail"),
          isIntersecting,
          boundingClientRect: new DOMRect(0, 0, 800, height),
          intersectionRatio: isIntersecting ? 1 : 0,
          intersectionRect: new DOMRect(),
          rootBounds: new DOMRect(0, 0, 500, height),
          time: 0,
        },
      ],
      {} as IntersectionObserver,
    ),
  );
}

it.each([
  { trackHeight: 68, size: 40 },
  { trackHeight: 44, size: 40 },
  { trackHeight: 32, size: 28 },
  { trackHeight: 16, size: 12 },
])(
  "mounts rail-height-sized single-row portraits only after the $trackHeight px rail becomes visible",
  ({ trackHeight, size }) => {
    height = trackHeight;
    const page = render(<Rail />);
    const track = screen.getByTestId("track");
    const measure = vi.spyOn(track, "getBoundingClientRect");
    expect(page.container.querySelector(".timeline-rail-servants")).toBeNull();
    setVisible(false);
    expect(measure).not.toHaveBeenCalled();
    setVisible(true);
    const slots = page.container.querySelectorAll(
      ".timeline-rail-servant-slot",
    );
    expect(slots).toHaveLength(4);
    for (const slot of slots) {
      expect((slot as HTMLElement).hidden).toBe(false);
      expect((slot.firstElementChild as HTMLElement).style.width).toBe(
        `${size}px`,
      );
    }
    expect(observe).toHaveBeenCalledWith(track);
    page.unmount();
    expect(unobserve).toHaveBeenCalledTimes(1);
    expect(resizeDisconnect).toHaveBeenCalledTimes(1);
    expect(intersectionDisconnect).toHaveBeenCalledTimes(1);
  },
);

it("reduces visible portrait count with an overflow indicator on narrow rails without double stacking or shrinking", () => {
  height = 68;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title")
        return new DOMRect(6, 0, 160, height);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 1000 : 296,
        height,
      );
    },
  );
  const page = render(<Rail />);
  setVisible(true);
  const strip = page.container.querySelector<HTMLElement>(
    ".timeline-rail-servants",
  )!;
  const slots = page.container.querySelectorAll<HTMLElement>(
    ".timeline-rail-servant-slot",
  );
  expect(strip.dataset.rows).toBeUndefined();
  expect(slots).toHaveLength(2);
  for (const slot of slots) {
    expect(slot.hidden).toBe(false);
    expect((slot.firstElementChild as HTMLElement).style.width).toBe("40px");
  }
  expect(
    page.container.querySelector(".timeline-rail-servants-more")?.textContent,
  ).toBe("+2");
});

it("keeps rail-height portrait sizing consistent on phone-width viewports", () => {
  height = 44;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title")
        return new DOMRect(6, 0, 160, height);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 390 : 800,
        height,
      );
    },
  );
  const page = render(<Rail />);
  setVisible(true);
  const slots = page.container.querySelectorAll<HTMLElement>(
    ".timeline-rail-servant-slot",
  );
  expect(slots).toHaveLength(4);
  for (const slot of slots) {
    expect(slot.hidden).toBe(false);
    expect((slot.firstElementChild as HTMLElement).style.width).toBe("40px");
  }
});

it("keeps mounted portrait nodes when the track shrinks below its padded minimum", () => {
  const page = render(<Rail />);
  setVisible(true);
  const strip = page.container.querySelector<HTMLElement>(
    ".timeline-rail-servants",
  )!;
  const firstPortrait = strip.firstElementChild;
  height = 15;
  setVisible(true);
  expect(strip.hidden).toBe(true);
  expect(strip.firstElementChild).toBe(firstPortrait);
  height = 44;
  setVisible(true);
  expect(strip.hidden).toBe(false);
  expect(strip.firstElementChild).toBe(firstPortrait);
});

it("does not mount portraits when the track starts below its padded minimum", () => {
  height = 15;
  const page = render(<Rail />);
  setVisible(true);
  expect(page.container.querySelector(".timeline-rail-servants")).toBeNull();
});

it("switches to stacked uniform portrait grid on tall bars (>= 76px), caps icons at 40px, and renders square +N overflow tile", () => {
  height = 180;
  const manyServants = Array.from({ length: 120 }, (_, i) => ({
    id: i + 1,
    name: `Servant ${i + 1}`,
    rarity: 5,
  }));
  const onStackedGridChange = vi.fn();

  function TallRail() {
    const trackRef = useRef<HTMLSpanElement>(null);
    const titleRef = useRef<HTMLSpanElement>(null);
    return (
      <div className="timeline-scroll">
        <div className="timeline-rail" data-testid="rail">
          <span ref={trackRef} data-testid="track">
            <span ref={titleRef} data-testid="title">
              Lucky Bag GSSR
            </span>
            <RailServantThumbnails
              servants={manyServants}
              trackRef={trackRef}
              titleRef={titleRef}
              onStackedGridChange={onStackedGridChange}
            />
          </span>
        </div>
      </div>
    );
  }

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title") return new DOMRect(0, 0, 140, 16);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 1000 : 434,
        height,
      );
    },
  );

  const page = render(<TallRail />);
  setVisible(true);

  expect(onStackedGridChange).toHaveBeenCalledWith(true);
  const grid = page.container.querySelector<HTMLElement>(
    ".timeline-rail-servants",
  )!;
  expect(grid.dataset.layout).toBe("grid");
  const slots = page.container.querySelectorAll<HTMLElement>(
    ".timeline-rail-servant-slot",
  );
  // innerWidth = 434 - 28 - 6 = 400 -> 8 cols; availGridH = 180 - 20 - 16 - 10 = 134 -> 3 rows; capacity = 24 -> 23 portraits + 1 tile
  expect(slots).toHaveLength(23);
  for (const slot of slots) {
    expect(slot.hidden).toBe(false);
    expect((slot.firstElementChild as HTMLElement).style.width).toBe("40px");
    expect((slot.firstElementChild as HTMLElement).style.height).toBe("40px");
  }
  const more = page.container.querySelector<HTMLElement>(
    ".timeline-rail-servants-more",
  )!;
  expect(more.textContent).toBe("+97");
  expect(more.style.width).toBe("40px");
  expect(more.style.height).toBe("40px");
});

it("shows +N overflow in single-line mode when a long title leaves room for the counter but not a full portrait", () => {
  height = 60;
  const seventySeven = Array.from({ length: 77 }, (_, i) => ({
    id: i + 1,
    name: `Servant ${i + 1}`,
    rarity: 5,
  }));

  function LongTitleRail() {
    const trackRef = useRef<HTMLSpanElement>(null);
    const titleRef = useRef<HTMLSpanElement>(null);
    return (
      <div className="timeline-scroll">
        <div className="timeline-rail" data-testid="rail">
          <span ref={trackRef} data-testid="track">
            <span ref={titleRef} data-testid="title">
              Grand Duel Lancer and Extra No Storm Pod Campaign
            </span>
            <RailServantThumbnails
              servants={seventySeven}
              trackRef={trackRef}
              titleRef={titleRef}
            />
          </span>
        </div>
      </div>
    );
  }

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title") return new DOMRect(0, 0, 350, 18);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 1000 : 422,
        height,
      );
    },
  );

  const page = render(<LongTitleRail />);
  setVisible(true);

  expect(
    page.container.querySelectorAll(".timeline-rail-servant-slot"),
  ).toHaveLength(0);
  expect(
    page.container.querySelector(".timeline-rail-servants-more")?.textContent,
  ).toBe("+77");
});

it("reports stacked grid row count for single-row tall bars and 0 for single-line bars", () => {
  height = 68;
  const onRows = vi.fn();

  function TrackedRail() {
    const trackRef = useRef<HTMLSpanElement>(null);
    const titleRef = useRef<HTMLSpanElement>(null);
    return (
      <div className="timeline-scroll">
        <div className="timeline-rail" data-testid="rail">
          <span ref={trackRef} data-testid="track">
            <span ref={titleRef} data-testid="title">
              Campaign
            </span>
            <RailServantThumbnails
              servants={servants}
              trackRef={trackRef}
              titleRef={titleRef}
              onStackedGridRowCountChange={onRows}
            />
          </span>
        </div>
      </div>
    );
  }

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "title") return new DOMRect(6, 0, 160, 18);
      return new DOMRect(
        0,
        0,
        this.classList.contains("timeline-scroll") ? 1000 : 356,
        height,
      );
    },
  );

  const singleLine = render(<TrackedRail />);
  setVisible(true);
  expect(onRows).toHaveBeenLastCalledWith(0);
  singleLine.unmount();

  height = 120;
  onRows.mockClear();
  render(<TrackedRail />);
  setVisible(true);
  expect(onRows).toHaveBeenLastCalledWith(1);
});
