import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { TimelineSchedule } from "~/app/timeline/_components/timeline-schedule";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      income: {
        useQuery: () => ({ data: [], isError: false, refetch: vi.fn() }),
      },
      list: {
        useQuery: () => ({ data: [], isError: false, refetch: vi.fn() }),
      },
    },
    useUtils: () => ({
      timeline: { window: { fetch: vi.fn() } },
    }),
  },
}));

vi.mock("~/app/timeline/_components/use-planner-state-sync", () => ({
  usePlannerStateSync: () => ({
    status: "LOCAL",
    conflict: null,
    dismissConflict: vi.fn(),
    openConflict: vi.fn(),
    keepCloudCopy: vi.fn(),
    keepDeviceCopy: vi.fn(),
    syncNow: vi.fn(),
  }),
}));

it("renders each date as a labelled day-selection button", () => {
  const html = renderToStaticMarkup(
    <TimelineSchedule
      initialWindow={{
        index: 0,
        fromDay: "2026-09-10",
        throughDay: "2026-10-09",
        entries: [
          {
            id: "banner",
            key: "banner:banner",
            name: "Pickup summon",
            kind: "BANNER",
            campaignKey: null,
            campaignName: null,
            category: "SUMMONING_CAMPAIGN",
            startsAt: new Date("2026-09-10T00:00:00.000Z"),
            startsAtPrecision: "EXACT",
            endsAt: new Date("2026-09-12T00:00:00.000Z"),
            endsAtPrecision: "EXACT",
            status: "PROJECTED",
            sourceUrl: null,
            sourceRegion: "JP",
            updatedAt: new Date("2026-09-01T00:00:00.000Z"),
            family: null,
            confidence: null,
          },
        ],
        incomeContributions: [],
      }}
      scheduleStartDay="2026-09-10"
      scheduleEndDay="2028-09-10"
      initialCalendar={{ today: "2026-09-10", timeZone: "UTC" }}
    />,
  );

  expect(html).toContain(
    'id="timeline-day-2026-09-10" type="button" class="timeline-day"',
  );
  expect(html).toContain(
    'aria-label="Thu, Sep 10. Select this date to plan summons."',
  );
  expect(html).toContain('aria-pressed="false"');
  expect(html).toContain('<time dateTime="2026-09-10">');
  expect(html).toContain('id="timeline-day-2026-10-09"');
  expect(html).not.toContain('id="timeline-day-2026-10-13"');
  expect(html).not.toContain('id="timeline-day-2026-10-14"');
  expect(html).toContain("Plan summons");
  expect(html).not.toContain('aria-label="Appearance"');
  expect(html).not.toContain('id="timeline-account-button"');
  expect(html).toContain('aria-label="Planner views"');
  expect(html).toContain('aria-label="Jump to month"');
  expect(html).toContain('id="timeline-pulls-2026-09-10"');
  expect(html).toContain('aria-label="Starting Saint Quartz"');
  expect(html).not.toContain('aria-label="Balances"');
  expect(html).toContain('data-choosing-date="false"');
  expect(html).not.toContain(
    "Select a date in the header to plan summons for that day.",
  );
  expect(html).not.toContain("timeline-day-click-demo");
});

it("keeps planning and sign-in available when the event schedule is empty", () => {
  const html = renderToStaticMarkup(
    <TimelineSchedule
      initialWindow={{
        index: 0,
        fromDay: "2026-09-10",
        throughDay: "2026-10-09",
        entries: [],
        incomeContributions: [],
      }}
      scheduleStartDay="2026-09-10"
      scheduleEndDay="2028-09-10"
      initialCalendar={{ today: "2026-09-10", timeZone: "UTC" }}
    />,
  );

  expect(html).not.toContain('id="timeline-account-button"');
  expect(html).not.toContain("Sign in with Google");
  expect(html).toContain("Plan summons");
  expect(html).toContain('id="timeline-day-2026-09-10"');
  expect(html).toContain(
    "No events or summoning campaigns are available for this period.",
  );
});
