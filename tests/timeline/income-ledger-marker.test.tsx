import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TimelineIncomeLedger } from "~/app/timeline/_components/timeline-income-ledger";
import {
  buildIncomeLedger,
  type IncomeContribution,
} from "~/app/timeline/_lib/income-ledger";
import {
  createRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";

const day = "2026-10-07";
function reward(
  id: string,
  amount: number,
  defaultIncluded = false,
): IncomeContribution {
  return {
    id,
    amount,
    itemType: "SAINT_QUARTZ",
    expectedAt: new Date(`${day}T12:00:00Z`),
    nature: "CONDITIONAL",
    eligibility: "Complete the Interlude.",
    defaultIncluded,
    reviewedAt: null,
    rewardSource: {
      id,
      name: "Interlude",
      type: "QUEST_CLEAR",
      status: "PROJECTED",
      evidenceUrl: "https://example.com",
      event: null,
    },
  };
}
function render(amount = 2, choice?: boolean) {
  const preferences =
    choice === undefined
      ? createRewardPreferences()
      : setRewardInclusion(createRewardPreferences(), "first", choice);
  const cells = buildIncomeLedger(
    [day],
    [
      reward("first", amount),
      reward("second", amount),
      reward("counted", 3, true),
    ],
    null,
    "UTC",
    preferences,
  );
  const cell = cells.get(`${day}:SAINT_QUARTZ`)!;
  cell.closingBalance = 123456789;
  return {
    cell,
    html: renderToStaticMarkup(
      <TimelineIncomeLedger
        days={[day]}
        cells={cells}
        selectedKey={null}
        onSelect={() => undefined}
      />,
    ),
  };
}
describe("income decision amount marker", () => {
  it("shows the unresolved amount above the income and balance, without counting it", () => {
    const { cell, html } = render();
    expect(cell.incomeDelta).toBe(3);
    expect(html).toContain('aria-hidden="true">4?</span><strong>+3</strong>');
    expect(html).toContain(
      "4 Saint Quartz needs your choice and is not included in the balance.",
    );
    expect(html).not.toContain("opt.");
  });
  it.each([true, false])(
    "removes an explicitly resolved reward from the marker (%s)",
    (choice) => {
      const { cell, html } = render(2, choice);
      expect(html).toContain('aria-hidden="true">2?</span>');
      expect(cell.incomeDelta).toBe(choice ? 5 : 3);
    },
  );
  it("keeps large labels compact while preserving exact accessible amounts", () => {
    const { cell, html } = render(123456789);
    expect(html).toContain('aria-hidden="true">247M?</span>');
    expect(html).toContain("246913578 Saint Quartz needs your choice");
    expect(html).toContain("Closing balance 123456789");
    expect(html).toContain("<small>123M</small>");
    expect(cell.closingBalance).toBe(123456789);
  });
  it("hides the marker when every choice has been made", () => {
    let preferences = setRewardInclusion(
      createRewardPreferences(),
      "first",
      true,
    );
    preferences = setRewardInclusion(preferences, "second", false);
    const cells = buildIncomeLedger(
      [day],
      [reward("first", 2), reward("second", 2)],
      null,
      "UTC",
      preferences,
    );
    const html = renderToStaticMarkup(
      <TimelineIncomeLedger
        days={[day]}
        cells={cells}
        selectedKey={null}
        onSelect={() => undefined}
      />,
    );
    expect(html).not.toContain('class="timeline-income-decision-marker"');
  });
});
