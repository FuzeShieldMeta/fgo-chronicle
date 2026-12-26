// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  emptyServantRosterFilters,
  servantMatchesRosterFilters,
} from "~/shared/featured-servants";
import { BannerCampaignDetails } from "~/app/timeline/_components/banner-campaign-details";
import {
  groupTimelineCampaigns,
  type CampaignPickup,
  type CampaignEntry,
} from "~/app/timeline/_lib/banner-campaign";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
});

afterEach(cleanup);

const featured = Array.from({ length: 367 }, (_, i) => ({
  servant: {
    id: i + 1,
    name: i === 366 ? "Unique target" : "Servant " + (i + 1),
    className: i % 2 ? "Archer" : "Saber",
    rarity: i % 2 ? 4 : 5,
    thumbnailUrl: null,
  },
  soloRateUp: true,
}));

it("filters an All Servants-sized roster by name, class and rarity without changing source members", () => {
  const byName = featured.filter(({ servant }) =>
    servantMatchesRosterFilters(servant, {
      ...emptyServantRosterFilters,
      query: "unique target",
    }),
  );
  expect(byName).toHaveLength(1);
  expect(
    featured.filter(({ servant }) =>
      servantMatchesRosterFilters(servant, {
        ...emptyServantRosterFilters,
        query: "unique target",
        className: "Archer",
      }),
    ),
  ).toHaveLength(0);
  expect(
    featured.filter(({ servant }) =>
      servantMatchesRosterFilters(servant, {
        ...emptyServantRosterFilters,
        rarity: "4",
      }),
    ),
  ).toHaveLength(183);
  expect(featured).toHaveLength(367);
});

function pickup(
  id: string,
  start: string,
  servants: Pick<(typeof featured)[number], "servant">[] = featured.slice(0, 1),
): CampaignPickup {
  return {
    id,
    key: `banner:${id}`,
    name: `Campaign: ${id}`,
    kind: "BANNER",
    category: "SUMMONING_CAMPAIGN",
    campaignKey: "campaign:test",
    campaignName: null,
    startsAt: new Date(start),
    endsAt: new Date("2026-12-01T03:59Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "OFFICIAL",
    family: null,
    sourceUrl: "https://webview.fate-go.us/2026/1107_test_pu/",
    sourceRegion: "NA",
    updatedAt: new Date(),
    confidence: null,
    featuredServants: servants.map((x) => x.servant),
  };
}

function view(
  pickups: CampaignPickup[],
  onPlan = vi.fn().mockResolvedValue(true),
  today = "2026-11-11",
) {
  const entry = groupTimelineCampaigns(pickups)[0] as CampaignEntry & {
    kind: "BANNER";
  };
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today={today}
      endDay="2028-11-11"
      selectedKey={pickups[1]?.key ?? pickups[0]!.key}
      onClose={vi.fn()}
      onPlan={onPlan}
    />,
  );
  return onPlan;
}

it("plans directly from each pickup row with the highest-rarity servant and no aggregate rate label", async () => {
  const a = pickup("a", "2026-11-07T12:00Z");
  const b = pickup("b", "2026-11-25T04:00Z", featured.slice(1, 2));
  const onPlan = view([a, b]);
  fireEvent.click(
    screen.getByRole("button", { name: "Plan summons on Campaign: b" }),
  );
  await waitFor(() => expect(onPlan).toHaveBeenCalledExactlyOnceWith(b, 2));
  expect(screen.queryByText("Solo rate-up")).toBeNull();
  expect(screen.queryByText("Shared rate-up")).toBeNull();
});

it("disables ended pickups and provides a retryable error when planning navigation fails", async () => {
  const a = {
    ...pickup("ended", "2026-11-01"),
    endsAt: new Date("2026-11-02"),
  };
  const b = pickup("later", "2026-11-25T04:00Z");
  const onPlan = view([a, b], vi.fn().mockResolvedValue(false));
  expect(
    screen
      .getByRole("button", { name: "Plan summons on Campaign: ended" })
      .hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Plan summons on Campaign: later" }),
  );
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Could not open"),
  );
  expect(onPlan).toHaveBeenCalledExactlyOnceWith(b, 1);
});

it("pins pickup dates, preserves the preview after pointer exit and clears it without planning", async () => {
  const a = pickup("a", "2026-11-07T12:00Z");
  const b = pickup("b", "2026-11-25T04:00Z", featured.slice(1, 2));
  const entry = groupTimelineCampaigns([a, b])[0] as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  const onPlan = vi.fn();
  const onClose = vi.fn();
  const { unmount } = render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={onClose}
      onPlan={onPlan}
      onPreview={onPreview}
    />,
  );
  const datesB = screen.getByRole("button", {
    name: "Show pickup dates for Campaign: b",
  });
  fireEvent.click(datesB);
  await waitFor(() =>
    expect(onPreview).toHaveBeenLastCalledWith({
      campaignKey: entry.key,
      pickupKeys: [b.key],
    }),
  );
  fireEvent.pointerLeave(datesB.closest("li")!);
  expect(onPreview).toHaveBeenLastCalledWith(
    expect.objectContaining({ pickupKeys: [b.key] }),
  );
  fireEvent.keyDown(screen.getByRole("complementary"), { key: "Escape" });
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
  expect(onClose).not.toHaveBeenCalled();
  expect(onPlan).not.toHaveBeenCalled();

  const datesA = screen.getByRole("button", {
    name: "Show pickup dates for Campaign: a",
  });
  fireEvent.click(datesA);
  fireEvent.click(datesA);
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
  unmount();
  expect(onPreview).toHaveBeenLastCalledWith(null);
});

it("shows Edit plan only on the planned pickup and never on sibling pickups sharing a campaignKey", () => {
  const a = pickup("a", "2026-11-07T12:00Z");
  const b = pickup("b", "2026-11-25T04:00Z");
  const entry = groupTimelineCampaigns([a, b])[0] as CampaignEntry & {
    kind: "BANNER";
  };

  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      plannedBannerKeys={new Set([a.key, entry.key])}
      onClose={vi.fn()}
      onPlan={vi.fn()}
    />,
  );

  expect(
    screen.getByRole("button", { name: "Edit summon plan on Campaign: a" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Plan summons on Campaign: b" }),
  ).toBeTruthy();
});

it("previews a pickup interval on hover and clears it on pointer exit without opening a plan", async () => {
  const a = pickup("a", "2026-11-07T12:00Z");
  const b = pickup("b", "2026-11-25T04:00Z");
  const entry = groupTimelineCampaigns([a, b])[0] as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  const onPlan = vi.fn();
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={onPlan}
      onPreview={onPreview}
    />,
  );
  const row = screen
    .getByRole("button", { name: "Show pickup dates for Campaign: a" })
    .closest("li")!;
  fireEvent.pointerEnter(row);
  await waitFor(() =>
    expect(onPreview).toHaveBeenLastCalledWith({
      campaignKey: entry.key,
      pickupKeys: [a.key],
    }),
  );
  fireEvent.pointerLeave(row);
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
  expect(onPlan).not.toHaveBeenCalled();
});

it("keeps a keyboard preview when the pointer leaves and supports one verified pickup", async () => {
  const only = pickup("only", "2026-11-25T04:00Z");
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={vi.fn()}
      onPreview={onPreview}
    />,
  );
  const button = screen.getByRole("button", {
    name: "Show pickup dates for Campaign: only",
  });
  await act(async () => button.focus());
  await waitFor(() =>
    expect(onPreview).toHaveBeenLastCalledWith({
      campaignKey: entry.key,
      pickupKeys: [only.key],
    }),
  );
  fireEvent.pointerLeave(button.closest("li")!);
  expect(onPreview).toHaveBeenLastCalledWith({
    campaignKey: entry.key,
    pickupKeys: [only.key],
  });
  await act(async () => button.blur());
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
});

it("keeps the keyboard preview while focus moves within a pickup row and clears it only after leaving", async () => {
  const only = pickup("only", "2026-11-25T04:00Z");
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={vi.fn()}
      onPreview={onPreview}
    />,
  );
  const button = screen.getByRole("button", {
    name: "Show pickup dates for Campaign: only",
  });
  const link = button.closest("li")!.querySelector("a")!;
  await act(async () => link.focus());
  await waitFor(() =>
    expect(onPreview).toHaveBeenLastCalledWith({
      campaignKey: entry.key,
      pickupKeys: [only.key],
    }),
  );
  const calls = onPreview.mock.calls.length;
  await act(async () => button.focus());
  expect(
    onPreview.mock.calls.slice(calls).every(([preview]) => preview !== null),
  ).toBe(true);
  await act(async () => button.blur());
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
});

it("lets Escape propagate to close the sheet when a preview is only focused, not pinned", async () => {
  const only = pickup("only", "2026-11-25T04:00Z");
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  const onParentEscape = vi.fn();
  render(
    <div
      onKeyDown={(event) => {
        if (event.key === "Escape") onParentEscape();
      }}
    >
      <BannerCampaignDetails
        entry={entry}
        timeZone="UTC"
        today="2026-11-11"
        endDay="2028-11-11"
        selectedKey={null}
        onClose={vi.fn()}
        onPlan={vi.fn()}
        onPreview={vi.fn()}
      />
    </div>,
  );
  const button = screen.getByRole("button", {
    name: "Show pickup dates for Campaign: only",
  });
  await act(async () => button.focus());
  fireEvent.keyDown(button, { key: "Escape" });
  expect(onParentEscape).toHaveBeenCalledOnce();
});

it("keeps status and date facts visible without changing sidebar content when hovering a pickup", async () => {
  const only = pickup("only", "2026-11-25T04:00Z");
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={vi.fn()}
      onPreview={onPreview}
    />,
  );
  const panel = screen.getByRole("complementary");
  const before = panel.textContent;
  const row = screen
    .getByRole("button", { name: "Show pickup dates for Campaign: only" })
    .closest("li")!;
  expect(
    panel.querySelectorAll(
      ".timeline-campaign-meta-bar [data-status=OFFICIAL]",
    ),
  ).toHaveLength(1);
  expect(within(panel).getByText("Starts")).toBeTruthy();
  expect(within(panel).getByText("Ends")).toBeTruthy();
  fireEvent.pointerEnter(row);
  await waitFor(() =>
    expect(onPreview).toHaveBeenLastCalledWith({
      campaignKey: entry.key,
      pickupKeys: [only.key],
    }),
  );
  expect(panel.textContent).toBe(before);
  expect(screen.queryByRole("button", { name: "Clear preview" })).toBeNull();
});

it("shows each pickup roster with Atlas links while retaining distinct pickup statuses and planning targets", async () => {
  const a = pickup("a", "2026-11-07T12:00Z");
  const b = {
    ...pickup("b", "2026-11-25T04:00Z", featured.slice(1, 2)),
    status: "PROJECTED" as const,
  };
  const entry = groupTimelineCampaigns([a, b])[0] as CampaignEntry & {
    kind: "BANNER";
  };
  const onPlan = vi.fn().mockResolvedValue(true);
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={onPlan}
    />,
  );
  expect(screen.getByText("Varies by pickup")).toBeTruthy();
  const first = screen
    .getByRole("button", { name: "Plan summons on Campaign: a" })
    .closest("li")!;
  const second = screen
    .getByRole("button", { name: "Plan summons on Campaign: b" })
    .closest("li")!;
  expect(within(first).getByText("Official")).toBeTruthy();
  expect(within(second).getByText("Projected")).toBeTruthy();
  expect(
    within(first)
      .getByRole("link", {
        name: "Servant 1: upcoming NA banners",
      })
      .querySelector(".servant-thumbnail"),
  ).toBeTruthy();
  expect(
    within(first).getByRole("link", {
      name: "Servant 1 (Saber) - Atlas Academy (opens in a new tab)",
    }),
  ).toBeTruthy();
  expect(
    within(second).getByRole("link", {
      name: "Servant 2: upcoming NA banners",
    }),
  ).toBeTruthy();
  fireEvent.click(
    within(second).getByRole("button", { name: "Plan summons on Campaign: b" }),
  );
  await waitFor(() => expect(onPlan).toHaveBeenCalledExactlyOnceWith(b, 2));
});

it("orders servants by descending rarity within each pickup row", () => {
  const members = [
    {
      servant: {
        id: 101,
        name: "Silver",
        className: "Saber",
        rarity: 4,
        thumbnailUrl: null,
      },
    },
    {
      servant: {
        id: 102,
        name: "Gold",
        className: "Archer",
        rarity: 5,
        thumbnailUrl: null,
      },
    },
  ];
  const only = pickup("rarities", "2026-11-25T04:00Z", members);
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={vi.fn()}
    />,
  );
  const schedule = screen
    .getByRole("button", { name: "Plan summons on Campaign: rarities" })
    .closest("li")!;
  expect(
    within(schedule)
      .getAllByRole("link")
      .filter((a) => a.getAttribute("href")?.startsWith("/servants/"))
      .map(
        (a) => a.querySelector(".timeline-pickup-servant-info")?.textContent,
      ),
  ).toEqual(["Gold★5Archer", "Silver★4Saber"]);
});

it("shows expected days on campaigns and multi-pickup schedules and enables filtering for 2+ pickups", async () => {
  const pickups = [
    {
      ...pickup("p1", "2026-11-25T12:00Z", featured.slice(0, 1)),
      status: "PROJECTED" as const,
    },
    {
      ...pickup("p2", "2026-12-01T12:00Z", featured.slice(1, 2)),
      status: "PROJECTED" as const,
    },
  ];
  const entry = groupTimelineCampaigns(pickups)[0] as CampaignEntry & {
    kind: "BANNER";
  };
  const onPreview = vi.fn();
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={vi.fn().mockResolvedValue(true)}
      onPreview={onPreview}
    />,
  );
  expect(
    screen.getAllByText("Expected in 14 days").length,
  ).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("Expected in 20 days")).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Show pickup dates for Campaign: p1" }),
  );
  const filter = screen.getByRole("searchbox", {
    name: "Filter schedule by servant",
  });
  fireEvent.change(filter, { target: { value: "Servant 2" } });
  await waitFor(() => expect(onPreview).toHaveBeenLastCalledWith(null));
  expect(
    screen.queryByRole("button", { name: "Plan summons on Campaign: p1" }),
  ).toBeNull();
  expect(
    screen.getByRole("heading", { name: "Pickup schedule (1 of 2)" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Plan summons on Campaign: p2" }),
  ).toBeTruthy();

  fireEvent.change(filter, { target: { value: "nonexistent" } });
  expect(
    screen.getByText(/No pickup rotations match “nonexistent”\./),
  ).toBeTruthy();

  fireEvent.change(filter, { target: { value: "" } });
  expect(
    screen.getByRole("heading", { name: "Pickup schedule (2)" }),
  ).toBeTruthy();
});

it("disables pickup planning when ended or while opening a plan", async () => {
  const a = {
    ...pickup("ended", "2026-11-01"),
    endsAt: new Date("2026-11-02"),
  };
  const b = pickup("later", "2026-11-25T04:00Z", featured.slice(1, 2));
  const entry = groupTimelineCampaigns([a, b])[0] as CampaignEntry & {
    kind: "BANNER";
  };
  let finish!: (value: boolean) => void;
  const onPlan = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      onClose={vi.fn()}
      onPlan={onPlan}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Plan summons on Campaign: ended" }),
  ).toHaveProperty("disabled", true);
  fireEvent.click(
    screen.getByRole("button", { name: "Plan summons on Campaign: later" }),
  );
  expect(
    screen.getByRole("button", { name: "Plan summons on Campaign: later" }),
  ).toHaveProperty("disabled", true);
  await act(async () => {
    finish(true);
  });
  expect(
    screen.getByRole("button", { name: "Plan summons on Campaign: later" }),
  ).toHaveProperty("disabled", false);
});

it("supports wishlist Must-Pull and Maybe toggles", () => {
  const only = pickup("wl", "2026-11-25T04:00Z");
  const entry = { ...only, pickups: [only] } as CampaignEntry & {
    kind: "BANNER";
  };
  const onSetWishlistTier = vi.fn();
  const { rerender } = render(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      wishlistTier={null}
      onSetWishlistTier={onSetWishlistTier}
      onClose={vi.fn()}
      onPlan={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Must-Pull/ }));
  expect(onSetWishlistTier).toHaveBeenLastCalledWith("MUST_PULL");

  rerender(
    <BannerCampaignDetails
      entry={entry}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      wishlistTier="MUST_PULL"
      onSetWishlistTier={onSetWishlistTier}
      onClose={vi.fn()}
      onPlan={vi.fn()}
    />,
  );
  expect(
    screen
      .getByRole("button", { name: /Must-Pull/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /Must-Pull/ }));
  expect(onSetWishlistTier).toHaveBeenLastCalledWith(null);
});

it("uses the app’s servant aliases in campaign filtering and supports unknown rarity", () => {
  const roster = [
    {
      id: 2,
      name: "Altria Pendragon",
      className: "Saber",
      rarity: 5,
    },
    {
      id: 999999,
      name: "Unidentified",
      className: "Unknown class",
      rarity: null,
    },
  ];
  expect(
    roster
      .filter((servant) =>
        servantMatchesRosterFilters(servant, {
          ...emptyServantRosterFilters,
          query: "artoria",
        }),
      )
      .map((s) => s.id),
  ).toEqual([2]);
  expect(
    roster
      .filter((servant) =>
        servantMatchesRosterFilters(servant, {
          ...emptyServantRosterFilters,
          rarity: "null",
        }),
      )
      .map((s) => s.id),
  ).toEqual([999999]);
});

it("keeps the campaign reference separate from each pickup's wiki page", () => {
  const campaignWikiUrl =
    "https://fategrandorder.fandom.com/wiki/Wings_of_Lacrimation";
  const a = {
    ...pickup("first", "2026-11-07T12:00Z"),
    campaignWikiUrl,
    wikiUrl: campaignWikiUrl + "_Summoning_Campaign",
  };
  const b = {
    ...pickup("second", "2026-11-25T04:00Z"),
    campaignWikiUrl,
    wikiUrl: campaignWikiUrl + "_Summoning_Campaign_2",
  };
  view([a, b]);
  expect(
    screen
      .getAllByRole("link", { name: /FGO Fandom Wiki/ })
      .map((link) => link.getAttribute("href")),
  ).toEqual([campaignWikiUrl, a.wikiUrl, b.wikiUrl]);
});

it("honours an active servantFilter when clicking Plan summons, highlights matched rows, and supports Clear filter", async () => {
  const ssr = {
    id: 410,
    name: "Aozaki Aoko",
    className: "Foreigner",
    rarity: 5,
    thumbnailUrl: null,
  };
  const sr = {
    id: 237,
    name: "Miyu Edelfelt",
    className: "Caster",
    rarity: 4,
    thumbnailUrl: null,
  };
  const a = pickup("aoko", "2026-11-07T12:00Z", [
    { servant: ssr },
    { servant: sr },
  ]);
  const b = pickup("other", "2026-11-25T04:00Z", featured.slice(0, 1));
  const onPlan = view([a, b]);

  const filterInput = screen.getByRole<HTMLInputElement>("searchbox", {
    name: "Filter schedule by servant",
  });
  fireEvent.change(filterInput, { target: { value: "miyu" } });

  // Matched servant row receives data-matched="true" and Plan summons selects Miyu (237) over SSR Aoko (410)
  const miyuRow = screen
    .getByRole("link", { name: "Miyu Edelfelt: upcoming NA banners" })
    .closest("li");
  expect(miyuRow?.getAttribute("data-matched")).toBe("true");

  fireEvent.click(
    screen.getByRole("button", { name: "Plan summons on Campaign: aoko" }),
  );
  await waitFor(() => expect(onPlan).toHaveBeenCalledExactlyOnceWith(a, 237));

  // Non-matching filter shows explicit recovery Clear filter button
  fireEvent.change(filterInput, { target: { value: "nonexistent" } });
  expect(screen.getByText(/No pickup rotations match/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  expect(filterInput.value).toBe("");

  // Escape clears non-empty filter input without closing the drawer
  fireEvent.change(filterInput, { target: { value: "miyu" } });
  fireEvent.keyDown(filterInput, { key: "Escape" });
  expect(filterInput.value).toBe("");
});

it("pre-selects the searched Servant on single-pickup banners without hiding the lone pickup", async () => {
  const ssr = {
    id: 410,
    name: "Aozaki Aoko",
    className: "foreigner",
    rarity: 5,
    thumbnailUrl: null,
  };
  const sr = {
    id: 237,
    name: "Miyu Edelfelt",
    className: "caster",
    rarity: 4,
    thumbnailUrl: null,
  };
  const only = pickup("solo-pickup", "2026-11-07T12:00Z", [
    { servant: ssr },
    { servant: sr },
  ]);
  const onPlan = vi.fn().mockResolvedValue(true);

  render(
    <BannerCampaignDetails
      entry={{ ...only, pickups: [only] }}
      timeZone="UTC"
      today="2026-11-11"
      endDay="2028-11-11"
      selectedKey={null}
      searchQuery="miyu"
      onClose={vi.fn()}
      onPlan={onPlan}
    />,
  );

  // Raw className is normalised cleanly
  expect(screen.getByText("Foreigner")).toBeTruthy();
  expect(screen.getByText("Caster")).toBeTruthy();

  const miyuRow = screen
    .getByRole("link", { name: "Miyu Edelfelt: upcoming NA banners" })
    .closest("li");
  expect(miyuRow?.getAttribute("data-matched")).toBe("true");

  fireEvent.click(
    screen.getByRole("button", {
      name: "Plan summons on Campaign: solo-pickup",
    }),
  );
  await waitFor(() =>
    expect(onPlan).toHaveBeenCalledExactlyOnceWith(only, 237),
  );
});
