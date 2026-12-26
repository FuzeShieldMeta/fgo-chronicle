// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  evaluateLuckyBagPool,
  formatPoolOddsPercent,
  rankLuckyBagPools,
} from "~/shared/banner-format";
import { normaliseServantClassName } from "~/shared/featured-servants";
import { reviewedPaidBannersManifestSchema } from "~/shared/paid-banner-manifest";
import { destinyOrderExportFilename } from "~/app/timeline/_lib/destiny-order-export";
import {
  PaidCampaignDetails,
  type PaidCampaignEntry,
} from "~/app/timeline/_components/paid-campaign-details";
import manifestJson from "../../data/reviewed-paid-banners.json";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
});

afterEach(() => {
  cleanup();
  if (
    typeof window !== "undefined" &&
    typeof window.localStorage?.clear === "function"
  ) {
    window.localStorage.clear();
  }
});

describe("banner-format dynamic probability math", () => {
  it("computes dynamic odds for 7-slot, 9-slot, and 3-servant Beast Order pools", () => {
    expect(formatPoolOddsPercent(7)).toBe("14.3%");
    expect(formatPoolOddsPercent(9)).toBe("11.1%");
    expect(formatPoolOddsPercent(3)).toBe("33.3%");
    expect(formatPoolOddsPercent(8)).toBe("12.5%");
  });

  it("ranks Lucky Bag pools by wantPct DESC, acceptablePct DESC, then pool size ASC", () => {
    const pools = [
      { id: "large", ssrServantIds: [1, 2, 3, 4] },
      { id: "small", ssrServantIds: [1, 2] },
      { id: "best", ssrServantIds: [5, 6] },
    ];
    const ratings = {
      1: "want" as const,
      5: "want" as const,
      6: "want" as const,
    };
    const ranked = rankLuckyBagPools(pools, ratings);
    expect(ranked.map((p) => p.id)).toEqual(["best", "small", "large"]);
    expect(
      evaluateLuckyBagPool([1, 2, 3, 4], { 1: "want", 2: "okay", 3: "skip" }),
    ).toMatchObject({
      wantPct: 25,
      acceptablePct: 50,
      skipPct: 25,
    });
  });

  it("validates data/reviewed-paid-banners.json cleanly", () => {
    const parsed = reviewedPaidBannersManifestSchema.safeParse(manifestJson);
    expect(parsed.success).toBe(true);
  });

  it("normalises raw Atlas Academy class keys and builds Destiny Order filenames", () => {
    expect(normaliseServantClassName("beastEresh")).toBe("Beast");
    expect(normaliseServantClassName("unBeast")).toBe("Beast");
    expect(normaliseServantClassName("unBeastOlgaMarie")).toBe("Beast");
    expect(normaliseServantClassName("moonCancer")).toBe("Moon Cancer");
    expect(normaliseServantClassName("alterEgo")).toBe("Alter Ego");
    expect(normaliseServantClassName("Saber")).toBe("Saber");

    expect(
      destinyOrderExportFilename(
        "10th Anniversary Destiny Order Summon (Seven Classes)",
        2027,
      ),
    ).toBe("fgo-chronicle-destiny-order-seven-classes-2027.png");
    expect(
      destinyOrderExportFilename(
        "11th Anniversary Destiny Order Summon (Extra Classes)",
        2028,
      ),
    ).toBe("fgo-chronicle-destiny-order-extra-classes-2028.png");
  });
});

describe("PaidCampaignDetails", () => {
  const beastOrder: PaidCampaignEntry = {
    key: "banner:beast-order",
    campaignKey: "paid:na:2028-11th-anniv-beast-order",
    name: "11th Anniversary Beast Order Summon",
    startsAt: new Date("2028-07-04T04:00:00Z"),
    endsAt: new Date("2028-07-18T03:59:59Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    format: "LUCKY_BAG",
    paidSqCost: 30,
    sourceUrl: "https://news.fate-go.jp/2026/11th_beast_order/",
    paidPools: [
      {
        id: "pool-beast",
        sourceKey: "pool:beast",
        label: "Beast SSRs",
        groupTag: null,
        slotIndex: null,
        sortOrder: 1,
        servants: [
          {
            id: 377,
            name: "Sodom's Beast/Draco",
            rarity: 5,
            className: "Beast",
          },
          { id: 417, name: "Ereshkigal", rarity: 5, className: "beastEresh" },
          {
            id: 444,
            name: "U-Olga Marie",
            rarity: 5,
            className: "unBeastOlgaMarie",
          },
        ],
      },
    ],
  };

  it("renders 1-pool Beast Order (30 Paid SQ, 33.3% each) without an Evaluate tab or Free-SQ Plan button", () => {
    render(
      <PaidCampaignDetails
        entry={beastOrder}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("30 Paid SQ")).toBeTruthy();
    expect(screen.getByText(/1 pool · Excluded from SQ forecast/)).toBeTruthy();
    expect(screen.getByText(/3 SSRs · 33\.3% each/)).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Evaluate" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Plan$/ })).toBeNull();
  });

  it("freezes GSSR Evaluate pool order while clicking and re-sorts on demand", () => {
    const gssr: PaidCampaignEntry = {
      ...beastOrder,
      key: "banner:gssr",
      campaignKey: "paid:na:2027-ny",
      name: "New Year 2027 Lucky Bag",
      paidSqCost: 15,
      paidPools: [
        {
          id: "p1",
          sourceKey: "p1",
          label: "Pool Alpha",
          groupTag: "Class",
          slotIndex: null,
          sortOrder: 1,
          servants: [
            { id: 10, name: "Alpha One", rarity: 5, className: "Saber" },
            { id: 11, name: "Alpha Two", rarity: 5, className: "Saber" },
          ],
        },
        {
          id: "p2",
          sourceKey: "p2",
          label: "Pool Beta",
          groupTag: "Class",
          slotIndex: null,
          sortOrder: 2,
          servants: [
            { id: 20, name: "Beta One", rarity: 5, className: "Archer" },
            { id: 21, name: "Beta Two", rarity: 5, className: "Archer" },
          ],
        },
      ],
    };

    const { container } = render(
      <PaidCampaignDetails
        entry={gssr}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Evaluate" }));
    fireEvent.click(screen.getByRole("button", { name: /Beta One: unrated/ }));
    expect(
      screen.getByText(/Want 50\.0% \(1\/2\) · Want \+ Okay 50\.0%.*1 unrated/),
    ).toBeTruthy();
    expect(
      container.querySelector('.paid-rating-tag[data-rating="want"]')
        ?.textContent,
    ).toBe("Want");

    // Order stays frozen in default order while rating
    const poolTitlesBefore = Array.from(
      container.querySelectorAll(".paid-pool-header strong"),
    ).map((el) => el.textContent);
    expect(poolTitlesBefore).toEqual(["Pool Alpha", "Pool Beta"]);

    // Explicit Sort by Want % moves Pool Beta to the top
    fireEvent.click(screen.getByRole("button", { name: "Sort by Want %" }));
    const poolTitlesAfter = Array.from(
      container.querySelectorAll(".paid-pool-header strong"),
    ).map((el) => el.textContent);
    expect(poolTitlesAfter).toEqual(["Pool Beta", "Pool Alpha"]);
  });

  it("renders 7-slot Destiny Order picker with sibling switcher, full-span 7th slot, and export guard", () => {
    const onSelectSibling = vi.fn();
    const destiny: PaidCampaignEntry = {
      ...beastOrder,
      key: "banner:do-seven",
      campaignKey: "paid:na:2027-do-seven",
      name: "10th Anniversary Destiny Order Summon (Seven Classes)",
      format: "DESTINY_ORDER",
      paidSqCost: 30,
      siblingGroupKey: "anniv-10-destiny-order",
      paidPools: Array.from({ length: 7 }, (_, i) => ({
        id: `slot-${i + 1}`,
        sourceKey: `slot-${i + 1}`,
        label: `Class ${i + 1}`,
        groupTag: null,
        slotIndex: i + 1,
        sortOrder: i + 1,
        servants: [
          {
            id: 100 + i,
            name: `Servant ${i + 1}`,
            rarity: 5,
            className: `Class ${i + 1}`,
          },
        ],
      })),
    };

    const { container } = render(
      <PaidCampaignDetails
        entry={destiny}
        timeZone="UTC"
        today="2026-12-04"
        siblingCampaign={{
          key: "banner:do-extra",
          name: "10th Anniversary Destiny Order Summon (Extra Classes)",
        }}
        onSelectSibling={onSelectSibling}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("30 Paid SQ")).toBeTruthy();
    expect(
      screen.getByText(/Pick 7 · 1 guaranteed · Excluded from SQ forecast/),
    ).toBeTruthy();

    // All 7 slots render in the 2-column grid with the 7th slot spanning full width
    const slots = container.querySelectorAll(".paid-destiny-slot");
    expect(slots).toHaveLength(7);
    expect(slots[6]?.getAttribute("data-full-span")).toBe("true");

    // Export PNG is disabled at 0 slots and enabled once at least 1 slot is selected
    const exportBtn = screen.getByRole("button", { name: "Export PNG" });
    expect((exportBtn as HTMLButtonElement).disabled).toBe(true);
    expect(exportBtn.getAttribute("title")).toBe(
      "Select at least 1 slot to export",
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /Also running: 10th Anniversary Destiny Order Summon \(Extra Classes\)/,
      }),
    );
    expect(onSelectSibling).toHaveBeenCalledWith("banner:do-extra");

    fireEvent.click(screen.getByRole("button", { name: /Class 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Servant 1" }));
    expect(screen.getByText("1 / 7")).toBeTruthy();
    expect((exportBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows graceful fallback when a future Paid campaign has no curated pools yet", () => {
    render(
      <PaidCampaignDetails
        entry={{ ...beastOrder, paidPools: [] }}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/Pool lineup not yet curated/)).toBeTruthy();
  });

  it("requires confirmation to reset GSSR ratings, scopes to the current campaign, and restores canonical pool order", () => {
    const onChangeGssrRatings = vi.fn();
    const { container } = render(
      <PaidCampaignDetails
        entry={{
          ...beastOrder,
          paidPools: [
            {
              id: "pool-1",
              sourceKey: "pool-1",
              label: "Pool Alpha",
              groupTag: null,
              slotIndex: 0,
              sortOrder: 0,
              servants: [
                {
                  id: 101,
                  name: "Servant Alpha",
                  className: "Saber",
                  rarity: 5,
                },
              ],
            },
            {
              id: "pool-2",
              sourceKey: "pool-2",
              label: "Pool Beta",
              groupTag: null,
              slotIndex: 1,
              sortOrder: 1,
              servants: [
                {
                  id: 202,
                  name: "Servant Beta",
                  className: "Archer",
                  rarity: 5,
                },
              ],
            },
          ],
        }}
        timeZone="UTC"
        today="2026-12-04"
        gssrRatings={{ "202": "want", "999": "want" }}
        onChangeGssrRatings={onChangeGssrRatings}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Evaluate" }));
    fireEvent.click(screen.getByRole("button", { name: "Sort by Want %" }));
    expect(
      Array.from(container.querySelectorAll(".paid-pool-header strong")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["Pool Beta", "Pool Alpha"]);

    fireEvent.click(screen.getByRole("button", { name: "Reset ratings" }));
    expect(onChangeGssrRatings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChangeGssrRatings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reset ratings" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm reset" }));
    expect(onChangeGssrRatings).toHaveBeenCalledWith({ "999": "want" });
    expect(
      Array.from(container.querySelectorAll(".paid-pool-header strong")).map(
        (el) => el.textContent,
      ),
    ).toEqual(["Pool Alpha", "Pool Beta"]);
  });

  it("displays roll limit and total Paid SQ cap for multi-roll Lucky Bag campaigns", () => {
    render(
      <PaidCampaignDetails
        entry={{
          ...beastOrder,
          paidSqCost: 15,
          paidMaxSummons: 2,
          paidPools: [
            {
              id: "pool-a",
              sourceKey: "pool:a",
              label: "RED · Pool 1",
              groupTag: "RED",
              slotIndex: null,
              sortOrder: 0,
              servants: beastOrder.paidPools![0]!.servants.slice(0, 1),
            },
            {
              id: "pool-b",
              sourceKey: "pool:b",
              label: "WHITE · Pool 2",
              groupTag: "WHITE",
              slotIndex: null,
              sortOrder: 1,
              servants: beastOrder.paidPools![0]!.servants.slice(1, 2),
            },
          ],
        }}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("15 Paid SQ × 2 rolls")).toBeTruthy();
    expect(
      screen.getByText(
        /\(30 Paid SQ max · 1 roll per group\) · 2 pools · Excluded from SQ forecast/,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Evaluate" }));
    expect(screen.getByText(/\(1 per group, 15 Paid SQ each\)\./)).toBeTruthy();
  });

  it("renders split base and variant names inside Lucky Bag Pools and Evaluate portrait tiles", () => {
    const { container } = render(
      <PaidCampaignDetails
        entry={{
          ...beastOrder,
          paidSqCost: 15,
          paidPools: [
            {
              id: "pool-1",
              sourceKey: "pool-1",
              label: "Extra Pool",
              groupTag: null,
              slotIndex: null,
              sortOrder: 0,
              servants: [
                {
                  id: 301,
                  name: "Artoria Caster (Berserker)",
                  className: "Berserker",
                  rarity: 5,
                },
              ],
            },
            {
              id: "pool-2",
              sourceKey: "pool-2",
              label: "Knight Pool",
              groupTag: null,
              slotIndex: null,
              sortOrder: 1,
              servants: [
                {
                  id: 302,
                  name: "Melusine",
                  className: "Lancer",
                  rarity: 5,
                },
              ],
            },
          ],
        }}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );

    expect(container.querySelector(".paid-portrait-base")?.textContent).toBe(
      "Artoria Caster",
    );
    expect(container.querySelector(".paid-portrait-variant")?.textContent).toBe(
      "(Berserker)",
    );

    fireEvent.click(screen.getByRole("tab", { name: "Evaluate" }));
    expect(container.querySelector(".paid-portrait-base")?.textContent).toBe(
      "Artoria Caster",
    );
    expect(container.querySelector(".paid-portrait-variant")?.textContent).toBe(
      "(Berserker)",
    );
  });

  it("traps Escape inside the Destiny Order picker, exposes ARIA disclosure attributes, and handles Clear confirmation and search Clear", () => {
    const parentKeyDown = vi.fn();
    const destinyEntry: PaidCampaignEntry = {
      ...beastOrder,
      key: "banner:destiny-test",
      campaignKey: "paid:na:2027-destiny-test",
      name: "10th Anniversary Destiny Order Summon",
      format: "DESTINY_ORDER",
      paidSqCost: 30,
      paidPools: [
        {
          id: "slot-0",
          sourceKey: "destiny:slot:0",
          label: "Extra",
          groupTag: null,
          slotIndex: 0,
          sortOrder: 0,
          servants: [
            { id: 401, name: "Ereshkigal", className: "Beast", rarity: 5 },
            { id: 402, name: "U-Olga Marie", className: "Beast", rarity: 5 },
          ],
        },
      ],
    };

    const { container } = render(
      <div onKeyDown={parentKeyDown}>
        <PaidCampaignDetails
          entry={destinyEntry}
          timeZone="UTC"
          today="2026-12-04"
          destinyOrderPicks={{ "destiny:slot:0": 401 }}
          onChangeDestinyOrderPicks={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );

    const slotButton = screen.getByRole("button", { name: /^Extra/i });
    expect(slotButton.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(slotButton);
    expect(slotButton.getAttribute("aria-expanded")).toBe("true");
    const picker = screen.getByRole("region", { name: "Pick Extra" });
    expect(slotButton.getAttribute("aria-controls")).toBe(picker.id);
    expect(document.activeElement).toBe(picker);
    expect(picker.querySelector("h3")?.textContent).toBe("Select Extra");

    // Slot search Clear button resets the search input
    const searchInput = screen.getByLabelText("Search Extra servants");
    fireEvent.change(searchInput, { target: { value: "Eresh" } });
    const searchClear = screen.getByRole("button", {
      name: "Clear Extra search",
    });
    fireEvent.click(searchClear);
    expect((searchInput as HTMLInputElement).value).toBe("");

    // Pressing Escape inside the picker closes only the picker without bubbling
    fireEvent.keyDown(picker, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Pick Extra" })).toBeNull();
    expect(parentKeyDown).not.toHaveBeenCalled();

    // Clear -> Cancel -> Clear -> Confirm clear
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("button", { name: "Confirm clear" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Confirm clear" })).toBeNull();

    // Re-open picker then confirm clear closes picker as well
    fireEvent.click(slotButton);
    expect(container.querySelector(".paid-slot-picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm clear" }));
    expect(container.querySelector(".paid-slot-picker")).toBeNull();
  });

  it("opens in-app Search from GSSR Pools and Destiny Order Browse slots, falling back to internal servant routes without Atlas links", () => {
    const onSearchServant = vi.fn();
    const { rerender, container } = render(
      <PaidCampaignDetails
        entry={beastOrder}
        timeZone="UTC"
        today="2026-12-04"
        onSearchServant={onSearchServant}
        onClose={vi.fn()}
      />,
    );

    const poolButton = screen.getByRole("button", {
      name: /Search upcoming banners for Ereshkigal/i,
    });
    fireEvent.click(poolButton);
    expect(onSearchServant).toHaveBeenCalledWith("Ereshkigal Beast");
    expect(container.querySelector('a[href*="atlasacademy.io"]')).toBeNull();

    rerender(
      <PaidCampaignDetails
        entry={beastOrder}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );
    const fallbackLink = screen.getByRole("link", {
      name: /Ereshkigal: upcoming NA banners/i,
    });
    expect(fallbackLink.getAttribute("href")).toBe("/servants/417-ereshkigal");
    expect(fallbackLink.getAttribute("target")).toBeNull();
    expect(container.querySelector('a[href*="atlasacademy.io"]')).toBeNull();

    // Destiny Order Browse slots also calls onSearchServant without Atlas links
    onSearchServant.mockClear();
    rerender(
      <PaidCampaignDetails
        entry={{ ...beastOrder, format: "DESTINY_ORDER" }}
        timeZone="UTC"
        today="2026-12-04"
        onSearchServant={onSearchServant}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: /Browse slots/i }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /Search upcoming banners for Ereshkigal/i,
      }),
    );
    expect(onSearchServant).toHaveBeenCalledWith("Ereshkigal Beast");
    expect(container.querySelector('a[href*="atlasacademy.io"]')).toBeNull();
  });

  it("shows explicit empty-state recovery and Clear buttons in Destiny Order Browse and Build slot picker", () => {
    render(
      <PaidCampaignDetails
        entry={{ ...beastOrder, format: "DESTINY_ORDER" }}
        timeZone="UTC"
        today="2026-12-04"
        onClose={vi.fn()}
      />,
    );

    // Build slot picker empty state
    fireEvent.click(screen.getByRole("button", { name: /Beast SSRs/i }));
    const slotInput = screen.getByRole<HTMLInputElement>("searchbox", {
      name: /Search Beast SSRs servants/i,
    });
    fireEvent.change(slotInput, { target: { value: "zzzzz" } });
    expect(screen.getByText(/No Beast SSRs Servants match/i)).toBeTruthy();
    // First Escape clears the search query without closing the slot picker
    fireEvent.keyDown(slotInput, { key: "Escape" });
    expect(slotInput.value).toBe("");
    expect(
      screen.getByRole("searchbox", { name: /Search Beast SSRs servants/i }),
    ).toBeTruthy();
    fireEvent.change(slotInput, { target: { value: "zzzzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(slotInput.value).toBe("");
    expect(document.activeElement).toBe(slotInput);

    // Browse slots empty state + Clear button
    fireEvent.click(screen.getByRole("tab", { name: /Browse slots/i }));
    const browseInput = screen.getByRole<HTMLInputElement>("searchbox", {
      name: "Find a servant",
    });
    fireEvent.change(browseInput, { target: { value: "zzzzz" } });
    expect(screen.getByText(/No slots match/i)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear servant search" }),
    );
    expect(browseInput.value).toBe("");
    expect(document.activeElement).toBe(browseInput);
  });
});
