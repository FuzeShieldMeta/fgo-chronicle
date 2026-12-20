// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { FeaturedServantList } from "~/app/timeline/_components/featured-servant-list";
import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";

const other = {
  id: 2,
  name: "Other Servant",
  className: "Saber",
  rarity: 4,
  thumbnailUrl: null,
  atlasNaAvailable: false,
};
const target = {
  id: 1,
  name: "Target Servant",
  className: "Archer",
  rarity: 5,
  thumbnailUrl: null,
  atlasNaAvailable: true,
};
vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: () => ({
          isLoading: false,
          isError: false,
          data: {
            kind: "BANNER",
            id: "banner",
            featured: [
              { servant: other, soloRateUp: true },
              { servant: target, soloRateUp: true },
            ],
            summonLineups: [other, target].map((servant) => ({
              id: `lineup:${servant.id}`,
              sourceKey: `lineup:${servant.id}`,
              name: servant.name,
              startsAt: new Date("2026-10-17T00:00:00Z"),
              endsAt: new Date("2026-10-18T23:59:59Z"),
              featured: [{ servant, soloRateUp: true }],
            })),
          },
        }),
      },
    },
  },
}));

afterEach(cleanup);

it("offers a separate planning action for each exact servant ID while preserving Atlas links", () => {
  const onPlan = vi.fn();
  const featured = [other, target].map((servant) => ({
    servant,
    soloRateUp: true,
  }));
  const { container } = render(
    <FeaturedServantList featured={featured} onPlanSummons={onPlan} />,
  );
  expect(
    screen.getAllByRole("button", { name: /^Plan summons for/ }),
  ).toHaveLength(2);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Plan summons for Target Servant (Archer)",
    }),
  );
  expect(onPlan).toHaveBeenCalledExactlyOnceWith(1);
  expect(container.querySelector("a button")).toBeNull();
  expect(
    screen
      .getByRole("link", { name: "Target Servant — upcoming NA banners" })
      .getAttribute("href"),
  ).toBe("/servants/1-target-servant");
  expect(
    screen
      .getByRole("link", {
        name: "Target Servant - Atlas Academy Servant Page (opens in a new tab)",
      })
      .getAttribute("href"),
  ).toBe("https://apps.atlasacademy.io/db/NA/servant/1/skill-1");
  expect(container.textContent).not.toContain("Solo rate-up");
});

it("does not add planning controls without a planning callback", () => {
  const html = renderToStaticMarkup(
    <FeaturedServantList featured={[{ servant: target }]} />,
  );
  expect(html).not.toContain("Plan summons for");
  expect(html).toContain("servant-share-button");
  expect(html).toContain("Atlas Academy");
});

it("preselects the requested servant and their active lineup rather than the first servant", () => {
  const html = renderToStaticMarkup(
    <TimelineDayDetails
      day="2026-10-17"
      timeZone="UTC"
      banners={[{ id: "banner", name: "Pickup" }]}
      initialBannerId="banner"
      initialServantId={1}
      balances={{
        SAINT_QUARTZ: 300,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 0,
        HOLY_GRAIL: 0,
        CRYSTALLIZED_LORE: 0,
      }}
      sessions={[]}
      onSave={vi.fn()}
      onUpdate={vi.fn()}
      onDuplicate={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(html).toContain("Target Servant");
  expect(html).toContain("Oct 17, 2026");
  expect(html).toContain("Pickup");
  expect(html).toContain('<option value="lineup:1" selected="">Target Servant');
  expect(html).not.toContain("· solo");
  expect(html).not.toContain("Session status");
  expect(html).not.toContain("Save spent session");
});
