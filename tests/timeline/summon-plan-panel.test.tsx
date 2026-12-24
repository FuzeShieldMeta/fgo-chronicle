import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { SummonPlanPanel } from "~/app/timeline/_components/summon-plan-panel";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";

it("groups large summary values without changing resource deductions", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "CUSTOM",
        rateEvidenceUrl: null,
        guaranteedEligible: false,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 12345,
        SUMMON_TICKET: 10000,
        SAINT_QUARTZ_FRAGMENT: 123456,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 100,
        quartzSingles: 0,
        tickets: 1000,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );
  const text = html.replace(/<[^>]*>/gu, "");
  expect(text).toContain("SQ−3,000 spentBefore: 12,345→ to After: 9,345");
  expect(text).toContain("Tickets−1,000 spentBefore: 10,000→ to After: 9,000");
  expect(text).toContain("FragmentsBefore: 123,456→ to After: 123,456");
});

it("shows presets, derived results, and balance deductions", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 100,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 14,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  const text = html.replace(/<[^>]*>/gu, "");
  expect(html).not.toContain("Allocate a summon count");
  expect(html).not.toContain("Current single bonus count");
  expect(html).not.toContain("Automatically convert SQ Fragments");
  expect(html).toContain("summon-stepper-grid");
  expect(html).toContain("Quick multis");
  expect(html).not.toContain("Multi presets");
  expect(html).not.toContain("11 summons each");
  expect(html).not.toContain("Counts toward the single bonus");
  expect(text).toContain("11 pulls(1 multi)");
  expect(text).toContain("SQ−30 spentBefore: 100→ to After: 70");
  expect(html).toContain("Save plan");
});

it("shows the calculated single bonus beside the singles", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 100,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 14,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 0,
        quartzSingles: 10,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  expect(html).toContain("+1 bonus");
});

it("shows a shortfall and offers explicit fragment conversion without auto-draining fragments", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 26,
        SUMMON_TICKET: 0,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
        autoConvertFragments: true,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  expect(html.replace(/<[^>]*>/gu, "")).toContain(
    "SQ−30 spentBefore: 26→ to After: -4",
  );
  expect(html.replace(/<[^>]*>/gu, "")).toContain(
    "FragmentsBefore: 28→ to After: 28",
  );
  expect(html).toContain("Convert 28 fragments → +4 SQ to cover shortfall");
});

it("applies explicitly converted fragments to SQ and Fragment balances", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 26,
        SUMMON_TICKET: 0,
        SAINT_QUARTZ_FRAGMENT: 28,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 28,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  expect(html.replace(/<[^>]*>/gu, "")).toContain(
    "SQ+4 converted · −30 spentBefore: 26→ to After: 0",
  );
  expect(html.replace(/<[^>]*>/gu, "")).toContain(
    "Fragments−28 convertedBefore: 28→ to After: 0",
  );
});

it("keeps the pulls available header with tickets when fragments are excluded and labels pull contributions clearly", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 300,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 210,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      autoConvertFragments={false}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  expect(html).toContain("Available: 121 pulls");
  expect(html).not.toContain("(110 SQ");
});

it("restores the original session before previewing an edit", () => {
  const editingSession = createSummonSession(
    {
      day: "2026-10-01",
      status: "PLANNED",
      banner: { id: "banner", name: "Pickup", lineupKey: "banner:lineup" },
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
        multis: 30,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
      result: null,
    },
    { id: "session", now: "2026-09-01T00:00:00.000Z" },
  );
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        ...editingSession.target,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: -302,
        SUMMON_TICKET: 114,
        SAINT_QUARTZ_FRAGMENT: 588,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        ...editingSession.spending,
        startingBonusCount: 0,
      }}
      editingSession={editingSession}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
    />,
  );

  const text = html.replace(/<[^>]*>/gu, "");
  expect(text).toContain("330 pulls(30 multis)");
  expect(text).toContain("SQ−900 spentBefore: 598→ to After: -302");
  expect(html).not.toContain("-1202");
});

it("shows a shortfall without disabling save", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "CUSTOM",
        rateEvidenceUrl: null,
        guaranteedEligible: false,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 0,
        SUMMON_TICKET: 0,
        SAINT_QUARTZ_FRAGMENT: 0,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
      earliestAffordableDay="2026-10-04"
    />,
  );

  expect(html).toContain("Over budget.");
  expect(html).toContain("Earliest affordable date: Oct 4, 2026");
  expect(html).toContain('type="submit"');
});

it("shows stepper cost hints without repeating balances, flags over-budget presets, and labels the Probability link", () => {
  const html = renderToStaticMarkup(
    <SummonPlanPanel
      day="2026-10-01"
      banner={{ id: "banner", name: "Pickup", lineupKey: "banner:lineup" }}
      target={{
        servantId: 1,
        name: "Target",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
        startingGuaranteedCount: 0,
      }}
      balances={{
        SAINT_QUARTZ: 90,
        SUMMON_TICKET: 0,
        SAINT_QUARTZ_FRAGMENT: 0,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      spending={{
        multis: 1,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
        startingBonusCount: 0,
      }}
      onSpendingChange={vi.fn()}
      onSave={vi.fn()}
      onShowOdds={vi.fn()}
    />,
  );

  expect(html).toContain(">Probability</button>");
  expect(html).not.toContain(">Odds ");
  expect(html).toContain(">30 SQ</span>");
  expect(html).toContain(">3 SQ</span>");
  expect(html).toContain(">7 fragments</span>");
  expect(html).toContain(">1 ticket</span>");
  expect(html).not.toContain("summon-stepper-balance");
  // 90 SQ = 3 affordable multis (33 pulls): 3 multis is in-budget, 5+ multis and odds presets are over-budget.
  expect(html).toContain('aria-label="Set 3 multis" aria-pressed="false"');
  expect(html).toContain(
    'aria-label="Set 5 multis" data-over-budget="true" aria-pressed="false"',
  );
  expect(html).toContain(
    'data-over-budget="true" aria-pressed="false">Pity (330)',
  );
});
