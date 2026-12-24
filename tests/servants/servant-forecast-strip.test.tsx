// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ServantForecastStrip } from "~/app/servants/[slug]/_components/servant-forecast-strip";

const storageMap = new Map<string, string>();
const mockStorage: Storage = {
  get length() {
    return storageMap.size;
  },
  clear: () => storageMap.clear(),
  getItem: (key: string) => storageMap.get(key) ?? null,
  key: (index: number) => [...storageMap.keys()][index] ?? null,
  removeItem: (key: string) => {
    storageMap.delete(key);
  },
  setItem: (key: string, value: string) => {
    storageMap.set(key, value);
  },
};

beforeEach(() => {
  storageMap.clear();
  Object.defineProperty(window, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  storageMap.clear();
});

describe("ServantForecastStrip", () => {
  it("renders baseline 0 starting balances when no localStorage profile exists", () => {
    render(
      <ServantForecastStrip
        estimatedSq={300}
        estimatedTickets={10}
        pulls={121}
        conciseNextDate="Apr 7"
        rarity={5}
        pityReachedBannerDate={null}
        primaryFocusHref="/#focus=banner%3Aa"
      />,
    );

    expect(screen.getByText("121 pulls")).toBeTruthy();
    expect(screen.getByText(/Starting from 0\./)).toBeTruthy();
  });

  it("hydrates saved localStorage balances and updates pull count, pity badge, and calculator link", async () => {
    window.localStorage.setItem(
      "fgo-chronicle:forecast-profile:v2",
      JSON.stringify({
        snapshot: {
          balances: {
            SAINT_QUARTZ: 600,
            SUMMON_TICKET: 0,
            SAINT_QUARTZ_FRAGMENT: 7,
          },
        },
      }),
    );

    render(
      <ServantForecastStrip
        estimatedSq={300}
        estimatedTickets={0}
        pulls={110}
        conciseNextDate="Apr 7"
        rarity={5}
        pityReachedBannerDate={null}
        primaryFocusHref="/#focus=banner%3Aa"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("330 pulls")).toBeTruthy();
      expect(screen.getByText("Pity reached")).toBeTruthy();
      expect(
        screen.getByText(/Includes your saved balances from the planner/),
      ).toBeTruthy();
    });
    expect(
      screen
        .getByRole("link", { name: "check NP1-NP6 odds" })
        .getAttribute("href"),
    ).toBe("/pity-calculator?sq=900&tickets=0&fragments=7");
  });
});
