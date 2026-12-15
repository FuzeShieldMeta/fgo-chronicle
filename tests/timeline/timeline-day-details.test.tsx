import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";
const queryState = vi.hoisted(() => ({
  isLoading: false,
  isFetching: false,
  isError: false,
  id: "banner",
  empty: false,
  missing: false,
  refetch: vi.fn(),
}));
beforeEach(() => {
  Object.assign(queryState, {
    isLoading: false,
    isFetching: false,
    isError: false,
    id: "banner",
    empty: false,
    missing: false,
  });
  queryState.refetch.mockReset();
});

vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: () => ({
          ...queryState,
          data: queryState.missing
            ? undefined
            : {
                id: queryState.id,
                kind: "BANNER",
                featured: queryState.empty
                  ? []
                  : [
                      {
                        soloRateUp: true,
                        servant: {
                          id: 1,
                          name: "Target Servant",
                          className: "Saber",
                          rarity: 5,
                        },
                      },
                    ],
              },
        }),
      },
    },
  },
}));

function dayView(banners = [{ id: "banner", name: "Pickup summon" }]) {
  return renderToStaticMarkup(
    <TimelineDayDetails
      day="2026-10-01"
      timeZone="UTC"
      banners={banners}
      balances={{
        SAINT_QUARTZ: 300,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 14,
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
}
it("offers retry and manual entry after a banner request fails", () => {
  queryState.missing = true;
  queryState.isError = true;
  const html = dayView();
  expect(html).toContain("Retry campaign details");
  expect(html).toContain("Featured servants could not load");
  expect(html).toContain('placeholder="Enter a target name"');
  expect(html).toContain("Save plan");
});
it("shows loading rather than an empty roster or manual fallback during the first request", () => {
  queryState.missing = true;
  queryState.isLoading = true;
  queryState.isFetching = true;
  const html = dayView();
  expect(html).toContain('data-state="loading" role="status"');
  expect(html).toContain("Loading featured servants…");
  expect(html).not.toContain("No featured servants are listed");
  expect(html).not.toContain('placeholder="Enter a target name"');
});
it("preserves valid servant data while refreshing or showing a refresh error", () => {
  queryState.isFetching = true;
  expect(dayView()).toContain("Updating campaign details…");
  expect(dayView()).toContain("Target Servant");
  queryState.isError = true;
  queryState.isFetching = false;
  expect(dayView()).toContain("Showing the last loaded lineup");
  expect(dayView()).toContain("Target Servant");
});
it("does not display a stale campaign's servant or automatic rarity rate", () => {
  queryState.id = "other-banner";
  const html = dayView();
  expect(html).toContain("Loading featured servants…");
  expect(html).not.toContain("Solo SSR · 0.8%");
  expect(html).not.toContain('placeholder="Enter a target name"');
});
it("distinguishes an empty roster from a failed request", () => {
  queryState.empty = true;
  expect(dayView()).toContain("No featured servants are listed");
  expect(dayView()).not.toContain("Retry campaign details");
  expect(dayView()).toContain("No summons planned for this date");
  expect(dayView([])).not.toContain("Retry campaign details");
});

it("shows shared summon settings and accessible Plan and Probability tabs", () => {
  const html = renderToStaticMarkup(
    <TimelineDayDetails
      day="2026-10-01"
      timeZone="UTC"
      banners={[{ id: "banner", name: "Pickup summon" }]}
      balances={{
        SAINT_QUARTZ: 300,
        SUMMON_TICKET: 10,
        SAINT_QUARTZ_FRAGMENT: 14,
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

  expect(html).toContain("Pickup summon");
  expect(html).toContain("Target Servant");
  expect(html).toContain("Solo SSR · 0.8%");
  expect(html).toContain("Enter another rate");
  expect(html).not.toContain("Sourced rate");
  expect(html).not.toContain("View evidence");
  expect(html).not.toContain("Current NP level");
  expect(html).not.toContain("Pity progress");
  expect(html).not.toContain("Eligible results since the last target copy");
  expect(html).not.toContain("Standard preset");
  expect(html).toContain('role="tab" aria-selected="true"');
  expect(html).toContain(">Probability</button>");
  expect(html).toContain("Save plan");
});
