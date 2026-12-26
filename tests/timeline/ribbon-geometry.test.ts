import { describe, expect, it } from "vitest";

import {
  buildRibbonSubPath,
  computeTrackRibbons,
  DEFAULT_TRACK_HEIGHT,
  evaluateRibbonBandAtX,
  MOBILE_FLAT_SLOT_HEIGHT,
  regimeSlotHeight,
} from "~/app/timeline/_lib/ribbon-geometry";
import {
  layoutSchedule,
  type ScheduleInterval,
} from "~/app/timeline/_lib/schedule-layout";
import {
  loadClassicStackingPreference,
  loadResourceDetailsPreference,
  timelineDisplayStorageKeys,
} from "~/app/timeline/_lib/timeline-display-defaults";
import { railArtworkDimensions } from "~/app/timeline/_lib/timeline-rail-artwork";

describe("flat-first 2D corridor ribbon geometry invariants", () => {
  it("fits every active lane count into allocated trackHeight without overflow", () => {
    for (const trackHeight of [200, 260, 340]) {
      for (const lanes of [1, 2, 3, 5, 8, 10]) {
        const gap = lanes >= 8 ? 4 : 6;
        const padding = 4;
        const slotH = regimeSlotHeight("EVENT", lanes, {
          trackHeight,
          gap,
          padding,
        });
        const totalHeight =
          Math.max(2, lanes) * slotH +
          (Math.max(2, lanes) - 1) * gap +
          padding * 2;
        expect(totalHeight).toBeLessThanOrEqual(trackHeight);
        expect(slotH).toBeGreaterThanOrEqual(14);
      }
    }
  });

  it("keeps Dec 2026 Events completely flat without smearing the Jan 6 7-lane peak backwards", () => {
    // Dec 7-31 (days 0-24): 4 concurrent events ending on or before Jan 1 (day 25)
    // Jan 1-16 (days 25-40): 7 concurrent events peaking on Jan 6 (day 30)
    const items = [
      { key: "pohjola", startRow: 4, endRow: 18, lane: 0 },
      { key: "raid-phantasmoon", startRow: 18, endRow: 24, lane: 0 },
      { key: "recollection", startRow: 0, endRow: 24, lane: 1 },
      { key: "lb7", startRow: 0, endRow: 24, lane: 2 },
      { key: "pre-release", startRow: 0, endRow: 11, lane: 3 },
      { key: "nye-special", startRow: 21, endRow: 24, lane: 3 },
      // Jan 1-16 dense 7-lane cluster
      ...Array.from({ length: 7 }, (_, lane) => ({
        key: `jan-${lane}`,
        startRow: 25,
        endRow: 38,
        lane,
      })),
    ];

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 42,
      dayWidth,
      trackHeight: 260,
    });

    // Every single Dec 2026 event stays 100% flat rectangular with zero bends!
    for (const key of [
      "pohjola",
      "raid-phantasmoon",
      "recollection",
      "lb7",
      "pre-release",
      "nye-special",
    ]) {
      const r = track.ribbonsByKey.get(key)!;
      expect(r.hasTransitions).toBe(false);
      expect(r.headHeight).toBeGreaterThanOrEqual(55);
    }

    // All 7 Jan events also fit flat inside trackHeight with zero overlap!
    expect(track.contentHeight).toBeLessThanOrEqual(260);
    for (let lane = 0; lane < 7; lane += 1) {
      expect(track.ribbonsByKey.get(`jan-${lane}`)?.hasTransitions).toBe(false);
    }
  });

  it("keeps LB7 and Christmas Eve banners at the same tall flat height while Phantasmoon starts smaller flat", () => {
    // LB7 (days 0-11) & Christmas Eve (days 4-18) only overlap each other (2 lanes)
    // Phantasmoon (days 18-25) overlaps a 4-lane New Year cluster on day 25
    const items = [
      { key: "lb7", startRow: 0, endRow: 11, lane: 1 },
      { key: "pohjola", startRow: 4, endRow: 18, lane: 0 },
      { key: "phantasmoon", startRow: 18, endRow: 25, lane: 0 },
      { key: "ny-1", startRow: 25, endRow: 35, lane: 1 },
      { key: "ny-2", startRow: 25, endRow: 35, lane: 2 },
      { key: "ny-3", startRow: 25, endRow: 35, lane: 3 },
    ];

    const track = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items,
      dayCount: 36,
      dayWidth: 64,
      trackHeight: 260,
    });

    const rLb7 = track.ribbonsByKey.get("lb7")!;
    const rPohjola = track.ribbonsByKey.get("pohjola")!;
    const rPhantasmoon = track.ribbonsByKey.get("phantasmoon")!;

    expect(rLb7.hasTransitions).toBe(false);
    expect(rPohjola.hasTransitions).toBe(false);
    expect(rPhantasmoon.hasTransitions).toBe(false);
    expect(rLb7.headHeight).toBe(rPohjola.headHeight);
    expect(rPhantasmoon.headHeight).toBeLessThan(rPohjola.headHeight);
  });

  it("guarantees zero vertical overlap across every pixel even in dense 10-lane peaks", () => {
    const items = [
      { key: "long-0", startRow: 0, endRow: 50, lane: 0 },
      { key: "long-1", startRow: 0, endRow: 50, lane: 1 },
      ...Array.from({ length: 8 }, (_, idx) => ({
        key: `peak-${idx + 2}`,
        startRow: 15,
        endRow: 35,
        lane: idx + 2,
      })),
    ];

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 52,
      dayWidth,
      trackHeight: 240,
    });

    expect(track.contentHeight).toBeLessThanOrEqual(240);

    const ribbons = [...track.ribbonsByKey.values()];
    for (let x = 0; x <= 52 * dayWidth; x += 4) {
      const activeAtX = ribbons
        .filter((r) => x >= r.startX && x <= r.endX)
        .map((r) => ({ key: r.key, band: evaluateRibbonBandAtX(r, x) }))
        .sort((a, b) => a.band.top - b.band.top);
      for (let i = 1; i < activeAtX.length; i += 1) {
        const upper = activeAtX[i - 1]!.band;
        const lower = activeAtX[i]!.band;
        expect(lower.top - upper.bot).toBeGreaterThanOrEqual(track.gap - 0.5);
      }
    }

    const long0 = track.ribbonsByKey.get("long-0")!;
    const sub = buildRibbonSubPath({
      ribbon: long0,
      localLeft: 8,
      localRight: long0.width - 8,
    });
    expect(sub.leftHeight).toBeGreaterThan(0);
  });

  it("falls back to flat rectangular ribbons with zero S-curves on mobile and fits dense lanes within the track height", () => {
    const denseItems = [
      { key: "a", startRow: 0, endRow: 30, lane: 0 },
      ...Array.from({ length: 7 }, (_, idx) => ({
        key: `b-${idx}`,
        startRow: 10,
        endRow: 20,
        lane: idx + 1,
      })),
    ];
    const denseTrack = computeTrackRibbons({
      category: "EVENT",
      items: denseItems,
      dayCount: 31,
      dayWidth: 64,
      flatMode: true,
    });

    expect(denseTrack.necks).toHaveLength(0);
    const maxBandBottom = Math.max(
      ...[...denseTrack.ribbonsByKey.values()].map(
        (ribbon) => ribbon.bboxTop + ribbon.headTop + ribbon.headHeight,
      ),
    );
    expect(maxBandBottom).toBeLessThanOrEqual(DEFAULT_TRACK_HEIGHT);
    expect(denseTrack.ribbonsByKey.get("a")?.headHeight).toBeLessThanOrEqual(
      MOBILE_FLAT_SLOT_HEIGHT,
    );
    expect(denseTrack.ribbonsByKey.get("a")?.hasTransitions).toBe(false);
    expect(denseTrack.ribbonsByKey.get("a")?.shapePath).not.toContain(" C ");

    const sparseTrack = computeTrackRibbons({
      category: "EVENT",
      items: [
        { key: "a", startRow: 0, endRow: 30, lane: 0 },
        { key: "b", startRow: 10, endRow: 20, lane: 1 },
      ],
      dayCount: 31,
      dayWidth: 64,
      flatMode: true,
    });
    expect(sparseTrack.ribbonsByKey.get("a")?.headHeight).toBe(
      MOBILE_FLAT_SLOT_HEIGHT,
    );
  });

  it("keeps Grand Substitute Preparation Aid flat and aligned behind Tamamo Aria without routing to the bottom", () => {
    // Reproduces Oct 7–Nov 6 cluster:
    // - Preparation Aid (days 0–16, lane 0) hands over to Tamamo Aria (days 16–30, lane 0)
    // - Revival event sits in lane 1 (days 2–15)
    // - 4,100 Days 1-day bar sits in lane 2 (day 10)
    // - Dense 4-lane cluster starts on day 16 alongside Tamamo Aria
    const items = [
      { key: "prep-aid", startRow: 0, endRow: 16, lane: 0 },
      { key: "revival", startRow: 2, endRow: 15, lane: 1 },
      { key: "4100-days", startRow: 10, endRow: 10, lane: 2 },
      { key: "tamamo-aria", startRow: 16, endRow: 30, lane: 0 },
      { key: "oct-b1", startRow: 16, endRow: 28, lane: 1 },
      { key: "oct-b2", startRow: 16, endRow: 28, lane: 2 },
      { key: "oct-b3", startRow: 16, endRow: 28, lane: 3 },
    ];

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 32,
      dayWidth,
      trackHeight: 260,
    });

    const prep = track.ribbonsByKey.get("prep-aid")!;
    const tamamo = track.ribbonsByKey.get("tamamo-aria")!;
    expect(prep.hasTransitions).toBe(false);
    expect(tamamo.hasTransitions).toBe(false);
    // Preparation Aid should sit flat in the top corridor aligned behind Tamamo Aria!
    expect(Math.abs(prep.bboxTop - tamamo.bboxTop)).toBeLessThanOrEqual(2);

    // Zero overlaps and zero discontinuous jumps across all pixels
    const ribbons = [...track.ribbonsByKey.values()];
    for (const r of ribbons) {
      for (let i = 1; i < r.segments.length; i += 1) {
        expect(
          Math.abs(r.segments[i]!.top0 - r.segments[i - 1]!.top1),
        ).toBeLessThan(0.5);
        expect(
          Math.abs(r.segments[i]!.bot0 - r.segments[i - 1]!.bot1),
        ).toBeLessThan(0.5);
      }
    }
    for (let x = 0; x <= 32 * dayWidth; x += 4) {
      const active = ribbons
        .filter((r) => x >= r.startX && x <= r.endX)
        .map((r) => evaluateRibbonBandAtX(r, x))
        .sort((a, b) => a.top - b.top);
      for (let i = 1; i < active.length; i += 1) {
        expect(active[i]!.top - active[i - 1]!.bot).toBeGreaterThanOrEqual(
          track.gap - 0.75,
        );
      }
    }
  });

  it("keeps Wings of Lacrimation Pre-Release flat with zero diagonal spikes or overlaps", () => {
    // Reproduces May 28–Jun 15 cluster from screenshot 2
    const items = [
      { key: "wings-pre", startRow: 1, endRow: 19, lane: 0 },
      { key: "trinity", startRow: 0, endRow: 4, lane: 1 },
      { key: "wings-main", startRow: 8, endRow: 24, lane: 1 },
      { key: "3600-days", startRow: 10, endRow: 11, lane: 2 },
      { key: "grand-duel-pre", startRow: 13, endRow: 26, lane: 2 },
      { key: "extra-peak", startRow: 14, endRow: 26, lane: 3 },
    ];

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 28,
      dayWidth,
      trackHeight: 240,
    });

    const wingsPre = track.ribbonsByKey.get("wings-pre")!;
    expect(wingsPre.hasTransitions).toBe(false);

    const ribbons = [...track.ribbonsByKey.values()];
    for (const r of ribbons) {
      for (let i = 1; i < r.segments.length; i += 1) {
        expect(
          Math.abs(r.segments[i]!.top0 - r.segments[i - 1]!.top1),
        ).toBeLessThan(0.5);
        expect(
          Math.abs(r.segments[i]!.bot0 - r.segments[i - 1]!.bot1),
        ).toBeLessThan(0.5);
      }
    }
    for (let x = 0; x <= 28 * dayWidth; x += 4) {
      const active = ribbons
        .filter((r) => x >= r.startX && x <= r.endX)
        .map((r) => evaluateRibbonBandAtX(r, x))
        .sort((a, b) => a.top - b.top);
      for (let i = 1; i < active.length; i += 1) {
        expect(active[i]!.top - active[i - 1]!.bot).toBeGreaterThanOrEqual(
          track.gap - 0.75,
        );
      }
    }
  });

  it("keeps Assassin Weekly Summoning Campaign 1 flat between Trinity Metatronius and Campaign 2", () => {
    const items = [
      { key: "campaign-2", startRow: 0, endRow: 5, lane: 2 },
      { key: "assassin-1", startRow: 4, endRow: 14, lane: 1 },
      { key: "trinity", startRow: 7, endRow: 20, lane: 0 },
      { key: "assassin-2", startRow: 14, endRow: 22, lane: 1 },
    ];

    const track = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items,
      dayCount: 24,
      dayWidth: 64,
      trackHeight: 240,
    });

    expect(track.ribbonsByKey.get("assassin-1")?.hasTransitions).toBe(false);
    expect(track.ribbonsByKey.get("trinity")?.hasTransitions).toBe(false);
  });

  it("keeps short bars flat in >= 20px corridors instead of funneling from tall to narrow", () => {
    // Reproduces FGO Chaldea Satellite Station 2028 funneling down into a ~26px
    // gap when a tall bar starts halfway through its lifetime.
    const items = [
      { key: "top-bar", startRow: 0, endRow: 10, lane: 0 },
      { key: "satellite-station", startRow: 1, endRow: 4, lane: 1 },
      { key: "cbc-pre", startRow: 3, endRow: 12, lane: 2 },
    ];

    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 14,
      dayWidth: 64,
      trackHeight: 260,
    });

    expect(track.ribbonsByKey.get("satellite-station")?.hasTransitions).toBe(
      false,
    );
  });

  it("never overflows below trackHeight when a sparse region transitions into a dense 6-lane anniversary cluster", () => {
    // Reproduces 11th Anniversary cluster: 2 lanes before/after, 4 Paid SQ
    // banners starting/ending together inside a 6-lane peak.
    const items = [
      { key: "pre-left", startRow: 0, endRow: 8, lane: 0 },
      { key: "span-top", startRow: 2, endRow: 24, lane: 1 },
      { key: "post-right", startRow: 10, endRow: 26, lane: 0 },
      { key: "destiny-7", startRow: 6, endRow: 16, lane: 2 },
      { key: "destiny-ex", startRow: 6, endRow: 16, lane: 3 },
      { key: "beast-order", startRow: 6, endRow: 14, lane: 4 },
      { key: "lucky-bag", startRow: 6, endRow: 16, lane: 5 },
    ];

    const trackHeight = 240;
    const track = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items,
      dayCount: 28,
      dayWidth: 64,
      trackHeight,
    });

    expect(track.contentHeight).toBeLessThanOrEqual(trackHeight);
    for (const r of track.ribbonsByKey.values()) {
      expect(r.bboxTop + r.bboxHeight).toBeLessThanOrEqual(trackHeight);
    }
    for (const key of ["destiny-7", "destiny-ex", "beast-order", "lucky-bag"]) {
      expect(track.ribbonsByKey.get(key)?.hasTransitions).toBe(false);
    }
  });

  it("guarantees zero overlaps and zero discontinuous jumps even on adversarial staggered multi-peak layouts", () => {
    // Adversarial multi-cluster staggered overlap schedule designed to stress
    // all 4 placement tiers (full flat, shrink-to-fit flat, S-curve, elastic).
    const items = [
      { key: "span-a", startRow: 0, endRow: 24, lane: 0 },
      { key: "span-b", startRow: 4, endRow: 28, lane: 1 },
      { key: "c1-1", startRow: 0, endRow: 8, lane: 2 },
      { key: "c1-2", startRow: 0, endRow: 8, lane: 3 },
      { key: "c1-3", startRow: 2, endRow: 6, lane: 4 },
      { key: "c2-1", startRow: 10, endRow: 18, lane: 2 },
      { key: "c2-2", startRow: 10, endRow: 18, lane: 3 },
      { key: "c2-3", startRow: 12, endRow: 16, lane: 4 },
      { key: "c2-4", startRow: 12, endRow: 16, lane: 5 },
      { key: "c3-1", startRow: 20, endRow: 30, lane: 2 },
      { key: "c3-2", startRow: 20, endRow: 30, lane: 3 },
      { key: "bridge", startRow: 6, endRow: 22, lane: 6 },
    ];

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "EVENT",
      items,
      dayCount: 32,
      dayWidth,
      trackHeight: 240,
    });

    expect(track.contentHeight).toBeLessThanOrEqual(240);

    const ribbons = [...track.ribbonsByKey.values()];
    for (const r of ribbons) {
      expect(r.bboxTop + r.bboxHeight).toBeLessThanOrEqual(240);
      for (let i = 1; i < r.segments.length; i += 1) {
        expect(
          Math.abs(r.segments[i]!.top0 - r.segments[i - 1]!.top1),
        ).toBeLessThan(0.5);
        expect(
          Math.abs(r.segments[i]!.bot0 - r.segments[i - 1]!.bot1),
        ).toBeLessThan(0.5);
        expect(
          Math.abs(r.segments[i]!.x0 - r.segments[i - 1]!.x1),
        ).toBeLessThan(0.5);
      }
    }

    for (let x = 0; x <= 32 * dayWidth; x += 4) {
      const active = ribbons
        .filter((r) => x >= r.startX && x <= r.endX)
        .map((r) => ({ key: r.key, band: evaluateRibbonBandAtX(r, x) }))
        .sort((a, b) => a.band.top - b.band.top);
      for (let i = 1; i < active.length; i += 1) {
        expect(
          active[i]!.band.top - active[i - 1]!.band.bot,
        ).toBeGreaterThanOrEqual(track.gap - 0.75);
      }
    }
  });
});

describe("exact-timestamp handover packing, classification, and responsive helpers", () => {
  it("shares a lane on exact-timestamp same-day handovers with a clean 6px horizontal split", () => {
    type P = ScheduleInterval & { priority: number };
    const prev: P = {
      key: "dec-event",
      category: "EVENT",
      startsAt: new Date("2026-12-20T04:00:00.000Z"),
      startsAtPrecision: "EXACT",
      endsAt: new Date("2027-01-01T03:59:00.000Z"),
      endsAtPrecision: "EXACT",
      priority: 1,
    };
    const next: P = {
      key: "jan-event",
      category: "EVENT",
      startsAt: new Date("2027-01-01T04:00:00.000Z"),
      startsAtPrecision: "EXACT",
      endsAt: new Date("2027-01-14T03:59:00.000Z"),
      endsAtPrecision: "EXACT",
      priority: 0,
    };
    const layout = layoutSchedule([prev, next], {
      startDay: "2026-12-20",
      endDay: "2027-01-20",
      timeZone: "UTC",
      allowSameDayHandover: true,
      getPriority: (item) => item.priority,
    })[0]!;

    expect(layout.laneCount).toBe(1);
    const track = computeTrackRibbons({
      category: "EVENT",
      items: layout.items,
      dayCount: 32,
      dayWidth: 64,
      trackHeight: 240,
    });
    const rPrev = track.ribbonsByKey.get("dec-event")!;
    const rNext = track.ribbonsByKey.get("jan-event")!;
    expect(rNext.startX - rPrev.endX).toBe(6);
  });

  it("keeps long rotating handover chains in one unbroken bottom-aligned row without title hardcoding", () => {
    // 5 consecutive back-to-back banners (including a midnight-adjacent handover
    // between chain-2 and chain-3) alongside higher-concurrency top banners
    const items = [
      { key: "main-1", startRow: 0, endRow: 10, lane: 0 },
      { key: "peak-a", startRow: 12, endRow: 20, lane: 0 },
      { key: "peak-b", startRow: 12, endRow: 20, lane: 2 },
      { key: "peak-c", startRow: 12, endRow: 20, lane: 3 },
      { key: "chain-1", startRow: 0, endRow: 7, lane: 1 },
      { key: "chain-2", startRow: 7, endRow: 13, lane: 1 },
      { key: "chain-3", startRow: 14, endRow: 21, lane: 1 },
      { key: "chain-4", startRow: 21, endRow: 28, lane: 1 },
      { key: "chain-5", startRow: 28, endRow: 35, lane: 1 },
    ];
    const track = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items,
      dayCount: 36,
      dayWidth: 64,
      trackHeight: 240,
    });
    for (let i = 1; i <= 5; i += 1) {
      const r = track.ribbonsByKey.get(`chain-${i}`)!;
      expect(r.hasTransitions).toBe(false);
      // Every link sits flush along the bottom edge of the track even when a
      // denser 4-lane peak overlaps the middle of the chain
      expect(r.bboxTop + r.bboxHeight).toBeGreaterThanOrEqual(234);
    }
  });

  it("carves a non-overlapping flat corridor instead of overlapping bars in large (>16-item) components", () => {
    // 20-item single transitive component with 1-day overlapping weekly-style
    // banners alongside overlapping upper bars so freeAcrossWholeBar becomes empty.
    const items: Array<{
      key: string;
      startRow: number;
      endRow: number;
      lane: number;
    }> = [];
    for (let i = 0; i < 10; i += 1) {
      const start = i * 6;
      // Overlapping by 1 day on different lanes (no same-day handover split)
      items.push({
        key: `weekly-${i}`,
        startRow: start,
        endRow: start + 6,
        lane: i % 2 === 0 ? 1 : 2,
      });
      items.push({
        key: `event-${i}`,
        startRow: start + 2,
        endRow: start + 8,
        lane: 0,
      });
    }

    const dayWidth = 64;
    const track = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items,
      dayCount: 70,
      dayWidth,
      trackHeight: 240,
    });

    const ribbons = [...track.ribbonsByKey.values()];
    for (let x = 0; x <= 70 * dayWidth; x += 4) {
      const active = ribbons
        .filter((r) => x >= r.startX && x <= r.endX)
        .map((r) => ({ key: r.key, band: evaluateRibbonBandAtX(r, x) }))
        .sort((a, b) => a.band.top - b.band.top);
      for (let i = 1; i < active.length; i += 1) {
        expect(
          active[i]!.band.top - active[i - 1]!.band.bot,
        ).toBeGreaterThanOrEqual(track.gap - 0.75);
      }
    }
  });

  it("keeps Resources expanded by default and scales banner artwork on tall heads", () => {
    const map = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: (i) => [...map.keys()][i] ?? null,
      removeItem: (k) => map.delete(k),
      setItem: (k, v) => {
        map.set(k, v);
      },
    };

    expect(loadResourceDetailsPreference(storage)).toBe(true);
    storage.setItem(timelineDisplayStorageKeys.resourceDetails, "false");
    expect(loadResourceDetailsPreference(storage)).toBe(false);
    storage.setItem(timelineDisplayStorageKeys.resourceDetails, "true");
    expect(loadResourceDetailsPreference(storage)).toBe(true);

    expect(loadClassicStackingPreference(storage)).toBe(false);
    storage.setItem(timelineDisplayStorageKeys.classicStacking, "true");
    expect(loadClassicStackingPreference(storage)).toBe(true);
    storage.setItem(timelineDisplayStorageKeys.classicStacking, "false");
    expect(loadClassicStackingPreference(storage)).toBe(false);

    // Wide tall event expands logo to full uncropped 456:134 aspect ratio (no fade)
    expect(railArtworkDimensions(700, 64)).toEqual({
      width: 218,
      height: 64,
      scaled: false,
    });
    // Narrower event scales down proportionally retaining aspect ratio (conditional fade)
    expect(railArtworkDimensions(260, 52)).toEqual({
      width: 143,
      height: 42,
      scaled: true,
    });
    // Compact laptop bar still displays scaled uncropped logo (>= 16px tall, no fade)
    expect(railArtworkDimensions(500, 22)).toEqual({
      width: 75,
      height: 22,
      scaled: false,
    });
    // Mobile 3-day bar scales down retaining aspect ratio (conditional fade)
    expect(railArtworkDimensions(172, 40)).toEqual({
      width: 94,
      height: 28,
      scaled: true,
    });
    // Too narrow or too short hides logo cleanly
    expect(railArtworkDimensions(119, 52)).toBeNull();
    expect(railArtworkDimensions(500, 14)).toBeNull();
  });

  it("positions ribbons using fractional day start/end offsets with clean handover separation", () => {
    const layout = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items: [
        {
          key: "week-1",
          startRow: 0,
          endRow: 7,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 0,
        },
        {
          key: "week-2",
          startRow: 7,
          endRow: 14,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 0,
        },
        {
          key: "short-point",
          startRow: 2,
          endRow: 2,
          startDayFraction: 0.95,
          endDayFraction: 0.95,
          lane: 1,
        },
      ],
      dayCount: 20,
      dayWidth: 56,
      trackHeight: 240,
    });

    const w1 = layout.ribbonsByKey.get("week-1")!;
    const w2 = layout.ribbonsByKey.get("week-2")!;
    const shortPoint = layout.ribbonsByKey.get("short-point")!;

    expect(w1.startX).toBe(Math.round(0.67 * 56) + 3);
    expect(w2.startX - w1.endX).toBe(6);
    expect(w1.bboxTop).toBe(w2.bboxTop);
    expect(shortPoint.width).toBeGreaterThanOrEqual(12);
    expect(shortPoint.endX).toBeLessThanOrEqual(3 * 56 - 3);
  });

  it("relieves cramped flat bars and closes narrow vertical gaps above bottom-chain neighbours", () => {
    const layout = computeTrackRibbons({
      category: "SUMMONING_CAMPAIGN",
      items: [
        {
          key: "w0",
          startRow: 0,
          endRow: 7,
          startDayFraction: 0.71,
          endDayFraction: 0.71,
          lane: 1,
        },
        {
          key: "w1",
          startRow: 7,
          endRow: 14,
          startDayFraction: 0.71,
          endDayFraction: 0.71,
          lane: 1,
        },
        {
          key: "caster2",
          startRow: 14,
          endRow: 21,
          startDayFraction: 0.71,
          endDayFraction: 0.67,
          lane: 1,
        },
        {
          key: "foreigner",
          startRow: 21,
          endRow: 28,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 1,
        },
        {
          key: "berserker1",
          startRow: 28,
          endRow: 35,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 1,
        },
        {
          key: "spring_new",
          startRow: 12,
          endRow: 26,
          startDayFraction: 0.71,
          endDayFraction: 0.67,
          lane: 0,
        },
        {
          key: "gudaguda",
          startRow: 16,
          endRow: 37,
          startDayFraction: 0.71,
          endDayFraction: 0.67,
          lane: 2,
        },
        {
          key: "evoc11",
          startRow: 18,
          endRow: 27,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 3,
        },
        {
          key: "31m_dl",
          startRow: 23,
          endRow: 37,
          startDayFraction: 0.67,
          endDayFraction: 0.67,
          lane: 4,
        },
      ],
      dayCount: 45,
      dayWidth: 64,
      trackHeight: 240,
    });

    const caster2 = layout.ribbonsByKey.get("caster2")!;
    const foreigner = layout.ribbonsByKey.get("foreigner")!;
    const evoc11 = layout.ribbonsByKey.get("evoc11")!;
    const gudaguda = layout.ribbonsByKey.get("gudaguda")!;

    expect(foreigner.bboxTop).toBe(caster2.bboxTop);
    expect(foreigner.bboxTop - (evoc11.bboxTop + evoc11.bboxHeight)).toBe(6);
    expect(evoc11.bboxHeight).toBeGreaterThanOrEqual(30);
    expect(evoc11.bboxTop - (gudaguda.bboxTop + gudaguda.bboxHeight)).toBe(6);
  });

  it("supports compact landscape flatSlotHeight and gap in flatMode", () => {
    const layout = computeTrackRibbons({
      category: "EVENT",
      items: [
        { key: "e0", startRow: 0, endRow: 5, lane: 0 },
        { key: "e1", startRow: 0, endRow: 5, lane: 1 },
        { key: "e2", startRow: 0, endRow: 5, lane: 2 },
        { key: "e3", startRow: 0, endRow: 5, lane: 3 },
      ],
      dayCount: 10,
      dayWidth: 64,
      flatMode: true,
      flatSlotHeight: 30,
      gap: 4,
    });

    expect(layout.contentHeight).toBe(140);
    expect(layout.ribbonsByKey.get("e0")?.headHeight).toBe(30);
    expect(layout.ribbonsByKey.get("e1")?.bboxTop).toBe(38);
    expect(layout.ribbonsByKey.get("e3")?.bboxTop).toBe(106);
  });
});
