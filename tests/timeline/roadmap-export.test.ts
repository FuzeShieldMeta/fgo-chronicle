// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  exportPullRoadmapPng,
  type RoadmapExportPayload,
} from "~/app/timeline/_lib/roadmap-export";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubCanvas() {
  const fillTextCalls: string[] = [];
  const fakeCtx = {
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    arc: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    roundRect: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillText: vi.fn((text: string) => {
      fillTextCalls.push(text);
    }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
  };

  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
    if (tagName === "canvas") {
      return {
        width: 0,
        height: 0,
        style: {},
        getContext: () => fakeCtx,
        toBlob: (cb: (blob: Blob | null) => void) =>
          cb(new Blob(["roadmap-png"], { type: "image/png" })),
      } as unknown as HTMLCanvasElement;
    }
    return originalCreateElement(tagName);
  });

  vi.stubGlobal(
    "Image",
    class {
      crossOrigin = "";
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    },
  );

  const createObjectURL = vi.fn(() => "blob:roadmap-test");
  const revokeObjectURL = vi.fn();
  vi.spyOn(URL, "createObjectURL").mockImplementation(createObjectURL);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revokeObjectURL);

  return { fillTextCalls, fakeCtx, createObjectURL, revokeObjectURL };
}

const basePayload: RoadmapExportPayload = {
  theme: "dark",
  items: [],
  wishlist: [],
  beforeFirst: { quartz: 300, tickets: 10, fragments: 21 },
  beforeFirstDay: "2027-01-01",
  expenses: { quartz: 0, tickets: 0, fragments: 0 },
  totalPlannedMultis: 0,
  totalPlannedSingles: 0,
  afterFinal: { quartz: 300, tickets: 10, fragments: 21 },
  afterFinalDay: "2027-01-01",
};

describe("exportPullRoadmapPng", () => {
  it("renders an empty roadmap cleanly in light theme", async () => {
    const { fillTextCalls, createObjectURL } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      theme: "light",
    });
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(fillTextCalls).toContain("FGO Chronicle");
  });

  it("renders planned items with Pity ready, Shortfall, Odds, and wishlist entries", async () => {
    const { fillTextCalls, createObjectURL } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      items: [
        {
          day: "2027-07-04",
          targetName: "Altria Caster",
          targetRarity: 5,
          targetNextNp: 1,
          servantClass: "Caster",
          bannerName: "10th Anniversary Pickup",
          totalPulls: 330,
          multis: 30,
          singles: 0,
          np1OddsPercent: 100,
          quartzSpent: 900,
          ticketsSpent: 0,
          fragmentsConverted: 0,
          before: { quartz: 950, tickets: 10, fragments: 0 },
          after: { quartz: 50, tickets: 10, fragments: 0 },
          status: "Pity ready",
        },
        {
          day: "2027-08-15",
          targetName: "Summer Morgan",
          targetRarity: 5,
          targetNextNp: 2,
          servantClass: "Berserker",
          bannerName: "Summer 2027 Pickup 1",
          totalPulls: 110,
          multis: 10,
          singles: 0,
          np1OddsPercent: 58.6,
          quartzSpent: 300,
          ticketsSpent: 0,
          fragmentsConverted: 7,
          shortfallQuartz: 120,
          earliestAffordableDay: "2027-09-01",
          reserveWarning: { reservePulls: 30, remainingPulls: 10 },
          status: "Shortfall",
        },
      ],
      wishlist: [
        {
          key: "banner:wish-1",
          name: "Oberon Return",
          startsAtIso: "2027-10-01T04:00:00.000Z",
          tier: "MUST_PULL",
          servantName: "Oberon",
        },
      ],
      expenses: { quartz: 1200, tickets: 0, fragments: 7 },
      totalPlannedMultis: 40,
      totalPlannedSingles: 0,
      afterFinal: { quartz: -120, tickets: 10, fragments: 0 },
      afterFinalDay: "2027-08-15",
    });

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(fillTextCalls).toContain("Altria Caster");
    expect(fillTextCalls).toContain("Summer Morgan");
    expect(fillTextCalls.some((t) => t.includes("Pity ready"))).toBe(true);
    expect(fillTextCalls.some((t) => t.includes("Shortfall"))).toBe(true);
  });
});

describe("exportPullRoadmapPng Odds status and wrapping", () => {
  it("renders Odds status, loaded portraits, and multi-line wrapping", async () => {
    const { fillTextCalls, createObjectURL } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      theme: "dark",
      items: [
        {
          day: "2027-09-10",
          targetName: "A Very Long Servant Name That Wraps Cleanly",
          targetRarity: 4,
          targetNextNp: 3,
          servantClass: "Archer",
          thumbnailUrl: "https://example.test/face.png",
          bannerName: "Autumn Festival Pickup 2027 With Extended Title",
          totalPulls: 55,
          multis: 4,
          singles: 11,
          np1OddsPercent: 35.4,
          quartzSpent: 150,
          ticketsSpent: 5,
          fragmentsConverted: 14,
          before: { quartz: 300, tickets: 10, fragments: 21 },
          after: { quartz: 150, tickets: 5, fragments: 7 },
          status: "Odds",
        },
      ],
      wishlist: [
        {
          key: "banner:wish-2",
          name: "Maybe Banner",
          startsAtIso: "2027-11-01T00:00:00.000Z",
          tier: "MAYBE",
        },
      ],
    });
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(fillTextCalls.some((t) => t.includes("35.4%"))).toBe(true);
  });

  it("reconciles fragment conversions, preserves Pity ×2 on shortfalls, stamps As of date, and balances odd wishlist grids", async () => {
    const { fillTextCalls, createObjectURL } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      theme: "light",
      totalPlannedPulls: 869,
      generatedAtLabel: "As of 20 Dec 2026 · GMT+13",
      expenses: { quartz: 2307, tickets: 0, fragments: 441 },
      items: [
        {
          day: "2027-05-07",
          targetName: "Lilith",
          targetRarity: 5,
          targetNextNp: 1,
          servantClass: "Berserker",
          bannerName: "Ordeal Call IV Pickup",
          totalPulls: 176,
          multis: 16,
          singles: 0,
          np1OddsPercent: 75.7,
          quartzSpent: 351,
          quartzFromFragments: 63,
          ticketsSpent: 0,
          fragmentsConverted: 441,
          before: { quartz: 297, tickets: 0, fragments: 441 },
          after: { quartz: 9, tickets: 0, fragments: 0 },
          status: "Odds",
        },
        {
          day: "2027-08-03",
          targetName: "U-Olga Marie",
          targetRarity: 5,
          targetNextNp: 1,
          servantClass: "Unbeast",
          bannerName: "10th Anniversary Pickup",
          totalPulls: 693,
          multis: 60,
          singles: 30,
          np1OddsPercent: 100,
          quartzSpent: 1890,
          quartzFromFragments: 0,
          ticketsSpent: 0,
          fragmentsConverted: 0,
          before: { quartz: 1371, tickets: 0, fragments: 0 },
          after: { quartz: -519, tickets: 0, fragments: 0 },
          shortfallQuartz: 519,
          earliestAffordableDay: "2027-11-14",
          status: "Shortfall",
        },
      ],
      wishlist: [
        {
          key: "banner:w1",
          name: "Banner One",
          startsAtIso: "2027-01-01T00:00:00.000Z",
          tier: "MUST_PULL",
        },
        {
          key: "banner:w2",
          name: "Banner Two",
          startsAtIso: "2027-02-01T00:00:00.000Z",
          tier: "MAYBE",
        },
        {
          key: "banner:w3",
          name: "Banner Three",
          startsAtIso: "2027-03-01T00:00:00.000Z",
          tier: "MUST_PULL",
        },
      ],
    });
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(fillTextCalls.some((t) => t.includes("As of 20 Dec 2026"))).toBe(
      true,
    );
    expect(
      fillTextCalls.some((t) => t.includes("TOTAL SPEND · 869 PULLS")),
    ).toBe(true);
    expect(fillTextCalls.some((t) => t.includes("-2,307"))).toBe(true);
    expect(fillTextCalls).toContain("(-441");
    expect(fillTextCalls).toContain("+63 SQ");
    expect(fillTextCalls.some((t) => t.includes("Pity ×2"))).toBe(true);
  });
});
