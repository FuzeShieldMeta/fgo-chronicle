import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";
import type * as SummonPlanModule from "~/app/timeline/_components/summon-plan-panel";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";
import {
  buildIncomeLedger,
  summonSessionBalances,
} from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";

type PlanProps = ComponentProps<typeof SummonPlanModule.SummonPlanPanel>;
const captured = vi.hoisted(() => ({ plan: null as PlanProps | null }));
vi.mock("~/app/timeline/_components/summon-plan-panel", () => ({
  SummonPlanPanel: (props: PlanProps) => {
    captured.plan = props;
    return <div />;
  },
}));
vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: () => ({
          isError: false,
          data: {
            kind: "BANNER",
            id: "banner",
            featured: [1, 2].map((id) => ({
              soloRateUp: true,
              servant: {
                id,
                name: `Servant ${id}`,
                className: "Caster",
                rarity: 5,
              },
            })),
            summonLineups: [],
          },
        }),
      },
    },
  },
}));

const saved = createSummonSession(
  {
    day: "2026-10-19",
    status: "PLANNED",
    banner: { id: "banner", name: "Campaign", lineupKey: "banner:banner" },
    target: {
      servantId: 2,
      name: "Servant 2",
      startingNp: 2,
      rate: 0.007,
      rateKind: "CUSTOM",
      rateEvidenceUrl: null,
      guaranteedEligible: true,
    },
    startingGuaranteedCount: 42,
    startingBonusCount: 8,
    spending: {
      multis: 3,
      quartzSingles: 2,
      tickets: 1,
      fragmentsConverted: 14,
    },
    result: null,
  },
  { id: "saved", now: "2026-10-18T00:00:00Z" },
);

it.each(["CUSTOM", "SOURCED"] as const)(
  "preserves a manually named %s target instead of selecting the first featured servant",
  (rateKind) => {
    const session = {
      ...saved,
      target: {
        ...saved.target,
        servantId: null,
        name: "Manual target",
        rateKind,
        rateEvidenceUrl:
          rateKind === "SOURCED" ? "https://example.com/evidence" : null,
      },
    };
    const html = renderToStaticMarkup(
      <TimelineDayDetails
        day={session.day}
        timeZone="UTC"
        initialSessionId={session.id}
        banners={[{ id: "banner", name: "Campaign" }]}
        sessions={[session]}
        balances={{
          SAINT_QUARTZ: 200,
          SUMMON_TICKET: 10,
          SAINT_QUARTZ_FRAGMENT: 28,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        }}
        onSave={vi.fn()}
        onUpdate={vi.fn()}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(captured.plan?.target).toMatchObject(session.target);
    expect(html).toContain(
      '<option value="manual" selected="">Manual target</option>',
    );
  },
);

it("keeps a saved sourced rate and evidence when opening the editor", () => {
  const session = {
    ...saved,
    target: {
      ...saved.target,
      rateKind: "SOURCED" as const,
      rateEvidenceUrl: "https://example.com/evidence",
    },
  };
  renderToStaticMarkup(
    <TimelineDayDetails
      day={session.day}
      timeZone="UTC"
      initialSessionId={session.id}
      banners={[{ id: "banner", name: "Campaign" }]}
      sessions={[session]}
      balances={{
        SAINT_QUARTZ: 200,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      onSave={vi.fn()}
      onUpdate={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(captured.plan?.target).toMatchObject(session.target);
});

it("opens the exact session immediately and updates it rather than creating another", () => {
  const onSave = vi.fn(),
    onUpdate = vi.fn();
  const other = {
    ...saved,
    id: "other",
    target: { ...saved.target, servantId: 1 },
  };
  renderToStaticMarkup(
    <TimelineDayDetails
      day={saved.day}
      timeZone="UTC"
      initialSessionId={saved.id}
      banners={[{ id: "banner", name: "Campaign" }]}
      sessions={[other, saved]}
      balances={{
        SAINT_QUARTZ: 200,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      onSave={onSave}
      onUpdate={onUpdate}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const plan = captured.plan!;
  expect(plan.editingSession?.id).toBe("saved");
  expect(plan.target).toMatchObject({
    servantId: 2,
    startingNp: 2,
    startingGuaranteedCount: 42,
  });
  expect(plan.target?.rate).toBeCloseTo(0.007);
  expect(plan.spending).toEqual({
    ...saved.spending,
    startingBonusCount: 8,
    autoConvertFragments: false,
  });
  plan.onSave(saved);
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(saved);
  expect(onSave).not.toHaveBeenCalled();
});

it("keeps the original fragment conversion and single bonus in the real editor summary", async () => {
  const { SummonPlanPanel } = await vi.importActual<typeof SummonPlanModule>(
    "~/app/timeline/_components/summon-plan-panel",
  );
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day={saved.day}
      banner={saved.banner}
      target={{
        ...saved.target,
        startingGuaranteedCount: saved.startingGuaranteedCount,
      }}
      editingSession={saved}
      spending={{
        ...saved.spending,
        startingBonusCount: saved.startingBonusCount,
        autoConvertFragments: false,
      }}
      balances={{
        SAINT_QUARTZ: 200,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );
  expect(html).toContain("Update plan");
  expect(html).toMatch(
    /Summons <small[^>]*>\(3 multis \+ 3 singles\)<\/small><\/dt><dd><strong>37<\/strong>/,
  );
  expect(html).toContain("−96 spent");
  expect(html).toContain("−1 spent");
  expect(html).toContain("14 fragments");
});

it("keeps normal date planning in new-plan mode", () => {
  renderToStaticMarkup(
    <TimelineDayDetails
      day={saved.day}
      timeZone="UTC"
      banners={[{ id: "banner", name: "Campaign" }]}
      sessions={[saved]}
      balances={{
        SAINT_QUARTZ: 200,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      onSave={vi.fn()}
      onUpdate={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(captured.plan?.editingSession).toBeNull();
  expect(captured.plan?.spending.multis).toBe(1);
});

it.each(
  [[], [{ ...saved, day: "2026-10-20" }]].map((sessions) => ({ sessions })),
)(
  "does not silently create a plan if the requested session is missing or moved",
  ({ sessions }) => {
    captured.plan = null;
    const html = renderToStaticMarkup(
      <TimelineDayDetails
        day={saved.day}
        timeZone="UTC"
        initialSessionId={saved.id}
        banners={[{ id: "banner", name: "Campaign" }]}
        sessions={sessions}
        balances={{
          SAINT_QUARTZ: 100,
          SUMMON_TICKET: 10,
          SAINT_QUARTZ_FRAGMENT: 0,
          HOLY_GRAIL: 0,
          CRYSTALLIZED_LORE: 0,
        }}
        onSave={vi.fn()}
        onUpdate={vi.fn()}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("This plan is no longer available");
    expect(captured.plan).toBeNull();
  },
);

it("uses the first session's balance, not the same day's final balance, when editing", async () => {
  const first = {
    ...saved,
    spending: {
      multis: 1,
      quartzSingles: 0,
      tickets: 0,
      fragmentsConverted: 0,
    },
    startingBonusCount: 0,
  };
  const second = { ...first, id: "later", createdAt: "2026-10-18T01:00:00Z" };
  const profile = createDefaultPlayerForecastProfile(saved.day);
  profile.snapshot.balances.SAINT_QUARTZ = 100;
  const cells = buildIncomeLedger(
    [saved.day],
    [],
    profile,
    "UTC",
    undefined,
    undefined,
    [first, second],
  );
  const summaries = summonSessionBalances({
    cells,
    sessions: [first, second],
    profile,
    fromDay: saved.day,
    throughDay: saved.day,
  });
  expect(cells.get(`${saved.day}:SAINT_QUARTZ`)?.closingBalance).toBe(40);
  renderToStaticMarkup(
    <TimelineDayDetails
      day={saved.day}
      timeZone="UTC"
      initialSessionId={first.id}
      banners={[{ id: "banner", name: "Campaign" }]}
      sessions={[first, second]}
      sessionBalances={summaries}
      balances={{ ...profile.snapshot.balances, SAINT_QUARTZ: 40 }}
      onSave={vi.fn()}
      onUpdate={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const plan = captured.plan!;
  expect(plan.balances.SAINT_QUARTZ).toBe(70);
  const { SummonPlanPanel } = await vi.importActual<typeof SummonPlanModule>(
    "~/app/timeline/_components/summon-plan-panel",
  );
  const html = renderToStaticMarkup(<SummonPlanPanel {...plan} />);
  expect(html.replace(/<[^>]*>/gu, "")).toContain("SQ−30 spent100→70");
});
