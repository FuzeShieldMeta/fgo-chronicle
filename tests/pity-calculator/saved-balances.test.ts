import { describe, expect, it } from "vitest";
import { readSavedBalances } from "~/app/pity-calculator/_lib/saved-balances";
import { formatSignedDelta } from "~/app/timeline/_lib/schedule-date";

function memoryStorage(entries: Record<string, string>) {
  return {
    getItem: (key: string) => entries[key] ?? null,
  };
}

describe("readSavedBalances", () => {
  it("reads numeric balances from v2 forecast profile without Zod", () => {
    const storage = memoryStorage({
      "fgo-chronicle:forecast-profile:v2": JSON.stringify({
        version: 2,
        snapshot: {
          effectiveDate: "2026-12-22",
          balances: {
            SAINT_QUARTZ: 450,
            SUMMON_TICKET: 25,
            SAINT_QUARTZ_FRAGMENT: 14,
          },
        },
      }),
    });

    expect(readSavedBalances(storage)).toEqual({
      sq: 450,
      tickets: 25,
      fragments: 14,
    });
  });

  it("falls back to v1 storage and ignores malformed, negative, or non-integer entries", () => {
    const storage = memoryStorage({
      "fgo-chronicle:forecast-profile:v2": "{bad-json",
      "fgo-chronicle:forecast-profile:v1": JSON.stringify({
        version: 1,
        snapshot: {
          balances: {
            SAINT_QUARTZ: 120,
            SUMMON_TICKET: -5,
            SAINT_QUARTZ_FRAGMENT: 3.5,
          },
        },
      }),
    });

    expect(readSavedBalances(storage)).toEqual({
      sq: 120,
      tickets: 0,
      fragments: 0,
    });
  });

  it("returns null on storage access errors or missing data", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(readSavedBalances(throwingStorage)).toBeNull();
    expect(readSavedBalances(memoryStorage({}))).toBeNull();
  });
});

describe("formatSignedDelta", () => {
  it("normalises negative zero to 0", () => {
    expect(formatSignedDelta(-0)).toBe("0");
    expect(formatSignedDelta(0)).toBe("0");
    expect(formatSignedDelta(1500)).toBe("+1,500");
    expect(formatSignedDelta(-1500)).toBe("−1,500");
  });
});
