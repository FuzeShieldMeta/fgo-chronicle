import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { buildIncomeLedger } from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";
import { computeTrackRibbons } from "~/app/timeline/_lib/ribbon-geometry";
import {
  calendarDays,
  layoutSchedule,
  type ScheduleInterval,
} from "~/app/timeline/_lib/schedule-layout";
import {
  calculateSummonCost,
  forecastPullBudget,
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import { calculateSummonProbabilities } from "~/app/timeline/_lib/summon-probability";

describe("Tier 1 fast-check property suites", () => {
  it("schedule-layout: no two items in the same lane overlap and every visible item gets exactly one lane", () => {
    const startDay = "2027-01-01";
    const endDay = "2027-02-28";
    const maxOffset = 58;

    const intervalArb = fc
      .tuple(
        fc.integer({ min: 0, max: maxOffset }),
        fc.integer({ min: 0, max: 14 }),
      )
      .map(([offset, span]) => {
        const start = new Date(Date.UTC(2027, 0, 1 + offset));
        const end = new Date(
          Date.UTC(2027, 0, 1 + Math.min(maxOffset, offset + span)),
        );
        return {
          key: `item-${offset}-${span}`,
          category: "EVENT" as const,
          startsAt: start,
          startsAtPrecision: "DATE_ONLY" as const,
          endsAt: end,
          endsAtPrecision: "DATE_ONLY" as const,
        };
      });

    fc.assert(
      fc.property(fc.array(intervalArb, { maxLength: 18 }), (rawIntervals) => {
        const uniqueIntervals: ScheduleInterval[] = rawIntervals.map(
          (item, index) => ({ ...item, key: `ev-${index}` }),
        );
        const result = layoutSchedule(uniqueIntervals, {
          startDay,
          endDay,
          timeZone: "UTC",
          allowSameDayHandover: false,
        });
        const placed =
          result.find((entry) => entry.category === "EVENT")?.items ?? [];
        expect(placed).toHaveLength(uniqueIntervals.length);

        const byLane = new Map<number, typeof placed>();
        for (const item of placed) {
          expect(item.lane).toBeGreaterThanOrEqual(0);
          const list = byLane.get(item.lane) ?? [];
          list.push(item);
          byLane.set(item.lane, list);
        }
        for (const laneItems of byLane.values()) {
          const sorted = [...laneItems].sort(
            (a, b) => a.startRow - b.startRow || a.endRow - b.endRow,
          );
          for (let i = 1; i < sorted.length; i += 1) {
            expect(sorted[i]!.startRow).toBeGreaterThan(sorted[i - 1]!.endRow);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("income-ledger: daily balance conservation holds and produces zero NaN balances", () => {
    const days = calendarDays("2027-01-01", "2027-01-10");
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 70 }),
        fc.array(
          fc.record({
            dayIndex: fc.integer({ min: 0, max: days.length - 1 }),
            amount: fc.integer({ min: 0, max: 100 }),
          }),
          { maxLength: 10 },
        ),
        (startSq, startTickets, startFragments, rewards) => {
          const profile = createDefaultPlayerForecastProfile(days[0]!);
          profile.snapshot.balances.SAINT_QUARTZ = startSq;
          profile.snapshot.balances.SUMMON_TICKET = startTickets;
          profile.snapshot.balances.SAINT_QUARTZ_FRAGMENT = startFragments;
          profile.includeMonthlyManaPrismTickets = false;
          profile.includeWeeklyMasterMissions = false;

          const contributions = rewards.map((r, index) => ({
            id: `reward-${index}`,
            itemType: "SAINT_QUARTZ" as const,
            amount: r.amount,
            expectedAt: new Date(`${days[r.dayIndex]!}T04:00:00.000Z`),
            nature: "DETERMINISTIC" as const,
            eligibility: null,
            storyWarId: null,
            storyReleaseAt: null,
            defaultIncluded: true,
            reviewedAt: null,
            rewardSource: {
              id: `source-${index}`,
              name: `Source ${index}`,
              type: "LOGIN_BONUS" as const,
              status: "OFFICIAL" as const,
              evidenceUrl: "https://example.test",
              event: null,
            },
          }));

          const cells = buildIncomeLedger(
            days,
            contributions,
            profile,
            "UTC",
            createRewardPreferences(),
            undefined,
            [],
          );

          // Day 0 is the snapshot date; income accrues on days 1..N-1.
          // Verify balance conservation (closing === opening + delta) and finite numbers on every emitted cell.
          let expectedSq = startSq;
          for (let i = 1; i < days.length; i += 1) {
            const day = days[i]!;
            const dayIncome = rewards
              .filter((r) => r.dayIndex === i)
              .reduce((sum, r) => sum + r.amount, 0);
            const sqCell = cells.get(`${day}:SAINT_QUARTZ`);
            if (dayIncome > 0) {
              expect(sqCell).toBeDefined();
              expect(sqCell!.delta).toBeGreaterThanOrEqual(dayIncome);
            }
            if (sqCell) {
              expect(sqCell.closingBalance).not.toBeNull();
              expect(Number.isFinite(sqCell.closingBalance)).toBe(true);
              expect(sqCell.closingBalance).toBe(expectedSq + sqCell.delta);
              expectedSq = sqCell.closingBalance!;
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("summon-cost: non-negative monotonicity and 7 fragments = 1 SQ conservation", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 700 }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 50 }),
        fc.integer({ min: 0, max: 70 }),
        (sq, tickets, frags, addSq, addTickets, addFrags) => {
          const base = forecastPullBudget(sq, tickets, frags);
          const more = forecastPullBudget(
            sq + addSq,
            tickets + addTickets,
            frags + addFrags,
          );
          expect(base.total).toBeGreaterThanOrEqual(0);
          expect(more.total).toBeGreaterThanOrEqual(base.total);

          // 7 fragments === 1 Saint Quartz
          expect(forecastPullBudget(sq, tickets, frags + 7)).toEqual(
            forecastPullBudget(sq + 1, tickets, frags),
          );

          const cost = calculateSummonCost({
            multis: Math.floor(addSq / 30),
            quartzSingles: 0,
            tickets: addTickets,
            fragmentsConverted: Math.floor(addFrags / 7) * 7,
            startingBonusCount: 0,
          });
          expect(cost.quartzFromFragments * 7).toBe(cost.fragmentsConverted);
          expect(cost.totalResults).toBe(cost.paidSummons + cost.bonusSummons);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("summon-probability: probabilities stay in [0, 1], are monotonic, and hit 1 at >= 330 rolls", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 20 }),
        fc.constantFrom<number | null>(null, 25),
        (rollsA, delta, guaranteedAfter) => {
          const rollsB = rollsA + delta;
          const a = calculateSummonProbabilities({
            rate: 0.008,
            summonResults: rollsA,
            startingCopies: 0,
            startingGuaranteedCount: 0,
            guaranteedAfter,
          });
          const b = calculateSummonProbabilities({
            rate: 0.008,
            summonResults: rollsB,
            startingCopies: 0,
            startingGuaranteedCount: 0,
            guaranteedAfter,
          });
          for (const key of [
            "NP1",
            "NP2",
            "NP3",
            "NP4",
            "NP5",
            "NP6",
          ] as const) {
            expect(a.atLeast[key]).toBeGreaterThanOrEqual(-1e-12);
            expect(a.atLeast[key]).toBeLessThanOrEqual(1 + 1e-12);
            expect(b.atLeast[key]).toBeGreaterThanOrEqual(
              a.atLeast[key] - 1e-12,
            );
          }
          expect(standardSsrOdds(summonPityThreshold + delta)).toBe(1);
        },
      ),
      { numRuns: 200 },
    );
    expect(
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: summonPityThreshold,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: summonPityThreshold,
      }).atLeast.NP1,
    ).toBeCloseTo(1, 10);
  });

  it("ribbon-geometry: produces finite non-negative coordinates across arbitrary intervals and viewport widths", () => {
    const startDay = "2027-01-01";
    const endDay = "2027-02-15";
    const dayCount = calendarDays(startDay, endDay).length;

    fc.assert(
      fc.property(
        fc.integer({ min: 24, max: 80 }),
        fc.integer({ min: 120, max: 320 }),
        fc.array(
          fc.tuple(
            fc.integer({ min: 0, max: dayCount - 1 }),
            fc.integer({ min: 0, max: 12 }),
          ),
          { maxLength: 10 },
        ),
        (dayWidth, trackHeight, specs) => {
          const intervals: ScheduleInterval[] = specs.map(([s, d], idx) => ({
            key: `r-${idx}`,
            category: "EVENT",
            startsAt: new Date(Date.UTC(2027, 0, 1 + s)),
            startsAtPrecision: "DATE_ONLY",
            endsAt: new Date(
              Date.UTC(2027, 0, 1 + Math.min(dayCount - 1, s + d)),
            ),
            endsAtPrecision: "DATE_ONLY",
          }));
          const laid =
            layoutSchedule(intervals, {
              startDay,
              endDay,
              timeZone: "UTC",
            }).find((c) => c.category === "EVENT")?.items ?? [];

          const ribbons = computeTrackRibbons({
            category: "EVENT",
            items: laid,
            dayCount,
            dayWidth,
            horizontalInset: 4,
            trackHeight,
          });
          expect(Number.isFinite(ribbons.contentHeight)).toBe(true);
          expect(ribbons.contentHeight).toBeGreaterThanOrEqual(0);
          for (const g of ribbons.ribbonsByKey.values()) {
            expect(Number.isFinite(g.startX)).toBe(true);
            expect(Number.isFinite(g.endX)).toBe(true);
            expect(Number.isFinite(g.width)).toBe(true);
            expect(Number.isFinite(g.bboxTop)).toBe(true);
            expect(Number.isFinite(g.bboxHeight)).toBe(true);
            expect(g.width).toBeGreaterThanOrEqual(0);
            expect(g.bboxHeight).toBeGreaterThanOrEqual(0);
            expect(g.shapePath).not.toContain("NaN");
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
