import { describe, expect, it } from "vitest";

import {
  allocatePresetPulls,
  automaticFragmentConversion,
  calculateAvailablePulls,
  calculateRemainingPulls,
  calculateSummonCost,
  forecastPullBudget,
  formatMultiSingleBreakdown,
  parseSummonSpendInput,
  remainingQuartzForTargetPulls,
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";

describe("calculateSummonCost", () => {
  it("prices a Saint Quartz multi and includes its bonus result", () => {
    expect(
      calculateSummonCost({
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }),
    ).toEqual({
      quartzSpent: 30,
      ticketsSpent: 0,
      fragmentsConverted: 0,
      quartzFromFragments: 0,
      paidSummons: 10,
      bonusSummons: 1,
      totalResults: 11,
      endingBonusCount: 0,
    });
  });

  it("prices Quartz singles and Summon Tickets separately", () => {
    expect(
      calculateSummonCost({
        multis: 0,
        quartzSingles: 2,
        tickets: 3,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }),
    ).toMatchObject({
      quartzSpent: 6,
      ticketsSpent: 3,
      paidSummons: 5,
      bonusSummons: 0,
      totalResults: 5,
      endingBonusCount: 5,
    });
  });

  it("shares the ten-single bonus between tickets and Quartz singles", () => {
    expect(
      calculateSummonCost({
        multis: 0,
        quartzSingles: 4,
        tickets: 6,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }),
    ).toMatchObject({
      paidSummons: 10,
      bonusSummons: 1,
      totalResults: 11,
      endingBonusCount: 0,
    });
  });

  it("calculates the single bonus from the entered summons", () => {
    expect(
      calculateSummonCost({
        multis: 0,
        quartzSingles: 10,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }),
    ).toMatchObject({
      paidSummons: 10,
      bonusSummons: 1,
      totalResults: 11,
    });
  });

  it("uses existing single-summon bonus progress", () => {
    expect(
      calculateSummonCost({
        multis: 0,
        quartzSingles: 1,
        tickets: 1,
        fragmentsConverted: 0,
        startingBonusCount: 8,
      }),
    ).toMatchObject({
      paidSummons: 2,
      bonusSummons: 1,
      totalResults: 3,
      endingBonusCount: 0,
    });
  });

  it("converts each group of seven fragments into one Quartz", () => {
    expect(
      calculateSummonCost({
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 21,
        startingBonusCount: 0,
      }),
    ).toMatchObject({
      quartzSpent: 30,
      fragmentsConverted: 21,
      quartzFromFragments: 3,
    });
  });
});

describe("automaticFragmentConversion", () => {
  it("converts only enough complete fragment groups to cover Quartz", () => {
    expect(
      automaticFragmentConversion({
        quartzCost: 30,
        quartzAvailable: 26,
        fragmentsAvailable: 588,
      }),
    ).toBe(28);
  });

  it("caps conversion at the available complete fragment groups", () => {
    expect(
      automaticFragmentConversion({
        quartzCost: 30,
        quartzAvailable: 0,
        fragmentsAvailable: 20,
      }),
    ).toBe(14);
  });
});

describe("parseSummonSpendInput", () => {
  const valid = {
    multis: 1,
    quartzSingles: 0,
    tickets: 0,
    fragmentsConverted: 0,
    startingBonusCount: 0,
  };

  it("rejects negative, fractional, and unsafe counts", () => {
    expect(parseSummonSpendInput({ ...valid, multis: -1 })).toBeNull();
    expect(parseSummonSpendInput({ ...valid, tickets: 0.5 })).toBeNull();
    expect(
      parseSummonSpendInput({
        ...valid,
        quartzSingles: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).toBeNull();
  });

  it("rejects invalid fragment conversion and bonus progress", () => {
    expect(
      parseSummonSpendInput({ ...valid, fragmentsConverted: 8 }),
    ).toBeNull();
    expect(
      parseSummonSpendInput({ ...valid, startingBonusCount: 10 }),
    ).toBeNull();
  });
});

describe("forecastPullBudget, standardSsrOdds and calculateAvailablePulls", () => {
  it("converts fragments, quartz and tickets into multi+single pull budgets and clamps negatives", () => {
    expect(forecastPullBudget(30, 0, 0)).toEqual({
      total: 11,
      multis: 1,
      singles: 0,
    });
    expect(forecastPullBudget(29, 2, 7)).toEqual({
      total: 13,
      multis: 1,
      singles: 2,
    });
    expect(forecastPullBudget(-30, -5, -14)).toEqual({
      total: 0,
      multis: 0,
      singles: 0,
    });
    expect(forecastPullBudget(-188, 98, 0)).toEqual({
      total: 38,
      multis: 3,
      singles: 5,
    });
  });

  it("calculates remaining pulls consistently across in-budget, currency-deficit, and shortfall plans", () => {
    expect(
      calculateRemainingPulls({
        availablePulls: 368,
        plannedPulls: 330,
        after: { quartz: -188, tickets: 98, fragments: 0 },
      }),
    ).toBe(38);
    expect(
      calculateRemainingPulls({
        availablePulls: 200,
        plannedPulls: 330,
        after: { quartz: -400, tickets: 0, fragments: 0 },
      }),
    ).toBe(-130);
    expect(
      calculateRemainingPulls({
        availablePulls: 100,
        plannedPulls: 33,
        after: { quartz: 180, tickets: 1, fragments: 0 },
      }),
    ).toBe(67);
  });

  it("evaluates standardSsrOdds at zero, sub-pity, and pity-capped thresholds", () => {
    expect(standardSsrOdds(0)).toBe(0);
    expect(standardSsrOdds(-10)).toBe(0);
    expect(standardSsrOdds(summonPityThreshold)).toBe(1);
    expect(standardSsrOdds(summonPityThreshold + 50)).toBe(1);
    expect(standardSsrOdds(11)).toBeCloseTo(1 - Math.pow(1 - 0.008, 11), 10);
  });

  it("calculates available pulls with startingBonusCount and default optional counts", () => {
    expect(
      calculateAvailablePulls({
        quartz: 30,
        startingBonusCount: 0,
      }),
    ).toEqual({ multis: 1, singles: 0, total: 11 });
    expect(
      calculateAvailablePulls({
        quartz: 29,
        fragments: 14,
        tickets: 1,
        startingBonusCount: 9,
      }),
    ).toEqual({ multis: 1, singles: 1, total: 13 });
    expect(
      calculateAvailablePulls({
        quartz: -10,
        fragments: -7,
        tickets: -2,
        startingBonusCount: 0,
      }),
    ).toEqual({ multis: 0, singles: 0, total: 0 });
  });

  it("throws RangeError when summon math exceeds Number.MAX_SAFE_INTEGER", () => {
    expect(() =>
      calculateSummonCost({
        multis: Number.MAX_SAFE_INTEGER,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }),
    ).toThrow(RangeError);
  });

  it("formats multi and single breakdowns without zero units", () => {
    expect(formatMultiSingleBreakdown(1, 0)).toBe("1 multi");
    expect(formatMultiSingleBreakdown(2, 0)).toBe("2 multis");
    expect(formatMultiSingleBreakdown(0, 1)).toBe("1 single");
    expect(formatMultiSingleBreakdown(0, 4)).toBe("4 singles");
    expect(formatMultiSingleBreakdown(2, 4)).toBe("2 multis, 4 singles");
    expect(formatMultiSingleBreakdown(1, 1)).toBe("1 multi, 1 single");
    expect(formatMultiSingleBreakdown(0, 0)).toBe("0 pulls");
  });
  it("clamps negative available fragments to zero in automaticFragmentConversion", () => {
    expect(
      automaticFragmentConversion({
        quartzCost: 30,
        quartzAvailable: 0,
        fragmentsAvailable: -14,
      }),
    ).toBe(0);
  });

  it("computes exact SQ needed for pity with zero excess across boundary cases", () => {
    const cases = [
      { quartz: 0, tickets: 0, fragments: 0, expected: 900 },
      { quartz: 29, tickets: 0, fragments: 0, expected: 871 },
      { quartz: 15, tickets: 5, fragments: 0, expected: 870 },
      { quartz: 0, tickets: 9, fragments: 0, expected: 873 },
      { quartz: 897, tickets: 0, fragments: 0, expected: 3 },
      { quartz: 899, tickets: 0, fragments: 0, expected: 1 },
      { quartz: 900, tickets: 0, fragments: 0, expected: 0 },
      { quartz: 896, tickets: 0, fragments: 21, expected: 1 },
    ];

    for (const c of cases) {
      const needed = remainingQuartzForTargetPulls(c);
      expect(needed).toBe(c.expected);
      expect(
        forecastPullBudget(c.quartz + needed, c.tickets, c.fragments).total,
      ).toBeGreaterThanOrEqual(summonPityThreshold);
      if (needed > 0) {
        expect(
          forecastPullBudget(c.quartz + needed - 1, c.tickets, c.fragments)
            .total,
        ).toBeLessThan(summonPityThreshold);
      }
    }
  });
});

describe("allocatePresetPulls", () => {
  it("spends available tickets first with 10+1 bonus math before allocating Quartz", () => {
    // 97 tickets => 106 results (7/10 bonus), leaving 224 pulls => 20 multis (220) + 3 singles (4 with bonus)
    const allocation = allocatePresetPulls({
      targetPulls: 330,
      availableTickets: 97,
      startingBonusCount: 0,
    });
    expect(allocation).toEqual({ multis: 20, quartzSingles: 3, tickets: 97 });
    expect(
      calculateSummonCost({
        ...allocation,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }).totalResults,
    ).toBe(330);
  });

  it("caps ticket spend when available tickets exceed the target pull count", () => {
    const allocation = allocatePresetPulls({
      targetPulls: 87,
      availableTickets: 120,
      startingBonusCount: 0,
    });
    expect(allocation).toEqual({ multis: 0, quartzSingles: 0, tickets: 80 });
    expect(
      calculateSummonCost({
        ...allocation,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }).totalResults,
    ).toBe(88);
  });

  it("allocates Quartz only when available tickets are zero or negative", () => {
    expect(
      allocatePresetPulls({ targetPulls: 87, availableTickets: 0 }),
    ).toEqual({ multis: 8, quartzSingles: 0, tickets: 0 });
    expect(
      allocatePresetPulls({ targetPulls: 173, availableTickets: 0 }),
    ).toEqual({ multis: 15, quartzSingles: 8, tickets: 0 });
    expect(
      allocatePresetPulls({ targetPulls: 330, availableTickets: -5 }),
    ).toEqual({ multis: 30, quartzSingles: 0, tickets: 0 });
  });

  it("accounts for startingBonusCount and partial pity targets", () => {
    const allocation = allocatePresetPulls({
      targetPulls: 30,
      availableTickets: 5,
      startingBonusCount: 7,
    });
    expect(allocation).toEqual({ multis: 2, quartzSingles: 2, tickets: 5 });
    expect(
      calculateSummonCost({
        ...allocation,
        fragmentsConverted: 0,
        startingBonusCount: 7,
      }).totalResults,
    ).toBe(30);
    expect(
      allocatePresetPulls({ targetPulls: 0, availableTickets: 20 }),
    ).toEqual({ multis: 0, quartzSingles: 0, tickets: 0 });
  });
});
