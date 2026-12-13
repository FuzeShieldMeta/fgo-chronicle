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
    id: "banner-free-1",
    name: "Aoko Aozaki Pickup Summon",
    startsAtIso: "2027-04-26T04:00:00.000Z",
    endsAtIso: "2027-05-17T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: null,
    paid: false,
    rotations: [26, 28].map((day) => ({
      key: String(day),
      startsAtIso: `2027-04-${day}T04:00:00.000Z`,
      endsAtIso: `2027-04-${day + 1}T04:00:00.000Z`,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    })),
    statusLabel: "Projected",
  },
  {
    id: "banner-paid-1",
    name: "New Year 2027 Lucky Bag Summoning Campaign",
    startsAtIso: "2027-01-01T04:00:00.000Z",
    endsAtIso: "2027-01-10T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: "Lucky Bag · Paid SQ",
    paid: true,
    statusLabel: "Projected",
  },
  {
    id: "banner-paid-2",
    name: "10th Anniversary Destiny Order Summon",
    startsAtIso: "2027-07-06T04:00:00.000Z",
    endsAtIso: "2027-07-20T03:59:00.000Z",
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    formatLabel: "Destiny Order · Paid SQ",
    paid: true,
    statusLabel: "Confirmed",
    statusTone: "positive",
  },
];

describe("ServantBannerList", () => {
  it("toggles between All and Standard when paid banners are present and reserves format pills for Paid SQ", () => {
    render(<ServantBannerList banners={sampleBanners} />);

    const allButton = screen.getByRole("button", { name: "All (3)" });
    const standardButton = screen.getByRole("button", { name: "Standard (1)" });

    const badge = screen.getByText("2 rotations");
    fireEvent.click(badge);
    expect(badge.closest("details")?.open).toBe(true);
    expect(allButton.getAttribute("aria-pressed")).toBe("true");
    expect(standardButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Aoko Aozaki Pickup Summon")).toBeTruthy();
    expect(
      screen.getByText("New Year 2027 Lucky Bag Summoning Campaign"),
    ).toBeTruthy();
    expect(screen.getByText("Lucky Bag · Paid SQ")).toBeTruthy();

    fireEvent.click(standardButton);

    expect(standardButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Aoko Aozaki Pickup Summon")).toBeTruthy();
    expect(
      screen.queryByText("New Year 2027 Lucky Bag Summoning Campaign"),
    ).toBeNull();
    expect(
      screen.queryByText("10th Anniversary Destiny Order Summon"),
    ).toBeNull();
  });

  it("omits the currency filter when there are no Paid SQ banners", () => {
    render(<ServantBannerList banners={[sampleBanners[0]!]} />);

    expect(screen.queryByRole("button", { name: /Standard/ })).toBeNull();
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
