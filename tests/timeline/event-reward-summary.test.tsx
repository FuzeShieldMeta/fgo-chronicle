import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EventRewardSummary } from "~/app/timeline/_components/event-reward-summary";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import { storyChapters } from "~/app/timeline/_lib/story-progress";

type Props = ComponentProps<typeof EventRewardSummary>;
type Reward = Props["sources"][number]["rewards"][number];
const reward = (id: string, overrides: Partial<Reward> = {}): Reward => ({
  id,
  amount: 3,
  itemType: "SAINT_QUARTZ",
  nature: "CONDITIONAL",
  defaultIncluded: true,
  expectedAt: new Date("2026-10-15T04:00:00Z"),
  ...overrides,
});
function render(rewards: Reward[], overrides: Partial<Props> = {}) {
  return renderToStaticMarkup(
    <EventRewardSummary
      sources={[{ rewards }]}
      preferences={createRewardPreferences()}
      catalogue={storyChapters}
      {...overrides}
    />,
  ).replace(/<span[^>]*>|<\/span>|<img[^>]*>/gu, "");
}
const row = (
  label: string,
  included: string | number,
  notIncluded: string | number,
) => `<th scope="row">${label}</th><td>${included}</td><td>${notIncluded}</td>`;

describe("whole-event reward summary", () => {
  it("keeps pending and undated reward totals distinct", () => {
    const rewards = [
      reward("optional", { defaultIncluded: false }),
      reward("undated", { expectedAt: null, amount: 10 }),
    ];
    const html = render(rewards);
    expect(html).toContain(
      "Rewards without a forecast date do not affect daily balances",
    );
    expect(html).toContain(row("Saint Quartz", 0, 3));
    expect(html).toContain(row("Saint Quartz", 10, 0));
    expect(html).toContain(
      'class="timeline-resource-table" role="region" aria-label="No forecast date" tabindex="0"',
    );
    expect(
      render(rewards, {
        preferences: setRewardInclusion(
          createRewardPreferences(),
          "optional",
          false,
        ),
      }),
    ).not.toContain("awaiting your choice");
  });
  it("adds rewards across sources using the existing inclusion defaults", () => {
    const html = render([], {
      sources: [
        {
          rewards: [
            reward("first"),
            reward("optional", { amount: 2, defaultIncluded: false }),
          ],
        },
        { rewards: [reward("second", { amount: 4 })] },
      ],
    });
    expect(html).toContain(row("Saint Quartz", 7, 2));
    expect(html).toContain("Totals cover the whole event.");
    expect(html).toContain('<th scope="col">Included</th>');
    expect(html).toContain('<th scope="col">Not included</th>');
  });

  it("recomputes manual choices and restores automatic mode", () => {
    const rewards = [
      reward("a"),
      reward("b", { amount: 2, defaultIncluded: false }),
    ];
    const preferences = setRewardInclusion(
      setRewardInclusion(createRewardPreferences(), "a", false),
      "b",
      true,
    );
    expect(render(rewards, { preferences })).toContain(
      row("Saint Quartz", 2, 3),
    );
    expect(
      render(rewards, {
        preferences: setRewardInclusion(preferences, "a", null),
      }),
    ).toContain(row("Saint Quartz", 5, 0));
  });

  it("keeps undated amounts out of dated totals even when manually included", () => {
    const html = render(
      [
        reward("dated"),
        reward("unknown", {
          amount: 10,
          expectedAt: null,
          defaultIncluded: false,
        }),
      ],
      {
        preferences: setRewardInclusion(
          createRewardPreferences(),
          "unknown",
          true,
        ),
      },
    );
    const [dated, undated] = html.split("<caption>No forecast date</caption>");
    expect(dated).toContain("Dated rewards");
    expect(dated).toContain(row("Saint Quartz", 3, 0));
    expect(dated).not.toContain(row("Saint Quartz", 13, 0));
    expect(undated).toContain(row("Saint Quartz", 10, 0));
  });

  it("uses story eligibility and honours manual overrides", () => {
    const gated = reward("gated", {
      eligibility: "Requirement: Clear Olympus.",
    });
    const profile = {
      ...createDefaultPlayerForecastProfile("2026-10-14"),
      storyProgress: { mainWarId: 101, optionalWarIds: [] },
    };
    expect(render([gated], { profile })).toContain(row("Saint Quartz", 0, 3));
    expect(
      render([gated], {
        profile: {
          ...profile,
          storyProgress: { mainWarId: 306, optionalWarIds: [] },
        },
      }),
    ).toContain(row("Saint Quartz", 3, 0));
    expect(
      render([gated], {
        profile,
        preferences: setRewardInclusion(
          createRewardPreferences(),
          gated.id,
          true,
        ),
      }),
    ).toContain(row("Saint Quartz", 3, 0));
  });

  it("preserves story starting-balance protections", () => {
    const profile = {
      ...createDefaultPlayerForecastProfile("2026-10-14"),
      storyProgress: { mainWarId: 102, optionalWarIds: [] },
    };
    expect(
      render(
        [
          reward("old-story", {
            storyWarId: 101,
            storyReleaseAt: new Date("2026-10-01"),
          }),
        ],
        { profile },
      ),
    ).toContain(row("Saint Quartz", 0, 3));
  });

  it("does not filter ordinary earlier rewards using the balance snapshot date", () => {
    expect(
      render([reward("past", { expectedAt: new Date("2026-10-01") })], {
        profile: createDefaultPlayerForecastProfile("2026-10-14"),
      }),
    ).toContain(row("Saint Quartz", 3, 0));
  });

  it("keeps resource units separate, ordered, and large values readable", () => {
    const html = render([
      reward("lore", { itemType: "CRYSTALLIZED_LORE", amount: 1 }),
      reward("ticket", { itemType: "SUMMON_TICKET", amount: 2 }),
      reward("sq", { amount: 12345 }),
      reward("grail", { itemType: "HOLY_GRAIL", amount: 4 }),
      reward("fragment", { itemType: "SAINT_QUARTZ_FRAGMENT", amount: 7 }),
    ]);
    expect(html).toContain(row("Saint Quartz", "12,345", 0));
    expect(html).toContain(row("SQ Fragments", 7, 0));
    expect(html.indexOf('scope="row">Saint Quartz')).toBeLessThan(
      html.indexOf('scope="row">Summon Tickets'),
    );
    expect(html.indexOf('scope="row">Summon Tickets')).toBeLessThan(
      html.indexOf('scope="row">SQ Fragments'),
    );
  });

  it("does not invent zero totals for missing data or add a dated table for undated-only data", () => {
    expect(render([])).toBe("");
    const html = render([reward("unknown", { expectedAt: null })]);
    expect(html).toContain("No forecast date");
    expect(html.match(/<table>/g)).toHaveLength(1);
  });
});
