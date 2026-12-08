import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  cleanDestinyOrderPicksMap,
  cleanGssrRatings,
} from "~/app/timeline/_lib/paid-planner-state";
import { loadPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { parsePublisherAnnouncement } from "~/server/services/global-announcement-parser";
import { parseMaintenanceNotice } from "~/server/services/maintenance-notices";

const fixturesDir = path.resolve(import.meta.dirname);

function readFixture(relativePath: string) {
  return readFileSync(path.join(fixturesDir, relativePath), "utf8");
}

function memoryStorage(initial: Record<string, string>): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("Golden announcement HTML fixtures", () => {
  it("parses the maintenance notice golden with exact UTC boundaries and SQ amount", () => {
    const html = readFixture("announcements/maintenance-notice.html");
    const notice = parseMaintenanceNotice(
      html,
      "https://webview.fate-go.us/2027/0310_maintenance/",
      "NA",
    );
    expect(notice).toMatchObject({
      region: "NA",
      amount: 5,
      startsAt: "2027-03-11T04:00:00.000Z",
      endsAt: "2027-03-11T09:00:00.000Z",
      distributionStartsAt: "2027-03-11T09:00:00.000Z",
      launchNames: ["Spring Chaldea Festival 2027"],
    });
  });

  it("parses the campaign SQ rewards golden with exact PDT-to-UTC period conversion", () => {
    const html = readFixture("announcements/campaign-sq-rewards.html");
    const parsed = parsePublisherAnnouncement(
      html,
      "https://webview.fate-go.us/2027/0311_spring_campaign/",
      new Date("2027-03-11T00:00:00.000Z"),
    );
    expect(parsed.name).toBe("Spring Chaldea Login Campaign 2027");
    expect(parsed.periods[0]).toMatchObject({
      startsAt: "2027-03-11T08:00:00.000Z",
      endsAt: "2027-03-26T03:59:00.000Z",
      startTimezone: "PDT (GMT -7)",
      endTimezone: "PDT (GMT -7)",
    });
  });

  it("parses the summon banner golden with exact summoning period", () => {
    const html = readFixture("announcements/summon-banner.html");
    const parsed = parsePublisherAnnouncement(
      html,
      "https://webview.fate-go.us/2027/0311_spring_pu/",
      new Date("2027-03-11T00:00:00.000Z"),
    );
    expect(parsed.name).toBe("Spring Chaldea Pickup Summon");
    expect(parsed.periods[0]).toMatchObject({
      startsAt: "2027-03-11T08:00:00.000Z",
      endsAt: "2027-03-26T03:59:00.000Z",
    });
  });
});

describe("Golden planner-state migration fixtures", () => {
  it("migrates the frozen v1 profile golden losslessly to v2", () => {
    const raw = readFixture("planner-state/legacy-v1-profile.json");
    const store = memoryStorage({
      "fgo-chronicle:forecast-profile:v1": raw,
    });
    const migrated = loadPlayerForecastProfile(store);
    expect(migrated).toMatchObject({
      version: 2,
      cumulativeLoginCount: 365,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
      snapshot: {
        effectiveDate: "2026-10-01",
        balances: {
          SAINT_QUARTZ: 420,
          SUMMON_TICKET: 15,
          SAINT_QUARTZ_FRAGMENT: 49,
        },
      },
    });
  });

  it("migrates the frozen draft-v2 profile golden losslessly", () => {
    const raw = readFixture("planner-state/draft-v2-profile.json");
    const store = memoryStorage({
      "fgo-chronicle:forecast-profile:v2": raw,
    });
    const migrated = loadPlayerForecastProfile(store);
    expect(migrated).toMatchObject({
      version: 2,
      cumulativeLoginCount: 510,
      consecutiveLoginDay: 5,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
    });
  });

  it("sanitises the corrupt paid-planner-state golden without data loss on valid keys", () => {
    const raw = JSON.parse(
      readFixture("planner-state/corrupt-paid-state.json"),
    ) as { gssrRatings: unknown; destinyOrderPicks: unknown };
    expect(cleanGssrRatings(raw.gssrRatings)).toEqual({
      "284": "want",
      "316": "okay",
    });
    expect(cleanDestinyOrderPicksMap(raw.destinyOrderPicks)).toEqual({
      "anniv-2027": {
        saber: 2,
        caster: 284,
      },
    });
  });
});
