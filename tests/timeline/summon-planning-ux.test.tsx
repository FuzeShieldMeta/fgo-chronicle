// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  formatSessionSpendSummary,
  pullsForTargetProbability,
} from "~/app/timeline/_lib/summon-cost";
import {
  createSummonSession,
  findMatchingSummonSessions,
} from "~/app/timeline/_lib/summon-session";
import {
  SummonPlanPanel,
  type SummonPlanSpending,
} from "~/app/timeline/_components/summon-plan-panel";
import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";

vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: () => ({
          isError: false,
          isFetching: false,
          data: {
            kind: "BANNER",
            id: "banner-1",
            status: "OFFICIAL",
            featured: [
              {
                soloRateUp: true,
                servant: {
                  id: 101,
                  name: "Altria Pendragon",
                  className: "Saber",
                  rarity: 5,
                },
              },
            ],
            summonLineups: [],
          },
        }),
      },
    },
  },
}));

afterEach(cleanup);

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {
      // jsdom stub
    }
    unobserve() {
      // jsdom stub
    }
    disconnect() {
      // jsdom stub
    }
  };
}

const baseSession = createSummonSession(
  {
    day: "2027-01-12",
    status: "PLANNED",
    banner: {
      id: "banner-1",
      name: "New Year Pickup",
      lineupKey: "banner:banner-1",
      campaignKey: "campaign:ny-2027",
    },
    target: {
      servantId: 101,
      name: "Altria Pendragon",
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
      tickets: 0,
      fragmentsConverted: 0,
    },
    result: null,
  },
  { id: "session-1", now: "2026-12-01T00:00:00Z" },
);

describe("summon planning helpers", () => {
  it("resolves matching sessions by banner or campaign and prioritises exact servant matches", () => {
    const otherServant = createSummonSession(
      {
        ...baseSession,
        day: "2027-01-06",
        target: { ...baseSession.target, servantId: 202, name: "Gilgamesh" },
      },
      { id: "session-2", now: "2026-12-01T00:00:00Z" },
    );

    const exact = findMatchingSummonSessions([otherServant, baseSession], {
      bannerId: "banner-1",
      servantId: 101,
    });
    expect(exact.map((s) => s.id)).toEqual(["session-1"]);

    const byCampaign = findMatchingSummonSessions([baseSession], {
      campaignKey: "campaign:ny-2027",
    });
    expect(byCampaign[0]?.day).toBe("2027-01-12");
  });

  it("formats singular and plural spend summaries with full resource names", () => {
    expect(
      formatSessionSpendSummary({
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      }),
    ).toBe("11 pulls · 1 multi");

    expect(
      formatSessionSpendSummary({
        multis: 1,
        quartzSingles: 1,
        tickets: 2,
        fragmentsConverted: 7,
      }),
    ).toBe("14 pulls · 1 multi, 1 SQ single, 7 fragments, 2 tickets");

    expect(
      formatSessionSpendSummary({
        multis: 3,
        quartzSingles: 0,
        tickets: 70,
        fragmentsConverted: 0,
      }),
    ).toBe("110 pulls · 3 multis, 70 tickets (+7 bonus)");
  });

  it("computes rate-aware pull counts for target odds", () => {
    expect(
      pullsForTargetProbability({
        probability: 0.5,
        rate: 0.008,
        guaranteedAt: 330,
      }),
    ).toBe(87);
    expect(
      pullsForTargetProbability({
        probability: 0.5,
        rate: 0.021,
        guaranteedAt: null,
      }),
    ).toBe(33);
  });
});

describe("SummonPlanPanel Swiss steppers & rate-aware presets", () => {
  it("steps fragments by 7, preserves fragments on odds presets, and omits aria-live from Plan summary", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [spending, setSpending] = useState<SummonPlanSpending>({
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      });
      return (
        <SummonPlanPanel
          day="2027-01-12"
          banner={baseSession.banner}
          target={{
            ...baseSession.target,
            rate: 0.021,
            guaranteedEligible: false,
            startingGuaranteedCount: 0,
          }}
          balances={{
            SAINT_QUARTZ: 300,
            SUMMON_TICKET: 5,
            SAINT_QUARTZ_FRAGMENT: 28,
            HOLY_GRAIL: 0,
            CRYSTALLIZED_LORE: 0,
          }}
          spending={spending}
          onSpendingChange={setSpending}
          onSave={vi.fn()}
        />
      );
    }

    const { container } = render(<Harness />);
    expect(
      container
        .querySelector(".summon-plan-summary")
        ?.getAttribute("aria-live"),
    ).toBeNull();
    expect(screen.getByText("2.1%")).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Increase fragments" }),
    );
    expect(screen.getByLabelText<HTMLInputElement>("Fragments").value).toBe(
      "7",
    );

    await user.click(screen.getByRole("button", { name: "50% (~33)" }));
    expect(screen.getByLabelText<HTMLInputElement>("Fragments").value).toBe(
      "7",
    );
  });
});

describe("TimelineDayDetails streamlined editing", () => {
  it("renders Servant-first header, session switcher, dirty footer contract, and progressive Move disclosure", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(() => true);
    render(
      <TimelineDayDetails
        day="2027-01-12"
        timeZone="UTC"
        initialSessionId="session-1"
        banners={[
          {
            id: "banner-1",
            name: "New Year Pickup",
            startDay: "2027-01-06",
            endDay: "2027-01-20",
          },
        ]}
        sessions={[baseSession]}
        balances={{
          SAINT_QUARTZ: 120,
          SUMMON_TICKET: 5,
          SAINT_QUARTZ_FRAGMENT: 14,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        }}
        onSave={vi.fn(() => true)}
        onUpdate={onUpdate}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Altria Pendragon" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "✓ Saved" })).toHaveProperty(
      "disabled",
      true,
    );

    await user.click(screen.getByRole("button", { name: "Increase multis" }));
    const updateBtn = screen.getByRole("button", { name: "Save changes" });
    expect(updateBtn).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Move" }));
    expect(screen.getByRole("button", { name: "Confirm move" })).toHaveProperty(
      "disabled",
      true,
    );
    await user.click(screen.getByRole("button", { name: /Banner start/ }));
    expect(screen.getByRole("button", { name: "Confirm move" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("caps remaining pulls to available minus planned when SQ is over budget with untouched tickets", () => {
    render(
      <SummonPlanPanel
        day="2027-04-09"
        banner={{
          id: "banner-1",
          name: "Lady Avalon Pickup",
          lineupKey: "banner:banner-1",
        }}
        target={{
          servantId: 101,
          name: "Lady Avalon",
          startingNp: 0,
          rate: 0.008,
          rateKind: "STANDARD_PRESET",
          rateEvidenceUrl: null,
          guaranteedEligible: true,
          startingGuaranteedCount: 0,
        }}
        balances={{
          SAINT_QUARTZ: 712,
          SUMMON_TICKET: 98,
          SAINT_QUARTZ_FRAGMENT: 0,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        }}
        spending={{
          multis: 30,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
          startingBonusCount: 0,
        }}
        onSpendingChange={vi.fn()}
        onSave={vi.fn(() => true)}
      />,
    );

    expect(screen.getByText(/Available: 368 pulls/)).toBeTruthy();
    const remainingLabel = screen.getByText("⚠ 38 net left");
    expect(remainingLabel.getAttribute("data-shortfall")).toBe("true");
  });
});
