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
    expect(fillTextCalls.some((t) => t.startsWith("START ·"))).toBe(true);
    expect(fillTextCalls.some((t) => t.startsWith("AFTER FINAL ·"))).toBe(true);
  });

  it("renders planned items with 100% NP1 (Pity), explicit shortfalls, countdowns, and Paid SQ wishlist badges", async () => {
    const { fillTextCalls, createObjectURL } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      referenceDay: "2027-06-04",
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
          ticketsSpent: 1,
          fragmentsConverted: 7,
          before: { quartz: 180, tickets: 0, fragments: 7 },
          after: { quartz: -120, tickets: -1, fragments: 0 },
          shortfallQuartz: 120,
          shortfallTickets: 1,
          earliestAffordableDay: "2027-09-01",
          reserveWarning: { reservePulls: 30, remainingPulls: 10 },
          status: "Shortfall",
        },
      ],
      wishlist: [
        {
          key: "banner:wish-1",
          name: "New Year 2027 Lucky Bag",
          startsAtIso: "2027-07-01T04:00:00.000Z",
          tier: "MUST_PULL",
          servantName: "Oberon",
          isPaid: true,
          paidSqCost: 15,
        },
      ],
      expenses: { quartz: 1200, tickets: 1, fragments: 7 },
      totalPlannedMultis: 40,
      totalPlannedSingles: 0,
      afterFinal: { quartz: -120, tickets: -1, fragments: 0 },
      afterFinalDay: "2027-08-15",
    });

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(fillTextCalls).toContain("Altria Caster");
    expect(fillTextCalls).toContain("Summer Morgan");
    expect(fillTextCalls).toContain("330 pulls (30m)");
    expect(fillTextCalls).toContain("100% NP1 (Pity)");
    expect(fillTextCalls).toContain("In 30d");
    expect(fillTextCalls).toContain("Shortfall (-120 SQ, -1 ticket)");
    expect(fillTextCalls).toContain("· Affordable Sep 1, 2027");
    expect(fillTextCalls).toContain("15 Paid SQ");
    expect(fillTextCalls).toContain("Jul 1, 2027 · In 27d");
    // Ensure all minus signs in PNG text remain ASCII '-'
    expect(fillTextCalls.every((t) => !t.includes("−"))).toBe(true);
  });

  it("groups same-day sessions with #1/#2 indices and renders explicit ticket-only shortfalls", async () => {
    const { fillTextCalls } = stubCanvas();
    await exportPullRoadmapPng({
      ...basePayload,
      theme: "light",
      items: [
        {
          day: "2027-03-31",
          targetName: "Izumo-no-Okuni",
          targetRarity: 5,
          targetNextNp: 1,
          servantClass: "Caster",
          bannerName: "Caster Weekly Summoning Campaign",
          totalPulls: 33,
          multis: 3,
          singles: 0,
          np1OddsPercent: 23.3,
          quartzSpent: 90,
          ticketsSpent: 0,
          fragmentsConverted: 0,
          before: { quartz: 200, tickets: 5, fragments: 0 },
          after: { quartz: 110, tickets: 5, fragments: 0 },
          status: "Odds",
        },
        {
          day: "2027-03-31",
          targetName: "Izumo-no-Okuni",
          targetRarity: 5,
          targetNextNp: 2,
          servantClass: "Caster",
          bannerName: "Caster Weekly Summoning Campaign",
          totalPulls: 11,
          multis: 0,
          singles: 10,
          np1OddsPercent: 8.4,
          quartzSpent: 0,
          ticketsSpent: 10,
          fragmentsConverted: 0,
          before: { quartz: 110, tickets: 5, fragments: 0 },
          after: { quartz: 110, tickets: -5, fragments: 0 },
          shortfallTickets: 5,
          earliestAffordableDay: "2027-04-10",
          status: "Shortfall",
        },
      ],
    });

    expect(fillTextCalls).toContain("#1");
    expect(fillTextCalls).toContain("#2");
    expect(fillTextCalls).toContain("Same day");
    expect(fillTextCalls).toContain("Shortfall (-5 tickets)");
    expect(fillTextCalls).toContain("! -5");
  });

  it("aligns all 3px spine segments and dots on one centre axis with flush separator bounds", async () => {
    const { fakeCtx } = stubCanvas();
    const makeItem = (day: string, name: string) => ({
      day,
      targetName: name,
      targetRarity: 5,
      targetNextNp: 1,
      servantClass: "Caster",
      bannerName: `${name} Pickup`,
      totalPulls: 33,
      multis: 3,
      singles: 0,
      np1OddsPercent: 23.3,
      quartzSpent: 90,
      ticketsSpent: 0,
      fragmentsConverted: 0,
      before: { quartz: 300, tickets: 10, fragments: 0 },
      after: { quartz: 210, tickets: 10, fragments: 0 },
      status: "Odds" as const,
    });

    await exportPullRoadmapPng({
      ...basePayload,
      theme: "light",
      items: [
        makeItem("2027-01-28", "First Servant"),
        makeItem("2027-03-11", "Middle Servant"),
        makeItem("2027-05-07", "Final Servant"),
      ],
    });

    const spineBars = fakeCtx.fillRect.mock.calls
      .filter((call) => call[2] === 3)
      .map((call) => ({
        x: call[0] as number,
        y: call[1] as number,
        w: call[2] as number,
        h: call[3] as number,
      }));
    expect(spineBars).toHaveLength(3);

    const spineCenter = spineBars[0]!.x + spineBars[0]!.w / 2;
    for (const bar of spineBars) {
      expect(bar.x + bar.w / 2).toBe(spineCenter);
    }

    // Every item dot (r=4) and gap dot (r=3) must share the exact spineCentre axis
    const dotCalls = fakeCtx.arc.mock.calls.filter(
      (call) => call[2] === 4 || call[2] === 3,
    );
    expect(dotCalls.length).toBeGreaterThanOrEqual(5);
    for (const call of dotCalls) {
      expect(call[0]).toBe(spineCenter);
    }

    const itemDots = fakeCtx.arc.mock.calls
      .filter((call) => call[2] === 4)
      .map((call) => call[1] as number);
    expect(itemDots).toHaveLength(3);

    // First item starts at its dot centre (no top stem)
    expect(spineBars[0]!.y).toBe(itemDots[0]);
    // Middle and final items have a top stem above their dot centre
    expect(spineBars[1]!.y).toBeLessThan(itemDots[1]!);
    expect(spineBars[2]!.y).toBeLessThan(itemDots[2]!);
    // Middle item reaches the separator cleanly (28px gap row separates bar[0] bottom and bar[1] top)
    expect(spineBars[1]!.y - (spineBars[0]!.y + spineBars[0]!.h)).toBe(28);
    expect(spineBars[2]!.y - (spineBars[1]!.y + spineBars[1]!.h)).toBe(28);
    // Final item ends 12px above the bottom divider (content bottom), shorter than a full-row stem
    expect(spineBars[2]!.h).toBeLessThan(spineBars[1]!.h);
  });

  it("renders single-item reserve warning, Today/Ended countdowns, and full-bleed loaded portraits", async () => {
    const { fillTextCalls, fakeCtx } = stubCanvas();
    vi.stubGlobal(
      "Image",
      class {
        crossOrigin = "";
        naturalWidth = 128;
        naturalHeight = 128;
        width = 128;
        height = 128;
        onerror: (() => void) | null = null;
        onload: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );

    await exportPullRoadmapPng({
      ...basePayload,
      theme: "light",
      referenceDay: "2027-07-04",
      items: [
        {
          day: "2027-07-04",
          targetName: "Voyager",
          targetRarity: 5,
          targetNextNp: 1,
          servantClass: "Foreigner",
          thumbnailUrl: "https://example.test/voyager.png",
          bannerName: "Foreigner Weekly Summoning Campaign",
          totalPulls: 33,
          multis: 3,
          singles: 0,
          np1OddsPercent: 23.3,
          quartzSpent: 90,
          ticketsSpent: 0,
          fragmentsConverted: 0,
          before: { quartz: 120, tickets: 10, fragments: 147 },
          after: { quartz: 30, tickets: 10, fragments: 147 },
          reserveWarning: { reservePulls: 30, remainingPulls: 20 },
          status: "Odds",
        },
      ],
      wishlist: [
        {
          key: "banner:past",
          name: "Past Banner",
          startsAtIso: "2027-06-01T00:00:00.000Z",
          tier: "MAYBE",
        },
      ],
    });

    const spineBars = fakeCtx.fillRect.mock.calls.filter((c) => c[2] === 3);
    const itemDots = fakeCtx.arc.mock.calls.filter((c) => c[2] === 4);
    expect(spineBars).toHaveLength(1);
    expect(itemDots).toHaveLength(1);
    // Single-item export starts at its dot centre with no top stem
    expect(spineBars[0]![1]).toBe(itemDots[0]![1]);
    expect(fillTextCalls).toContain("Today");
    expect(fillTextCalls).toContain("Below 30-pull reserve");
    expect(fillTextCalls).toContain("· 20 pulls left");
    expect(fillTextCalls).toContain("Jun 1, 2027 · Ended");
    // Loaded portrait draws full-bleed at 64x64 with clip()
    expect(fakeCtx.clip).toHaveBeenCalled();
    expect(
      fakeCtx.drawImage.mock.calls.some((c) => c[7] === 64 && c[8] === 64),
    ).toBe(true);
  });
});

describe("exportPullRoadmapPng Odds status and wrapping", () => {
  it("renders Odds status, loaded portraits, and concise gap metrics", async () => {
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
    expect(fillTextCalls).toContain("55 pulls (4m+11s)");
    expect(fillTextCalls).toContain("~35.4% NP3");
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
    expect(fillTextCalls).toContain("Pity ×2");
    expect(fillTextCalls.some((t) => t.startsWith("+88d · +"))).toBe(true);
  });
});
