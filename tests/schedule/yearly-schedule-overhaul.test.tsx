// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ScheduleLedgerClient,
  type SchedulePortraits,
  type ScheduleRow,
} from "~/app/schedule/[year]/_components/schedule-ledger-client";
import { generateMetadata } from "~/app/schedule/[year]/page";
import { shortTimeZoneLabel } from "~/app/timeline/_lib/schedule-date";

const { getCachedYearlySchedule } = vi.hoisted(() => ({
  getCachedYearlySchedule: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("~/app/_lib/site-url", () => ({
  siteUrl: new URL("https://fgochronicle.com"),
}));
vi.mock("~/server/services/yearly-schedule", () => ({
  getCachedYearlySchedule,
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/schedule/2027");
  vi.restoreAllMocks();
});

const samplePortraits: SchedulePortraits = {
  309: ["Morgan", "/images/servants/309.webp", "berserker", 5],
  432: ["Richard I", "/images/servants/432.webp", "saber", 5],
  200: ["Cú Chulainn (Alter)", null, "berserker", 5],
  401: ["Miyu Edelfelt (Caster)", null, "caster", 4],
  204: ["Antonio Salieri", null, "avenger", 3],
};

const sampleRows: ScheduleRow[] = [
  {
    key: "event:ny-2027",
    name: "New Year Campaign 2027",
    start: "2027-01-01",
    end: "2027-01-10",
    kind: "Event",
    official: true,
    status: "OFFICIAL",
    ids: [],
  },
  {
    key: "banner:gssr-2027",
    name: "Lucky Bag Summoning Campaign 2027",
    start: "2027-01-01",
    end: "2027-01-10",
    kind: "Paid",
    format: "LUCKY_BAG",
    official: false,
    status: "PROJECTED",
    ids: [],
    fiveStarCount: 40,
  },
  {
    key: "banner:destiny-2027",
    name: "Destiny Order Summoning Campaign 2027",
    start: "2027-07-04",
    end: "2027-07-04",
    kind: "Paid",
    format: "DESTINY_ORDER",
    official: false,
    status: "PROJECTED",
    ids: [],
    fiveStarCount: 80,
  },
  {
    key: "banner:richard-2027",
    name: "New Year Pickup: Richard I",
    start: "2027-01-01",
    end: "2027-01-15",
    kind: "Banner",
    official: false,
    status: "PROJECTED",
    ids: [432],
  },
  {
    key: "banner:morgan-2027",
    name: "Avalon Pickup: Morgan & Cú Chulainn (Alter)",
    start: "2027-05-04",
    end: "2027-05-18",
    kind: "Banner",
    official: false,
    status: "CURATED",
    ids: [309, 200, 401, 204],
  },
  {
    key: "event:lotto-2027",
    name: "Grand Battle Festival 2027",
    start: "2027-09-12",
    end: "2027-09-26",
    kind: "Event",
    official: false,
    status: "PROJECTED",
    hasLottery: true,
    ids: [],
  },
];

describe("generateMetadata", () => {
  it("returns targeted SERP title and description for active years without querying DB", async () => {
    getCachedYearlySchedule.mockClear();
    const year = new Date().getUTCFullYear() + 1;
    const meta = await generateMetadata({
      params: Promise.resolve({ year: String(year) }),
    });
    expect(meta.title).toBe(`FGO NA ${year} Banners, Events & New Year`);
    const desc = String(meta.description ?? "");
    expect(desc).toContain(`FGO NA ${year} banner schedule`);
    expect(desc).toContain("New Year");
    expect(desc).toContain("GSSR");
    expect(desc).toContain("Destiny Order");
    expect(desc.length).toBeLessThanOrEqual(155);
    expect(getCachedYearlySchedule).not.toHaveBeenCalled();
  });

  it("returns Schedule Not Found for out-of-range years without querying DB", async () => {
    getCachedYearlySchedule.mockClear();
    const meta = await generateMetadata({
      params: Promise.resolve({ year: "2019" }),
    });
    expect(meta.title).toBe("Schedule Not Found");
    expect(getCachedYearlySchedule).not.toHaveBeenCalled();
  });
});

describe("ScheduleLedgerClient Swiss Spine overhaul", () => {
  it("renders flat key dates, zero arrow spam, servant tiles with class metadata, and intent-driven row links", () => {
    const { container } = render(
      <ScheduleLedgerClient
        year={2027}
        years={[2026, 2027, 2028]}
        rows={sampleRows}
        portraits={samplePortraits}
        initialTodayUtc="2026-12-23"
      />,
    );

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "FGO NA 2027 Banner Schedule & Events",
      }),
    ).toBeTruthy();

    // Zero -> arrows anywhere on the page
    expect(container.textContent).not.toContain("→");

    // Friendly inline planner nudge in header band
    expect(
      screen.getByText(
        /Want to see these on a visual timeline and track your Saint Quartz\?/,
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Try the interactive planner" })
        .getAttribute("href"),
    ).toBe("/");

    // Flat Key Dates strip with Jan 1 featured servant name
    const keyDates = screen.getByRole("region", { name: "2027 key dates" });
    expect(within(keyDates).getByText("Jan 1 (Richard I)")).toBeTruthy();
    expect(within(keyDates).getByText("Paid SQ:")).toBeTruthy();
    expect(within(keyDates).getByText("Lotto:")).toBeTruthy();

    // Timezone label appears once, right-aligned on the first section header only
    expect(container.querySelectorAll(".schedule-month-tz")).toHaveLength(1);

    // Intent-driven action labels (Rewards / View pool / Plan) pointing to /#focus=<key>
    expect(
      screen
        .getByRole("link", {
          name: "View New Year Campaign 2027 rewards in planner",
        })
        .getAttribute("href"),
    ).toBe("/#focus=event%3Any-2027");
    expect(
      screen
        .getByRole("link", {
          name: "View pool for Lucky Bag Summoning Campaign 2027",
        })
        .getAttribute("href"),
    ).toBe("/#focus=banner%3Agssr-2027");
    expect(
      screen
        .getByRole("link", { name: "Plan New Year Pickup: Richard I" })
        .getAttribute("href"),
    ).toBe("/#focus=banner%3Arichard-2027");

    // Single Paid SQ link (no duplicate View pool in planner link) + format & cost badges
    const gssrRow = within(
      screen.getByText("Lucky Bag Summoning Campaign 2027").closest("li")!,
    );
    expect(gssrRow.getAllByRole("link")).toHaveLength(1);
    expect(gssrRow.getByText("40 featured ★5")).toBeTruthy();
    expect(gssrRow.getByText("Lucky Bag · 15 Paid SQ")).toBeTruthy();

    const destinyRow = within(
      screen.getByText("Destiny Order Summoning Campaign 2027").closest("li")!,
    );
    expect(destinyRow.getByText("Destiny Order · 30 Paid SQ")).toBeTruthy();
    expect(destinyRow.getByText("Runs 1 day")).toBeTruthy();

    // Multi-day duration sub-metadata on standard banner
    expect(screen.getByText("Runs 14 days · Ends Jan 15")).toBeTruthy();

    // Curated badge omitted on curated rows
    expect(screen.queryByText("Curated")).toBeNull();

    // Servant tile links to /servants/[slug], uses canonical .timeline-rarity-tag and adaptive density
    const richardLink = screen.getByRole("link", { name: /^Richard I\b/ });
    expect(richardLink.getAttribute("href")).toBe("/servants/432-richard-i");
    expect(richardLink.querySelector(".servant-thumbnail")).toBeTruthy();
    expect(
      richardLink
        .closest(".schedule-servant-tiles")
        ?.getAttribute("data-density"),
    ).toBe("single");
    const rarityTag = richardLink.querySelector(".timeline-rarity-tag");
    expect(rarityTag?.getAttribute("data-rarity")).toBe("5");
    expect(within(richardLink).getByText("Saber")).toBeTruthy();
    expect(container.querySelectorAll("a a")).toHaveLength(0);

    // Bottom pagination, planner callout, and shared site footer links
    expect(
      screen.getByRole("link", { name: "2026 Schedule" }).getAttribute("href"),
    ).toBe("/schedule/2026");
    expect(
      screen.getByRole("link", { name: "2028 Schedule" }).getAttribute("href"),
    ).toBe("/schedule/2028");
    expect(
      screen.getByText(/Saint Quartz, fragments, and tickets/),
    ).toBeTruthy();
    expect(screen.queryByText(/Free SQ/i)).toBeNull();
    const siteFooter = screen.getByRole("navigation", { name: "Site links" });
    expect(
      within(siteFooter)
        .getByRole("link", { name: "Methodology" })
        .getAttribute("href"),
    ).toBe("/methodology");
    expect(
      within(siteFooter)
        .getByRole("link", { name: "Privacy" })
        .getAttribute("href"),
    ).toBe("/privacy");
    // Left rail omits duplicate end dates
    expect(container.querySelectorAll(".schedule-rail-end")).toHaveLength(0);

    // Row action data-action hierarchy
    expect(
      screen
        .getByRole("link", { name: "Plan New Year Pickup: Richard I" })
        .getAttribute("data-action"),
    ).toBe("banner");
    expect(
      screen
        .getByRole("link", {
          name: "View pool for Lucky Bag Summoning Campaign 2027",
        })
        .getAttribute("data-action"),
    ).toBe("paid");
    expect(
      screen
        .getByRole("link", {
          name: "View New Year Campaign 2027 rewards in planner",
        })
        .getAttribute("data-action"),
    ).toBe("event");

    // Default rarity filter (★5 & ★4) shows ★5 and ★4 portraits, hiding ★3
    expect(screen.getByRole("link", { name: /^Miyu Edelfelt/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Antonio Salieri/ })).toBeNull();

    // Switching to All (★1–★5) reveals ★3 servant with data-rarity="3"
    fireEvent.click(screen.getByRole("button", { name: "All (★1–★5)" }));
    const salieriLink = screen.getByRole("link", { name: /^Antonio Salieri/ });
    expect(
      salieriLink
        .querySelector(".timeline-rarity-tag")
        ?.getAttribute("data-rarity"),
    ).toBe("3");

    // Switching to ★5 only hides ★4 and ★3 portraits
    fireEvent.click(screen.getByRole("button", { name: "★5 only" }));
    expect(screen.queryByRole("link", { name: /^Miyu Edelfelt/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Antonio Salieri/ })).toBeNull();

    // Search override reveals matching ★3 servant even while ★5 only is active
    fireEvent.change(
      screen.getByRole("searchbox", {
        name: "Filter by servant, event, or banner",
      }),
      { target: { value: "Salieri" } },
    );
    expect(screen.getByRole("link", { name: /^Antonio Salieri/ })).toBeTruthy();
  });

  it("formats positive, negative, and UTC timezone offsets without sign inversion", () => {
    const reference = new Date("2026-12-23T00:00:00Z");
    expect(shortTimeZoneLabel("Pacific/Auckland", reference)).toBe("GMT+13");
    expect(shortTimeZoneLabel("Etc/GMT+5", reference)).toBe("GMT-5");
    expect(shortTimeZoneLabel("UTC", reference)).toBe("UTC");
  });

  it("supports Paid SQ filter, accent-insensitive search with contextual planner handoff, URL sync, and reset", () => {
    render(
      <ScheduleLedgerClient
        year={2027}
        years={[2026, 2027, 2028]}
        rows={sampleRows}
        portraits={samplePortraits}
        initialTodayUtc="2027-05-05"
      />,
    );

    // Paid SQ filter updates URL and preserves ?filter= on underline year tabs
    fireEvent.click(screen.getByRole("button", { name: "Paid SQ (2)" }));
    expect(window.location.search).toBe("?filter=Paid");
    expect(screen.getByText("Lucky Bag Summoning Campaign 2027")).toBeTruthy();
    expect(screen.queryByText("New Year Campaign 2027")).toBeNull();
    expect(
      screen.getByRole("link", { name: "2028" }).getAttribute("href"),
    ).toBe("/schedule/2028?filter=Paid");

    // Search + Paid SQ intersection yielding empty state with cross-tab recovery and one-click reset
    const searchInput = screen.getByRole("searchbox", {
      name: "Filter by servant, event, or banner",
    });
    fireEvent.change(searchInput, { target: { value: "cu chulainn" } });
    expect(screen.getByText(/No paid sq match/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Show 1 match in All" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));

    // Keyboard shortcuts "/" and Ctrl+K focus the schedule filter input, and Escape clears non-empty text
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(searchInput);
    fireEvent.change(searchInput, { target: { value: "morgan" } });
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect((searchInput as HTMLInputElement).value).toBe("");
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(searchInput);

    // Accent-insensitive search finds Cú Chulainn and shows contextual search-to-planner handoff
    fireEvent.change(searchInput, { target: { value: "cu chulainn" } });
    expect(
      screen.getByText("Avalon Pickup: Morgan & Cú Chulainn (Alter)"),
    ).toBeTruthy();
    expect(screen.queryByText("New Year Campaign 2027")).toBeNull();
    const handoff = screen.getByRole("region", {
      name: "Open search results in planner",
    });
    expect(
      within(handoff)
        .getByRole("link", { name: "Open in planner" })
        .getAttribute("href"),
    ).toBe("/#focus=banner%3Amorgan-2027");

    // Sticky month nav disables empty months under active search
    const monthNav = screen.getByRole("navigation", { name: "Jump to month" });
    expect(within(monthNav).getByRole("link", { name: /May/ })).toBeTruthy();
    expect(within(monthNav).queryByRole("link", { name: /Jan/ })).toBeNull();

    // Clear button resets search input and hides handoff
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getByText("New Year Campaign 2027")).toBeTruthy();
    expect(
      screen.queryByRole("region", { name: "Open search results in planner" }),
    ).toBeNull();
  });

  it("omits key dates strip when a year has no New Year, Paid SQ, Lotto, or current-month entries", () => {
    render(
      <ScheduleLedgerClient
        year={2028}
        years={[2026, 2027, 2028]}
        rows={[
          {
            key: "banner:solo-2028",
            name: "Spring Pickup",
            start: "2028-04-10",
            end: "2028-04-17",
            kind: "Banner",
            official: false,
            status: "PROJECTED",
            ids: [309],
          },
        ]}
        portraits={samplePortraits}
        initialTodayUtc="2026-12-23"
      />,
    );

    expect(screen.queryByRole("region", { name: "2028 key dates" })).toBeNull();
  });

  it("matches servant aliases on /schedule/[year], highlights matched tiles first, and never applies aliases to event titles", () => {
    const aliasPortraits: SchedulePortraits = {
      229: ["Qin Shi Huang", null, "ruler", 5],
      316: ["Oberon", null, "pretender", 5],
      386: ["Altria Caster", null, "berserker", 5],
      284: ["Altria Caster", null, "caster", 5],
      419: ["Mysterious Executor C.I.E.L", null, "moonCancer", 5],
      450: ["Jade Rabbit", null, "moonCancer", 5],
    };
    const aliasRows: ScheduleRow[] = [
      {
        key: "event:altria-festival",
        name: "Altria Celebration Event",
        start: "2027-02-01",
        end: "2027-02-10",
        kind: "Event",
        official: false,
        status: "PROJECTED",
        ids: [],
      },
      {
        key: "banner:oberon-qsh",
        name: "Spring Duo Pickup",
        start: "2027-03-01",
        end: "2027-03-10",
        kind: "Banner",
        official: false,
        status: "PROJECTED",
        ids: [229, 316],
      },
      {
        key: "banner:bakatoria",
        name: "Summer Berserker Pickup",
        start: "2027-07-10",
        end: "2027-07-24",
        kind: "Banner",
        official: false,
        status: "PROJECTED",
        ids: [386],
      },
      {
        key: "banner:castoria",
        name: "Avalon Caster Pickup",
        start: "2027-04-01",
        end: "2027-04-10",
        kind: "Banner",
        official: false,
        status: "PROJECTED",
        ids: [284],
      },
      {
        key: "banner:ciel-summer",
        name: "Summer 2027 Moon Pickup",
        start: "2027-08-15",
        end: "2027-08-29",
        kind: "Banner",
        official: false,
        status: "PROJECTED",
        ids: [419, 450],
      },
    ];

    render(
      <ScheduleLedgerClient
        year={2027}
        years={[2026, 2027, 2028]}
        rows={aliasRows}
        portraits={aliasPortraits}
        initialTodayUtc="2027-01-01"
      />,
    );

    const searchInput = screen.getByRole("searchbox", {
      name: "Filter by servant, event, or banner",
    });

    // Mothman matches Oberon, surfaces Oberon tile first and highlights it, without matching QSH
    fireEvent.change(searchInput, { target: { value: "mothman" } });
    expect(screen.getByText("Spring Duo Pickup")).toBeTruthy();
    expect(screen.queryByText("Summer Berserker Pickup")).toBeNull();
    const duoRow = screen.getByText("Spring Duo Pickup").closest("li")!;
    const tiles = duoRow.querySelectorAll(".schedule-servant-tile");
    expect(tiles[0]?.textContent).toContain("Oberon");
    expect(tiles[0]?.getAttribute("data-matched")).toBe("true");
    expect(tiles[1]?.textContent).toContain("Qin Shi Huang");
    expect(tiles[1]?.getAttribute("data-matched")).toBeNull();

    // Variant alias bakatoria matches only Berserker Altria Caster, not Caster
    fireEvent.change(searchInput, { target: { value: "bakatoria" } });
    expect(screen.getByText("Summer Berserker Pickup")).toBeTruthy();
    expect(screen.queryByText("Avalon Caster Pickup")).toBeNull();

    // Punctuation-heavy alias ciel and Jade Rabbit alias summer shiki both match
    fireEvent.change(searchInput, { target: { value: "ciel" } });
    expect(screen.getByText("Summer 2027 Moon Pickup")).toBeTruthy();
    fireEvent.change(searchInput, { target: { value: "summer shiki" } });
    expect(screen.getByText("Summer 2027 Moon Pickup")).toBeTruthy();

    // Event title containing "Altria" does NOT match Servant alias "artoria"
    fireEvent.change(searchInput, { target: { value: "artoria" } });
    expect(screen.queryByText("Altria Celebration Event")).toBeNull();
    expect(screen.getByText("Avalon Caster Pickup")).toBeTruthy();

    // Year switch links preserve active ?q= alongside ?filter=
    expect(
      screen.getByRole("link", { name: "2028 Schedule" }).getAttribute("href"),
    ).toBe("/schedule/2028?q=artoria");
    fireEvent.click(screen.getByRole("button", { name: /^Banners\b/ }));
    expect(
      screen.getByRole("link", { name: "2028 Schedule" }).getAttribute("href"),
    ).toBe("/schedule/2028?filter=Banners&q=artoria");
  });
});
