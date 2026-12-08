import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PlayerForecastPanel } from "~/app/timeline/_components/player-forecast-panel";
import { StoryCatalogueContext } from "~/app/timeline/_components/story-catalogue-provider";
import {
  hasCompletedStory,
  storyChapters,
} from "~/app/timeline/_lib/story-progress";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  resolveRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";

it("renders newly discovered stories without a client catalogue update", () => {
  const catalogue = [
    ...storyChapters,
    {
      warId: 999,
      name: "Future story",
      originalName: "New source story",
      lastQuestId: 9990010,
      optional: false,
    },
  ];
  const html = renderToStaticMarkup(
    <StoryCatalogueContext.Provider value={catalogue}>
      <PlayerForecastPanel
        profile={null}
        today="2027-01-01"
        onSave={() => undefined}
      />
    </StoryCatalogueContext.Provider>,
  );
  expect(html).not.toContain("Your details stay in this browser for now.");
  expect(html).toContain('value="999"');
  expect(html).toContain("Future story");
  expect(html).toContain("Part 2 Finale");
  expect(html).toContain("After Time Begins");
  expect(html).toContain("Past Chaldea");
  expect(html).not.toContain("No stories completed");
  expect(html).toContain("Select all");
  const progress = { mainWarId: 999, optionalWarIds: [] };
  expect(hasCompletedStory(999, progress)).toBeNull();
  expect(hasCompletedStory(999, progress, catalogue)).toBe(true);
  expect(
    resolveRewardInclusion(
      {
        id: "new",
        nature: "CONDITIONAL",
        defaultIncluded: false,
        storyWarId: 999,
        storyReleaseAt: new Date("2027-01-02"),
      },
      createRewardPreferences(),
      {
        ...createDefaultPlayerForecastProfile("2027-01-01"),
        storyProgress: progress,
      },
      catalogue,
    ),
  ).toMatchObject({ included: true, inclusionResolved: true });
});
