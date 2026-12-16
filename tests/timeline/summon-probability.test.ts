import { describe, expect, it } from "vitest";

import {
  calculateSummonProbabilities,
  findMinimumSummonPlan,
  formatSummonProbability,
  summonResultsForPlan,
} from "~/app/timeline/_lib/summon-probability";

describe("calculateSummonProbabilities", () => {
  it.each([
    [11, 0.0846, 0.0034],
    [33, 0.2328, 0.0287],
    [110, 0.5867, 0.22],
  ])(
    "matches fixed 0.8%% reference probabilities after %i results",
    (summonResults, np1, np2) => {
      const result = calculateSummonProbabilities({
        rate: 0.008,
        summonResults,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: null,
      });

      expect(result.atLeast.NP1).toBeCloseTo(np1, 3);
      expect(result.atLeast.NP2).toBeCloseTo(np2, 3);
    },
  );

  it("keeps levels at or below the current NP level certain", () => {
    const result = calculateSummonProbabilities({
      rate: 0.008,
      summonResults: 0,
      startingCopies: 4,
      startingGuaranteedCount: 0,
      guaranteedAfter: 330,
    });

    expect(result.atLeast).toMatchObject({
      NP1: 1,
      NP2: 1,
      NP3: 1,
      NP4: 1,
      NP5: 0,
      NP6: 0,
    });
  });

  it("treats NP6 as six total copies", () => {
    const result = calculateSummonProbabilities({
      rate: 1,
      summonResults: 1,
      startingCopies: 5,
      startingGuaranteedCount: 0,
      guaranteedAfter: null,
    });

    expect(result.atLeast.NP5).toBe(1);
    expect(result.atLeast.NP6).toBe(1);
  });

  it("guarantees the next result after 329 consecutive misses", () => {
    const result = calculateSummonProbabilities({
      rate: 0.008,
      summonResults: 1,
      startingCopies: 0,
      startingGuaranteedCount: 329,
      guaranteedAfter: 330,
    });

    expect(result.atLeast.NP1).toBe(1);
  });

  it("resets the counter after a target copy", () => {
    const result = calculateSummonProbabilities({
      rate: 1,
      summonResults: 2,
      startingCopies: 0,
      startingGuaranteedCount: 329,
      guaranteedAfter: 330,
    });

    expect(result.atLeast.NP2).toBe(1);
  });

  it("applies repeatable guarantees across a large plan", () => {
    const result = calculateSummonProbabilities({
      rate: Number.MIN_VALUE,
      summonResults: 660,
      startingCopies: 0,
      startingGuaranteedCount: 0,
      guaranteedAfter: 330,
    });

    expect(result.atLeast.NP2).toBe(1);
  });
});

describe("formatSummonProbability", () => {
  it("distinguishes small non-zero probabilities from zero", () => {
    expect(formatSummonProbability(0)).toBe("0.00%");
    expect(formatSummonProbability(0.00001)).toBe("<0.01%");
    expect(formatSummonProbability(0.08456)).toBe("8.46%");
  });

  it("clamps harmless floating-point drift at the probability limits", () => {
    expect(formatSummonProbability(1 + 1e-13)).toBe("100.00%");
    expect(formatSummonProbability(-1e-13)).toBe("0.00%");
    expect(() => formatSummonProbability(1.001)).toThrow(
      "The probability must be from 0 through 1.",
    );
  });
});

describe("summonResultsForPlan", () => {
  it("includes multi and ten-single bonus summons", () => {
    expect(summonResultsForPlan({ multis: 1, singles: 10 })).toBe(22);
  });
});

describe("findMinimumSummonPlan", () => {
  it.each([
    [0.5, 80, 8, 0],
    [0.8, 183, 18, 3],
    [0.9, 261, 26, 1],
    [0.95, 300, 30, 0],
    [0.99, 300, 30, 0],
  ])(
    "finds the smallest paid plan for an NP1 probability of %f",
    (desiredProbability, paidSummons, multis, singles) => {
      const result = findMinimumSummonPlan({
        rate: 0.008,
        target: 1,
        desiredProbability,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: 330,
        maximumPaidSummons: 300,
      });

      expect(result).toMatchObject({ paidSummons, multis, singles });
      expect(result?.probability).toBeGreaterThanOrEqual(desiredProbability);
      expect(result?.previousProbability).toBeLessThan(desiredProbability);
    },
  );

  it("finds a later NP target from the player's current NP level", () => {
    const result = findMinimumSummonPlan({
      rate: 0.008,
      target: 6,
      desiredProbability: 0.5,
      startingCopies: 4,
      startingGuaranteedCount: 0,
      guaranteedAfter: 330,
      maximumPaidSummons: 600,
    });

    expect(result).not.toBeNull();
    expect(result?.probability).toBeGreaterThanOrEqual(0.5);
    expect(result?.previousProbability).toBeLessThan(0.5);
  });

  it("uses a custom rate without pity", () => {
    const result = findMinimumSummonPlan({
      rate: 0.021,
      target: 1,
      desiredProbability: 0.8,
      startingCopies: 0,
      startingGuaranteedCount: 0,
      guaranteedAfter: null,
      maximumPaidSummons: 200,
    });

    expect(result).not.toBeNull();
    expect(result?.probability).toBeGreaterThanOrEqual(0.8);
  });

  it("returns null when the configured search range cannot meet the target", () => {
    expect(
      findMinimumSummonPlan({
        rate: 0.008,
        target: 6,
        desiredProbability: 0.99,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: null,
        maximumPaidSummons: 9,
      }),
    ).toBeNull();
  });

  it("accounts for startingBonusCount consistently with forward summon probabilities", () => {
    const inverse = findMinimumSummonPlan({
      rate: 0.008,
      target: 1,
      desiredProbability: 0.5,
      startingCopies: 0,
      startingGuaranteedCount: 0,
      guaranteedAfter: 330,
      maximumPaidSummons: 1_800,
      startingBonusCount: 9,
    });
    expect(inverse).not.toBeNull();
    const forwardResults =
      summonResultsForPlan({
        multis: inverse!.multis,
        singles: inverse!.singles + 9,
      }) - 9;
    expect(inverse!.summonResults).toBe(forwardResults);
    const forwardOdds = calculateSummonProbabilities({
      rate: 0.008,
      summonResults: forwardResults,
      startingCopies: 0,
      startingGuaranteedCount: 0,
      guaranteedAfter: 330,
    }).atLeast.NP1;
    expect(forwardOdds).toBeGreaterThanOrEqual(0.5);
  });
});

describe("summon-probability validation and edge cases", () => {
  it("rejects out-of-range summonResultsForPlan and probability inputs", () => {
    expect(() => summonResultsForPlan({ multis: -1, singles: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      summonResultsForPlan({ multis: Number.MAX_SAFE_INTEGER, singles: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0,
        summonResults: 1,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: -1,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: 1,
        startingCopies: 6,
        startingGuaranteedCount: 0,
        guaranteedAfter: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: 1,
        startingCopies: 0,
        startingGuaranteedCount: -1,
        guaranteedAfter: 330,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: 1,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: 1,
        startingCopies: 0,
        startingGuaranteedCount: 330,
        guaranteedAfter: 330,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSummonProbabilities({
        rate: 0.008,
        summonResults: 1,
        startingCopies: 0,
        startingGuaranteedCount: 5,
        guaranteedAfter: null,
      }),
    ).toThrow(RangeError);
  });

  it("handles inverse plan validation, already-met targets, and formatSummonProbability bounds", () => {
    expect(() =>
      findMinimumSummonPlan({
        rate: 0.008,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: 330,
        target: 7 as 6,
        desiredProbability: 0.5,
        maximumPaidSummons: 100,
      }),
    ).toThrow(RangeError);
    expect(() =>
      findMinimumSummonPlan({
        rate: 0.008,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: 330,
        target: 1,
        desiredProbability: 0,
        maximumPaidSummons: 100,
      }),
    ).toThrow(RangeError);
    expect(() =>
      findMinimumSummonPlan({
        rate: 0.008,
        startingCopies: 0,
        startingGuaranteedCount: 0,
        guaranteedAfter: 330,
        target: 1,
        desiredProbability: 0.5,
        maximumPaidSummons: -1,
      }),
    ).toThrow(RangeError);
    expect(
      findMinimumSummonPlan({
        rate: 0.008,
        startingCopies: 2,
        startingGuaranteedCount: 0,
        guaranteedAfter: 330,
        target: 1,
        desiredProbability: 0.5,
        maximumPaidSummons: 10,
      }),
    ).toEqual({
      paidSummons: 0,
      multis: 0,
      singles: 0,
      summonResults: 0,
      probability: 1,
      previousProbability: 1,
    });
    expect(formatSummonProbability(0.00005)).toBe("<0.01%");
    expect(() => formatSummonProbability(-0.1)).toThrow(RangeError);
    expect(() => formatSummonProbability(1.1)).toThrow(RangeError);
  });
});
