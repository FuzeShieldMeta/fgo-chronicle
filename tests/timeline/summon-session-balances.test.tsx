import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildIncomeLedger,
  summonSessionBalances,
  type IncomeContribution,
} from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";
import {
  createSummonSession,
  type SummonSession,
} from "~/app/timeline/_lib/summon-session";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import { PlannerChangesDetails } from "~/app/timeline/_components/planner-changes-details";

const fromDay = "2026-10-19";
const throughDay = "2026-10-22";
const profile = createDefaultPlayerForecastProfile(fromDay);
profile.snapshot.balances.SAINT_QUARTZ = 100;
profile.snapshot.balances.SUMMON_TICKET = 20;
profile.snapshot.balances.SAINT_QUARTZ_FRAGMENT = 21;
profile.includeMonthlyManaPrismTickets = false;
profile.includeWeeklyMasterMissions = false;
const preferences = createRewardPreferences();
function session(
  id: string,
  day = fromDay,
  createdAt = "2026-10-18T00:00:00Z",
) {
  return createSummonSession(
    {
      day,
      status: "PLANNED",
      banner: { id: "banner", name: "Campaign", lineupKey: "one" },
      target: {
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
      },
      startingGuaranteedCount: 0,
      startingBonusCount: 0,
      spending: {
        multis: 1,
        quartzSingles: 0,
        tickets: 2,
        fragmentsConverted: 7,
      },
      result: null,
    },
    { id, now: createdAt },
  );
}
const reward: IncomeContribution = {
  id: "gift",
  amount: 25,
  itemType: "SAINT_QUARTZ",
  expectedAt: new Date("2026-10-20T00:00:00Z"),
  expectedAtPrecision: "DATE_ONLY",
  nature: "DETERMINISTIC",
  eligibility: null,
  defaultIncluded: true,
  reviewedAt: null,
  rewardSource: {
    id: "gift-source",
    name: "Gift",
    type: "LOGIN_BONUS",
    status: "PROJECTED",
    evidenceUrl: "https://example.com",
    event: null,
  },
};
function calculate(
  sessions: SummonSession[],
  income: IncomeContribution[] = [],
  currentProfile = profile,
) {
  const cells = buildIncomeLedger(
    calendarDays(fromDay, throughDay),
    income,
    currentProfile,
    "UTC",
    preferences,
    undefined,
    sessions,
  );
  return {
    cells,
    summaries: summonSessionBalances({
      cells,
      sessions,
      profile: currentProfile,
      fromDay,
      throughDay,
    }),
  };
}

describe("per-session forecast balances", () => {
  it("applies fragment conversion and spending without changing the ledger", () => {
    const s = session("one");
    const { cells, summaries } = calculate([s]);
    const summary = summaries.get(s.id)!;
    expect(summary.before.SAINT_QUARTZ).toBe(100);
    expect(summary.after.SAINT_QUARTZ).toBe(71);
    expect(summary.after.SUMMON_TICKET).toBe(18);
    expect(summary.after.SAINT_QUARTZ_FRAGMENT).toBe(14);
    expect(cells.get(`${fromDay}:SAINT_QUARTZ`)?.closingBalance).toBe(71);
  });
  it("uses creation order before ID for multiple same-day sessions", () => {
    const first = session("z"),
      second = session("a", fromDay, "2026-10-18T01:00:00Z");
    const { cells, summaries } = calculate([second, first]);
    expect([...summaries.keys()]).toEqual(["z", "a"]);
    expect(summaries.get("a")?.before).toEqual(summaries.get("z")?.after);
    expect(summaries.get("a")?.after.SAINT_QUARTZ).toBe(
      cells.get(`${fromDay}:SAINT_QUARTZ`)?.closingBalance,
    );
  });
  it("includes intervening income once and carries earlier spending into later days", () => {
    const first = session("one"),
      later = session("two", "2026-10-20");
    const { summaries, cells } = calculate([later, first], [reward]);
    const day = cells.get("2026-10-20:SAINT_QUARTZ")!;
    expect(summaries.get("two")?.before.SAINT_QUARTZ).toBe(
      71 + day.incomeDelta,
    );
    expect(summaries.get("two")?.after.SAINT_QUARTZ).toBe(day.closingBalance);
  });
  it("does not add snapshot-day income to starting balances", () => {
    const { summaries } = calculate(
      [session("one")],
      [{ ...reward, expectedAt: new Date(`${fromDay}T00:00:00Z`) }],
    );
    expect(summaries.get("one")?.before.SAINT_QUARTZ).toBe(100);
  });
  it("omits historical, unloaded and pre-snapshot sessions", () => {
    const sessions = [
      session("past", "2026-10-18"),
      session("future", "2026-10-23"),
      session("one"),
    ];
    const { summaries } = calculate(sessions);
    expect([...summaries.keys()]).toEqual(["one"]);
    const laterSnapshot = {
      ...profile,
      snapshot: { ...profile.snapshot, effectiveDate: "2026-10-20" },
    };
    expect(calculate([session("one")], [], laterSnapshot).summaries.size).toBe(
      0,
    );
  });
  it("keeps negative balances rather than hiding a downstream shortfall", () => {
    const sessions = Array.from({ length: 4 }, (_, index) => ({
      ...session(String(index)),
      spending: {
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
    }));
    expect(calculate(sessions).summaries.get("3")?.after.SAINT_QUARTZ).toBe(
      -20,
    );
  });
});

function render(
  ready = true,
  spending: Partial<SummonSession["spending"]> = {},
  showCampaign = true,
) {
  const s = session("one");
  s.spending = { ...s.spending, ...spending };
  const { cells } = calculate([s]);
  return renderToStaticMarkup(
    <PlannerChangesDetails
      sessions={[s]}
      preferences={preferences}
      rewards={[]}
      ledgerCells={cells}
      entries={
        showCampaign
          ? [
              {
                key: "banner:banner",
                name: "Campaign",
                startsAt: new Date(fromDay),
                startsAtPrecision: "DATE_ONLY",
                featuredServants: [
                  {
                    id: 1,
                    name: "Target",
                    className: "Caster",
                    rarity: 5,
                    atlasNaAvailable: false,
                    thumbnailUrl: "https://example.com/old-face.png",
                  },
                ],
              },
            ]
          : []
      }
      servants={[
        {
          id: 1,
          name: "Target",
          className: "Caster",
          rarity: 5,
          atlasNaAvailable: true,
          thumbnailUrl: "https://example.com/face.png",
        },
      ]}
      forecast={{ ready, throughDay, profile }}
      status="ready"
      timeZone="UTC"
      fromDay={fromDay}
      throughDay={throughDay}
      onRetry={vi.fn()}
      onOpenSession={vi.fn()}
      onOpenReward={vi.fn()}
      onResetReward={vi.fn()}
      onClose={vi.fn()}
    />,
  );
}
describe("Changes summon summary", () => {
  it("keeps the portrait, class and English Atlas link when the campaign is hidden or unloaded", () => {
    const html = render(true, {}, false);
    expect(html).toContain("face.png");
    expect(html).toContain("Caster");
    expect(html).toContain(
      'href="https://apps.atlasacademy.io/db/NA/servant/1/skill-1"',
    );
  });
  it("shows the target portrait, resource balances and explicit conversion", () => {
    const html = render();
    expect(html).toContain("face.png");
    expect(html).toContain("Before: ");
    expect(html).toContain("After: ");
    expect(html).toContain("+1 converted · −30 spent");
    expect(html).toContain("−7 converted");
    expect(html).toContain("Edit plan");
    expect(html).toContain("Caster");
    expect(html).toContain('class="timeline-rarity-tag" data-rarity="5">★5');
    expect(html).toContain('width="64"');
    expect(html).toContain(
      'href="https://apps.atlasacademy.io/db/NA/servant/1/skill-1"',
    );
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('dateTime="2026-10-19"');
    expect(html).not.toContain("Open plan");
    expect(html).not.toContain("timeline-change-key");
  });
  it("keeps unchanged resource balances without zero-spend captions", () => {
    const html = render(true, { tickets: 0, fragmentsConverted: 0 });
    expect(html).toContain("Tickets");
    expect(html).toContain("Fragments");
    expect(html).toContain("−30 spent");
    expect(html).not.toContain("−0 spent");
    expect(html).not.toContain("−0 converted");
  });
  it("does not present partial income as a complete balance", () => {
    const html = render(false);
    expect(html).toContain("when forecast income has loaded");
    expect(html).not.toContain("Before: ");
    expect(html).toContain("30 SQ");
  });
});
