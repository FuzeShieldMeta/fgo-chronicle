import { describe, expect, it } from "vitest";
import {
  fitServantThumbnailGrid,
  fitServantThumbnails,
  fitStackedServantGrid,
} from "~/shared/featured-servants";

describe("rail thumbnail fitting", () => {
  it("reserves the overflow count and hides portraits when the title needs the space", () => {
    const space = { count: 8, size: 28, gap: 4, overflowWidth: 28 };
    expect(fitServantThumbnails({ ...space, freeWidth: 124 })).toBe(3);
    expect(fitServantThumbnails({ ...space, freeWidth: 123 })).toBe(2);
    expect(fitServantThumbnails({ ...space, freeWidth: 59 })).toBe(0);
    expect(fitServantThumbnails({ ...space, freeWidth: 60 })).toBe(1);
    expect(fitServantThumbnails({ ...space, count: 1, freeWidth: 28 })).toBe(1);
    expect(fitServantThumbnails({ ...space, freeWidth: -10 })).toBe(0);
    expect(
      fitServantThumbnails({ ...space, count: 20, size: 40, freeWidth: 1000 }),
    ).toBe(20);
    expect(
      fitServantThumbnails({ ...space, count: 20, size: 40, freeWidth: 400 }),
    ).toBe(8);
  });

  it("caps icon size on tall rails, preserves clarity, and stacks into multiple rows before overflowing", () => {
    const base = {
      minSize: 12,
      claritySize: 28,
      maxSize: 40,
      gap: 4,
      overflowWidth: 28,
    };
    // Tall 1-lane rail with wide space: caps at maxSize (40px) in a single row.
    expect(
      fitServantThumbnailGrid({
        ...base,
        count: 2,
        freeWidth: 300,
        availableHeight: 136,
      }),
    ).toEqual({ count: 2, size: 40, columns: 2, rows: 1, width: 84 });

    // Tall 2-lane rail with narrow space: stacks 5 servants into 2 clear 30px rows instead of shrinking to 28px or hiding.
    expect(
      fitServantThumbnailGrid({
        ...base,
        count: 5,
        freeWidth: 150,
        availableHeight: 64,
      }),
    ).toEqual({ count: 5, size: 30, columns: 3, rows: 2, width: 98 });

    // Large weekly-class roster on a 2-lane rail: keeps 2 clear 30px rows + overflow rather than shrinking to 4 tiny 13px rows.
    expect(
      fitServantThumbnailGrid({
        ...base,
        count: 23,
        freeWidth: 139,
        availableHeight: 64,
      }),
    ).toEqual({ count: 7, size: 30, columns: 4, rows: 2, width: 132 });

    // Dense rail shorter than claritySize still fits icons cleanly at the rail's height.
    expect(
      fitServantThumbnailGrid({
        ...base,
        count: 4,
        freeWidth: 200,
        availableHeight: 16,
      }),
    ).toEqual({ count: 4, size: 16, columns: 4, rows: 1, width: 76 });

    // Below minimum height hides all icons.
    expect(
      fitServantThumbnailGrid({
        ...base,
        count: 4,
        freeWidth: 200,
        availableHeight: 11,
      }).count,
    ).toBe(0);
  });

  it("fits tall stacked servant grids with a hard icon cap, strict row flooring, and square overflow tile", () => {
    const base = {
      maxSize: 40,
      minSize: 12,
      gap: 6,
    };

    // CBC 2027 (23 servants) on a tall wide bar: all 23 fit cleanly across 2 rows with zero overflow.
    expect(
      fitStackedServantGrid({
        ...base,
        count: 23,
        innerWidth: 560,
        availableGridHeight: 96,
      }),
    ).toEqual({
      visibleCount: 23,
      overflowCount: 0,
      columns: 12,
      rows: 2,
      size: 40,
      width: 546,
    });

    // Oversized 120-servant GSSR on a 180px tall bar: caps at 40px, floors rows strictly, reserves final slot for +N.
    expect(
      fitStackedServantGrid({
        ...base,
        count: 120,
        innerWidth: 400,
        availableGridHeight: 134,
      }),
    ).toEqual({
      visibleCount: 23,
      overflowCount: 97,
      columns: 8,
      rows: 3,
      size: 40,
      width: 362,
    });

    // Never allows a partially clipped second row (availGridH = 74 < 86 -> 1 row only).
    expect(
      fitStackedServantGrid({
        ...base,
        count: 20,
        innerWidth: 300,
        availableGridHeight: 74,
      }),
    ).toEqual({
      visibleCount: 5,
      overflowCount: 15,
      columns: 6,
      rows: 1,
      size: 40,
      width: 270,
    });

    // Right at 76px bar threshold (availGridH = 30): scales down to 30px so 1 row fits without clipping.
    expect(
      fitStackedServantGrid({
        ...base,
        count: 4,
        innerWidth: 300,
        availableGridHeight: 30,
      }),
    ).toEqual({
      visibleCount: 4,
      overflowCount: 0,
      columns: 4,
      rows: 1,
      size: 30,
      width: 138,
    });

    // Narrow 2-day tall bar (innerWidth = 86): fits 2 columns of 40px icons instead of 1.
    expect(
      fitStackedServantGrid({
        ...base,
        count: 135,
        innerWidth: 86,
        availableGridHeight: 140,
      }),
    ).toEqual({
      visibleCount: 5,
      overflowCount: 130,
      columns: 2,
      rows: 3,
      size: 40,
      width: 86,
    });

    // Narrow 1-day tall bar (innerWidth = 24): scales icons down to 24px so portraits still render instead of a blank box.
    expect(
      fitStackedServantGrid({
        ...base,
        count: 135,
        innerWidth: 24,
        availableGridHeight: 140,
      }),
    ).toEqual({
      visibleCount: 3,
      overflowCount: 132,
      columns: 1,
      rows: 4,
      size: 24,
      width: 24,
    });
  });
});
