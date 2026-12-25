// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ScheduleLedgerClient,
  type SchedulePortraits,
  type ScheduleRow,
} from "~/app/schedule/[year]/_components/schedule-ledger-client";
import { serialiseScheduleTime } from "~/app/timeline/_lib/schedule-date";

afterEach(cleanup);

const ARTWORK_BASE =
  "https://project.supabase.co/storage/v1/object/public/servant-thumbnails";
const VALID_BANNER_PATH = `/banners/${"a".repeat(64)}.webp`;

const portraits: SchedulePortraits = {};

const rows: ScheduleRow[] = [
  {
    key: "event:ended-flagship",
    name: "Ended Flagship Event 2027",
    start: serialiseScheduleTime(new Date("2026-01-01T08:00:00.000Z"), "EXACT"),
    end: serialiseScheduleTime(new Date("2026-01-15T07:59:00.000Z"), "EXACT"),
    kind: "Event",
    official: true,
    status: "OFFICIAL",
    artwork: VALID_BANNER_PATH,
    wikiUrl:
      "https://fategrandorder.fandom.com/wiki/Ended_Flagship_Event_2027/US",
    ids: [],
  },
  {
    key: "event:upcoming-minor",
    name: "Minor Login Campaign 2027",
    start: serialiseScheduleTime(new Date("2026-03-01T08:00:00.000Z"), "EXACT"),
    end: serialiseScheduleTime(new Date("2026-03-08T07:59:00.000Z"), "EXACT"),
    kind: "Event",
    official: false,
    status: "PROJECTED",
    ids: [],
  },
];

describe("ScheduleLedgerClient event banner artwork and Fandom Wiki links", () => {
  it("renders 456x134 artwork with lazy/async/alt='', dims ended rows, leaves minor events text-only, and collapses cleanly on error", () => {
    render(
      <ScheduleLedgerClient
        year={2026}
        years={[2026, 2027]}
        rows={rows}
        portraits={portraits}
        artworkBase={ARTWORK_BASE}
        initialTodayUtc="2026-02-01"
      />,
    );

    const flagshipRow = screen
      .getByText("Ended Flagship Event 2027")
      .closest("li")!;
    expect(flagshipRow.getAttribute("data-ended")).toBe("true");

    // Upgraded Event CTA reads "Rewards"
    const ctaLink = within(flagshipRow).getByRole("link", {
      name: "View Ended Flagship Event 2027 rewards in planner",
    });
    expect(ctaLink.textContent).toBe("Rewards");
    expect(ctaLink.getAttribute("href")).toBe("/#focus=event%3Aended-flagship");

    // Inline Fandom Wiki link in submeta with event-specific aria-label
    const wikiLink = within(flagshipRow).getByRole("link", {
      name: "Ended Flagship Event 2027 - FGO Fandom Wiki (opens in a new tab)",
    });
    expect(wikiLink.getAttribute("href")).toBe(
      "https://fategrandorder.fandom.com/wiki/Ended_Flagship_Event_2027/US",
    );
    expect(wikiLink.getAttribute("target")).toBe("_blank");
    expect(wikiLink.getAttribute("rel")).toBe("noopener noreferrer");

    // 456x134 event banner artwork with decorative alt=""
    const bannerImg = flagshipRow.querySelector(
      "img.schedule-event-artwork-img",
    );
    expect(bannerImg).not.toBeNull();
    expect(bannerImg?.getAttribute("width")).toBe("456");
    expect(bannerImg?.getAttribute("height")).toBe("134");
    expect(bannerImg?.getAttribute("loading")).toBe("lazy");
    expect(bannerImg?.getAttribute("decoding")).toBe("async");
    expect(bannerImg?.getAttribute("alt")).toBe("");

    // Minor campaign without artwork has zero placeholder boxes or wiki link
    const minorRow = screen
      .getByText("Minor Login Campaign 2027")
      .closest("li")!;
    expect(minorRow.querySelector(".schedule-event-artwork")).toBeNull();
    expect(minorRow.querySelector(".schedule-wiki-btn")).toBeNull();

    // Image load error collapses artwork container cleanly to null
    fireEvent.error(bannerImg!);
    expect(flagshipRow.querySelector(".schedule-event-artwork")).toBeNull();
  });
});
