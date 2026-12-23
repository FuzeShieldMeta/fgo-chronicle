// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LocalBannerDateRange,
  LocalTimezoneLabel,
} from "~/app/servants/[slug]/_components/local-banner-date";
import {
  ServantBannerList,
  type ServantBannerRow,
} from "~/app/servants/[slug]/_components/servant-banner-list";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleBanners: ServantBannerRow[] = [
  {
    id: "banner-paid-1",
    focusHref: "/?focus=banner%3Apaid-1",
    name: "New Year 2027 Lucky Bag Summoning Campaign",
    startsAtIso: "2027-01-01T04:00:00.000Z",
    endsAtIso: "2027-01-10T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: "Lucky Bag · 15 Paid SQ",
    paid: true,
    cumulativePulls: 20,
    statusLabel: "Projected",
    statusTone: "projected",
  },
  {
    id: "banner-free-1",
    focusHref: "/?focus=banner%3Afree-1",
    name: "Aoko Aozaki Pickup Summon",
    startsAtIso: "2027-04-26T04:00:00.000Z",
    endsAtIso: "2027-05-17T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: null,
    paid: false,
    cumulativePulls: 195,
    rotations: [26, 28].map((day) => ({
      key: String(day),
      startsAtIso: `2027-04-${day}T04:00:00.000Z`,
      endsAtIso: `2027-04-${day + 1}T04:00:00.000Z`,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    })),
    statusLabel: null,
  },
  {
    id: "banner-paid-2",
    focusHref: "/?focus=banner%3Apaid-2",
    name: "10th Anniversary Destiny Order Summon",
    startsAtIso: "2027-07-06T04:00:00.000Z",
    endsAtIso: "2027-07-20T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: "Destiny Order · 30 Paid SQ",
    paid: true,
    cumulativePulls: 310,
    statusLabel: "Official",
    statusTone: "positive",
  },
  {
    id: "banner-paid-3",
    focusHref: "/?focus=banner%3Apaid-3",
    name: "10th Anniversary Lucky Bag Summon",
    startsAtIso: "2027-07-06T04:00:00.000Z",
    endsAtIso: "2027-07-20T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: "Lucky Bag · 15 Paid SQ",
    paid: true,
    cumulativePulls: 310,
    statusLabel: "Official",
    statusTone: "positive",
  },
];

describe("ServantBannerList", () => {
  it("supports All, Standard, and Paid SQ filters, computes gap rows, and links every row to the planner", () => {
    const { container } = render(
      <ServantBannerList
        banners={sampleBanners}
        initialTodayUtc="2026-12-23"
      />,
    );

    const allButton = screen.getByRole("button", { name: "All (4)" });
    const standardButton = screen.getByRole("button", { name: "Standard (1)" });
    const paidButton = screen.getByRole("button", { name: "Paid SQ (3)" });

    expect(allButton.getAttribute("aria-pressed")).toBe("true");
    expect(standardButton.getAttribute("aria-pressed")).toBe("false");
    expect(paidButton.getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).not.toContain("→");

    // Rotations disclosure toggles independently
    const badge = screen.getByText("2 rotations");
    fireEvent.click(badge);
    expect(badge.closest("details")?.open).toBe(true);

    // Paid SQ badges + per-row Plan / View pool links
    expect(screen.getByText("Destiny Order · 30 Paid SQ")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Plan Aoko Aozaki Pickup Summon" })
        .getAttribute("href"),
    ).toBe("/?focus=banner%3Afree-1");
    expect(
      screen
        .getByRole("link", {
          name: "View pool for 10th Anniversary Destiny Order Summon",
        })
        .getAttribute("href"),
    ).toBe("/?focus=banner%3Apaid-2");

    // Duration + savings gap + same-day overlap indicator (no redundant Next rerun suffix)
    expect(screen.queryByText(/Next rerun/)).toBeNull();
    expect(
      screen.getByText(/\+106 days between banners · \+175 pulls earned/),
    ).toBeTruthy();
    expect(screen.getByText("Same day")).toBeTruthy();

    // Filter to Standard (recomputes gap rows -> 0 gaps for 1 row)
    fireEvent.click(standardButton);
    expect(standardButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Aoko Aozaki Pickup Summon")).toBeTruthy();
    expect(
      screen.queryByText("New Year 2027 Lucky Bag Summoning Campaign"),
    ).toBeNull();
    expect(container.querySelectorAll(".servant-gap-row")).toHaveLength(0);

    // Filter to Paid SQ (recomputes gap between Jan 10 and Jul 6 = +177 days · +290 pulls)
    fireEvent.click(paidButton);
    expect(paidButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Aoko Aozaki Pickup Summon")).toBeNull();
    expect(
      screen.getByText(/\+177 days between banners · \+290 pulls earned/),
    ).toBeTruthy();
  });

  it("omits the currency filter when there is only one banner type", () => {
    render(
      <ServantBannerList
        banners={[sampleBanners[1]!]}
        initialTodayUtc="2026-12-23"
      />,
    );

    expect(screen.queryByRole("button", { name: /Standard/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Paid SQ/ })).toBeNull();
    expect(screen.getByText("1 banner")).toBeTruthy();
  });
});

describe("LocalBannerDateRange", () => {
  it("renders UTC during SSR and updates to the visitor timezone on mount", async () => {
    const baseOptions = new Intl.DateTimeFormat("en", {
      timeZone: "UTC",
    }).resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...baseOptions,
      timeZone: "Pacific/Auckland",
    });

    const props = {
      startsAtIso: "2027-01-04T15:00:00.000Z",
      endsAtIso: "2027-01-07T15:00:00.000Z",
      startsAtPrecision: "EXACT" as const,
      endsAtPrecision: "EXACT" as const,
    };

    const ssrHtml = renderToStaticMarkup(
      <div>
        <span data-testid="tz">
          <LocalTimezoneLabel />
        </span>
        <span data-testid="range">
          <LocalBannerDateRange {...props} />
        </span>
      </div>,
    );
    expect(ssrHtml).toContain("UTC");
    expect(ssrHtml).toContain("Jan 4");
    expect(ssrHtml).toContain("7, 2027");

    render(
      <div>
        <span data-testid="tz">
          <LocalTimezoneLabel />
        </span>
        <span data-testid="range">
          <LocalBannerDateRange {...props} />
        </span>
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("range").textContent).toMatch(/Jan 5.*8, 2027/);
      expect(screen.getByTestId("tz").textContent).not.toBe("UTC");
    });
  });
});
