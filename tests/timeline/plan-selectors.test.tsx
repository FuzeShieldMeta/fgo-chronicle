// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommunitySpellingsProvider } from "~/app/_components/community-spellings-provider";
import { communitySpellingsStorageKey } from "~/shared/community-spellings";
import {
  TimelineDayDetails,
  type TimelineDayBanner,
} from "~/app/timeline/_components/timeline-day-details";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";

type MockBannerDetail = {
  kind: "BANNER";
  id: string;
  status: "OFFICIAL" | "CURATED" | "PROJECTED";
  featured: Array<{
    soloRateUp: boolean;
    servant: {
      id: number;
      name: string;
      className: string;
      rarity: number | null;
      thumbnailUrl?: string | null;
    };
  }>;
  summonLineups: Array<{
    id: string;
    sourceKey: string;
    name: string;
    startsAt: Date;
    endsAt: Date;
    featured: Array<{
      soloRateUp: boolean;
      servant: {
        id: number;
        name: string;
        className: string;
        rarity: number | null;
        thumbnailUrl?: string | null;
      };
    }>;
  }>;
};

const queryState = vi.hoisted(() => {
  const byId: Record<string, MockBannerDetail | undefined> = {};
  return {
    byId,
    isError: false,
    isFetching: false,
  };
});

vi.mock("~/trpc/react", () => ({
  api: {
    timeline: {
      details: {
        useQuery: ({ id }: { id: string }) => {
          const data = queryState.byId[id];
          return {
            data,
            isError: queryState.isError,
            isFetching: queryState.isFetching,
            isLoading: !data && !queryState.isError,
            refetch: vi.fn(),
          };
        },
      },
    },
  },
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {
        // jsdom stub
      }
      unobserve() {
        // jsdom stub
      }
      disconnect() {
        // jsdom stub
      }
    };
  }
});

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
}

beforeEach(() => {
  installMemoryLocalStorage();
});

afterEach(() => {
  cleanup();
  queryState.byId = {};
  queryState.isError = false;
  queryState.isFetching = false;
});

const defaultBalances = {
  SAINT_QUARTZ: 600,
  SUMMON_TICKET: 10,
  SAINT_QUARTZ_FRAGMENT: 14,
  HOLY_GRAIL: 0,
  CRYSTALLIZED_LORE: 0,
};

describe("Plan screen custom selectors and sorting fixes", () => {
  it("sorts featured targets by rarity descending and auto-selects the SSR over a lower-ID 3-star", async () => {
    const user = userEvent.setup();
    queryState.byId["saber-1"] = {
      kind: "BANNER",
      id: "saber-1",
      status: "PROJECTED",
      // Deliberately ordered by servantId ascending (Bedivere ★3 before Sigurd ★5)
      featured: [
        {
          soloRateUp: true,
          servant: { id: 126, name: "Bedivere", className: "Saber", rarity: 3 },
        },
        {
          soloRateUp: true,
          servant: { id: 215, name: "Sigurd", className: "Saber", rarity: 5 },
        },
        {
          soloRateUp: true,
          servant: {
            id: 219,
            name: "Medb (Saber)",
            className: "Saber",
            rarity: 4,
          },
        },
      ],
      summonLineups: [],
    };

    render(
      <TimelineDayDetails
        day="2027-01-06"
        timeZone="UTC"
        banners={[
          {
            id: "saber-1",
            name: "Saber Weekly Summoning Campaign 1: Sigurd / Medb (Saber) / Bedivere",
          },
        ]}
        balances={defaultBalances}
        sessions={[]}
        onSave={vi.fn(() => true)}
        onUpdate={vi.fn(() => true)}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Header defaults to Sigurd (★5), never Bedivere (★3)
    expect(
      screen.getByRole("heading", { level: 2, name: "Sigurd" }),
    ).toBeTruthy();
    // Single-banner subtitle strips the multi-Servant roster suffix cleanly
    expect(
      document.querySelector(".summon-single-campaign-line")?.textContent,
    ).toBe("Saber Weekly Summoning Campaign 1");

    const radioGroup = screen.getByRole("radiogroup", {
      name: "Target Servant",
    });
    const radios = within(radioGroup).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios[0]?.textContent).toContain("Sigurd");
    expect(radios[0]?.textContent).toContain("★5");
    expect(radios[0]?.textContent).toContain("0.8%");
    expect(radios[0]?.textContent).not.toContain("Pity");
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(radios[1]?.textContent).toContain("Medb (Saber)");
    expect(radios[1]?.textContent).toContain("2.1%");
    expect(radios[2]?.textContent).toContain("Bedivere");
    expect(radios[2]?.textContent).toContain("4%");
    expect(radioGroup.textContent).not.toContain("solo");

    // Keyboard roving selection moves cleanly from Sigurd -> Medb (Saber)
    await user.click(radios[0]!);
    await user.keyboard("{ArrowDown}");
    expect(radios[1]?.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("heading", { level: 2, name: "Medb (Saber)" }),
    ).toBeTruthy();
  });

  it("renders a filterable custom listbox for 6+ featured Servants and closes on Escape without closing the drawer", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    queryState.byId.mega = {
      kind: "BANNER",
      id: "mega",
      status: "PROJECTED",
      featured: [
        {
          soloRateUp: false,
          servant: { id: 10, name: "Mordred", className: "Saber", rarity: 5 },
        },
        {
          soloRateUp: false,
          servant: {
            id: 20,
            name: "Gilgamesh",
            className: "Archer",
            rarity: 5,
          },
        },
        {
          soloRateUp: true,
          servant: { id: 30, name: "Emiya", className: "Archer", rarity: 4 },
        },
        {
          soloRateUp: true,
          servant: {
            id: 40,
            name: "Nero Claudius",
            className: "Saber",
            rarity: 4,
          },
        },
        {
          soloRateUp: true,
          servant: { id: 50, name: "Medea", className: "Caster", rarity: 3 },
        },
        {
          soloRateUp: true,
          servant: {
            id: 60,
            name: "Ushiwakamaru",
            className: "Rider",
            rarity: 3,
          },
        },
      ],
      summonLineups: [],
    };

    render(
      <TimelineDayDetails
        day="2027-01-06"
        timeZone="UTC"
        banners={[{ id: "mega", name: "Big Banner" }]}
        balances={defaultBalances}
        sessions={[]}
        onSave={vi.fn(() => true)}
        onUpdate={vi.fn(() => true)}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={onClose}
      />,
    );

    const trigger = screen.getByRole("button", { name: /Target Servant/i });
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
    await user.click(trigger);

    const filterInput = screen.getByRole("searchbox", {
      name: /Filter featured Servants/i,
    });
    await user.type(filterInput, "gil");
    const listbox = screen.getByRole("listbox", { name: "Target Servant" });
    const options = within(listbox).getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain("Gilgamesh");
    expect(options[0]?.textContent).toContain("Shared");

    // First Escape clears filter, second closes listbox without calling onClose
    await user.keyboard("{Escape}");
    expect((filterInput as HTMLInputElement).value).toBe("");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Reopen and select Gilgamesh
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: /Gilgamesh/i }));
    expect(
      screen.getByRole("heading", { level: 2, name: "Gilgamesh" }),
    ).toBeTruthy();
  });

  it("groups multi-campaign days, strips repeated prefixes, filters campaigns, and avoids flashing custom rate while loading", async () => {
    const user = userEvent.setup();
    const banners: TimelineDayBanner[] = [
      {
        id: "saber-1",
        name: "Saber Weekly Summoning Campaign 1: Sigurd / Bedivere",
        campaignGroupLabel: "Saber Weekly Summoning Campaign 1",
        featuredServants: [
          { id: 215, name: "Sigurd", rarity: 5, className: "Saber" },
          { id: 126, name: "Bedivere", rarity: 3, className: "Saber" },
        ],
      },
      {
        id: "saber-2",
        name: "Saber Weekly Summoning Campaign 1: Mordred / Gawain",
        campaignGroupLabel: "Saber Weekly Summoning Campaign 1",
        featuredServants: [
          { id: 76, name: "Mordred", rarity: 5, className: "Saber" },
        ],
      },
      {
        id: "saber-3",
        name: "Saber Weekly Summoning Campaign 1: Arthur Pendragon",
        campaignGroupLabel: "Saber Weekly Summoning Campaign 1",
        featuredServants: [
          { id: 160, name: "Arthur Pendragon", rarity: 5, className: "Saber" },
        ],
      },
      {
        id: "ny-1",
        name: "New Year Campaign 2027: Richard I",
        campaignGroupLabel: "New Year Campaign 2027",
        featuredServants: [
          { id: 430, name: "Richard I", rarity: 5, className: "Saber" },
        ],
      },
      {
        id: "ny-2",
        name: "New Year Campaign 2027: Aozaki Aoko",
        campaignGroupLabel: "New Year Campaign 2027",
        featuredServants: [
          { id: 410, name: "Aozaki Aoko", rarity: 5, className: "Foreigner" },
        ],
      },
      {
        id: "solo-1",
        name: "Standalone Pickup: Merlin",
        featuredServants: [
          { id: 150, name: "Merlin", rarity: 5, className: "Caster" },
        ],
      },
    ];

    // saber-1 is loaded, ny-2 is intentionally still loading (undefined)
    queryState.byId["saber-1"] = {
      kind: "BANNER",
      id: "saber-1",
      status: "PROJECTED",
      featured: [
        {
          soloRateUp: true,
          servant: { id: 215, name: "Sigurd", className: "Saber", rarity: 5 },
        },
      ],
      summonLineups: [],
    };

    render(
      <TimelineDayDetails
        day="2027-01-06"
        timeZone="UTC"
        banners={banners}
        balances={defaultBalances}
        sessions={[]}
        onSave={vi.fn(() => true)}
        onUpdate={vi.fn(() => true)}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const campaignTrigger = screen.getByRole("button", {
      name: /Summoning campaign/i,
    });
    // Prefix stripped cleanly on trigger so Servant names lead
    expect(campaignTrigger.textContent).toContain("Sigurd / Bedivere");

    await user.click(campaignTrigger);
    const groups = screen.getAllByRole("group");
    expect(
      groups.some(
        (g) =>
          g.getAttribute("aria-labelledby") &&
          g.textContent?.includes("Saber Weekly Summoning Campaign 1"),
      ),
    ).toBe(true);
    expect(
      groups.some(
        (g) =>
          g.getAttribute("aria-labelledby") &&
          g.textContent?.includes("New Year Campaign 2027"),
      ),
    ).toBe(true);

    const filterInput = screen.getByRole("searchbox", {
      name: /Filter campaigns or Servants/i,
    });
    await user.type(filterInput, "aoko");
    const option = screen.getByRole("option", { name: /Aozaki Aoko/i });
    await user.click(option);

    // While ny-2 details load, loading status shows and Custom rate fields do NOT flash
    expect(screen.getByText("Loading featured Servants…")).toBeTruthy();
    expect(screen.queryByText("Target rate")).toBeNull();
    expect(screen.queryByText("Rate percentage")).toBeNull();
  });

  it("applies community spellings across Plan header, switcher pills, saved rows, and toasts while preserving saved-edge cases", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(communitySpellingsStorageKey, "1");

    queryState.byId["banner-1"] = {
      kind: "BANNER",
      id: "banner-1",
      status: "OFFICIAL",
      featured: [
        {
          soloRateUp: true,
          servant: {
            id: 2,
            name: "Altria Pendragon",
            className: "Saber",
            rarity: 5,
          },
        },
        {
          soloRateUp: true,
          servant: {
            id: 284,
            name: "Altria Caster",
            className: "Caster",
            rarity: 5,
          },
        },
      ],
      summonLineups: [],
    };

    const s1 = createSummonSession(
      {
        day: "2027-01-12",
        status: "PLANNED",
        banner: {
          id: "banner-1",
          name: "New Year Pickup",
          lineupKey: "banner:banner-1",
        },
        target: {
          servantId: 2,
          name: "Altria Pendragon",
          startingNp: 0,
          rate: 0.008,
          rateKind: "STANDARD_PRESET",
          rateEvidenceUrl: null,
          guaranteedEligible: true,
        },
        startingGuaranteedCount: 0,
        startingBonusCount: 0,
        spending: {
          multis: 1,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
        },
        result: null,
      },
      { id: "s1", now: "2026-12-01T00:00:00Z" },
    );
    const s2 = createSummonSession(
      {
        ...s1,
        target: {
          ...s1.target,
          servantId: 284,
          name: "Altria Caster",
        },
      },
      { id: "s2", now: "2026-12-01T01:00:00Z" },
    );

    render(
      <CommunitySpellingsProvider>
        <TimelineDayDetails
          day="2027-01-12"
          timeZone="UTC"
          initialSessionId="s1"
          banners={[{ id: "banner-1", name: "New Year Pickup" }]}
          sessions={[s1, s2]}
          balances={defaultBalances}
          onSave={vi.fn(() => true)}
          onUpdate={vi.fn(() => true)}
          onDuplicate={vi.fn()}
          onMove={vi.fn()}
          onDelete={vi.fn()}
          onClose={vi.fn()}
        />
      </CommunitySpellingsProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Artoria Pendragon" }),
    ).toBeTruthy();

    const switcher = screen.getByRole("navigation", {
      name: "Plans on this date",
    });
    expect(switcher.textContent).toContain("Artoria Pendragon");
    expect(switcher.textContent).toContain("Artoria Caster");
    expect(switcher.textContent).not.toContain("Altria");

    // Make draft dirty and try switching to s2 -> guard mentions Artoria Caster
    await user.click(screen.getByRole("button", { name: "Increase multis" }));
    await user.click(
      within(switcher).getByRole("button", { name: /Artoria Caster/i }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "switch to Artoria Caster",
    );
    await user.click(screen.getByRole("button", { name: "Keep editing" }));

    // Delete s1 -> toast mentions Artoria Pendragon
    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    fireEvent.click(deleteButtons[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(screen.getByText("Deleted Artoria Pendragon plan.")).toBeTruthy();
  });

  it("preserves missing lineup prompt and outside-schedule snapshot availability errors", () => {
    queryState.byId["banner-1"] = {
      kind: "BANNER",
      id: "banner-1",
      status: "OFFICIAL",
      featured: [
        {
          soloRateUp: true,
          servant: { id: 1, name: "Sigurd", className: "Saber", rarity: 5 },
        },
      ],
      summonLineups: [
        {
          id: "lineup-a",
          sourceKey: "lineup:a",
          name: "Lineup A",
          startsAt: new Date("2027-01-12T00:00:00Z"),
          endsAt: new Date("2027-01-13T00:00:00Z"),
          featured: [
            {
              soloRateUp: true,
              servant: { id: 1, name: "Sigurd", className: "Saber", rarity: 5 },
            },
          ],
        },
      ],
    };

    const missingLineupSession = createSummonSession(
      {
        day: "2027-01-12",
        status: "PLANNED",
        banner: {
          id: "banner-1",
          name: "Pickup",
          lineupKey: "lineup:removed",
        },
        target: {
          servantId: 1,
          name: "Sigurd",
          startingNp: 0,
          rate: 0.008,
          rateKind: "STANDARD_PRESET",
          rateEvidenceUrl: null,
          guaranteedEligible: true,
        },
        startingGuaranteedCount: 0,
        startingBonusCount: 0,
        spending: {
          multis: 1,
          quartzSingles: 0,
          tickets: 0,
          fragmentsConverted: 0,
        },
        result: null,
      },
      { id: "missing-lineup", now: "2026-12-01T00:00:00Z" },
    );

    render(
      <TimelineDayDetails
        day="2027-01-12"
        timeZone="UTC"
        initialSessionId="missing-lineup"
        banners={[{ id: "banner-1", name: "Pickup" }]}
        sessions={[missingLineupSession]}
        balances={defaultBalances}
        onSave={vi.fn(() => true)}
        onUpdate={vi.fn(() => true)}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const lineupTrigger = screen.getByRole("button", {
      name: /Summon lineup/i,
    });
    expect(lineupTrigger.textContent).toContain("Choose a lineup");
    expect(
      screen.getByText("Choose a lineup that is available on this date."),
    ).toBeTruthy();
  });

  it("leads with Servant names on both ungrouped and grouped campaigns, shows distinct campaign subtitles without group duplication, and falls back when empty", async () => {
    const user = userEvent.setup();
    const banners: TimelineDayBanner[] = [
      {
        id: "oc3",
        name: "Final Order Project: Arc 2 Retrospective - Ordeal Call III Edition: BB Dubai / Tenochtitlan (Moon Cancer)",
        featuredServants: [
          {
            id: 422,
            name: "Tenochtitlan (Moon Cancer)",
            rarity: 4,
            className: "Moon Cancer",
          },
          { id: 421, name: "BB Dubai", rarity: 5, className: "Moon Cancer" },
        ],
      },
      {
        id: "oc2",
        name: "Final Order Project: Arc 2 Retrospective - Ordeal Call II Edition: Monte Cristo / Hassan of the Shining Star / Alessandro di Cagliostro",
        featuredServants: [
          {
            id: 409,
            name: "Alessandro di Cagliostro",
            rarity: 4,
            className: "Pretender",
          },
          {
            id: 407,
            name: "Monte Cristo",
            rarity: 5,
            className: "Avenger",
          },
          {
            id: 408,
            name: "Hassan of the Shining Star",
            rarity: 4,
            className: "Assassin",
          },
        ],
      },
      {
        id: "caster-1",
        name: "Caster Weekly: Tamamo-no-Mae / Nursery Rhyme / Gilles de Rais",
        campaignGroupLabel: "Caster Weekly Summoning Campaign 1",
        featuredServants: [
          { id: 32, name: "Gilles de Rais", rarity: 3, className: "Caster" },
          { id: 62, name: "Tamamo-no-Mae", rarity: 5, className: "Caster" },
          { id: 74, name: "Nursery Rhyme", rarity: 4, className: "Caster" },
        ],
      },
      {
        id: "caster-2",
        name: "Caster Weekly Summoning Campaign 1: Zhuge Liang (Lord El-Melloi II)",
        campaignGroupLabel: "Caster Weekly Summoning Campaign 1",
        featuredServants: [
          {
            id: 37,
            name: "Zhuge Liang (Lord El-Melloi II)",
            rarity: 5,
            className: "Caster",
          },
        ],
      },
      {
        id: "empty-roster",
        name: "Special Event Pickup",
        featuredServants: [],
      },
      {
        id: "caster-3",
        name: "Caster Weekly Summoning Campaign 1: Merlin",
        campaignGroupLabel: "Caster Weekly Summoning Campaign 1",
        featuredServants: [
          { id: 150, name: "Merlin", rarity: 5, className: "Caster" },
        ],
      },
    ];

    queryState.byId.oc3 = {
      kind: "BANNER",
      id: "oc3",
      status: "PROJECTED",
      featured: [
        {
          soloRateUp: true,
          servant: {
            id: 421,
            name: "BB Dubai",
            className: "Moon Cancer",
            rarity: 5,
          },
        },
      ],
      summonLineups: [],
    };

    render(
      <TimelineDayDetails
        day="2027-12-01"
        timeZone="UTC"
        banners={banners}
        initialBannerId="oc3"
        balances={defaultBalances}
        sessions={[]}
        onSave={vi.fn(() => true)}
        onUpdate={vi.fn(() => true)}
        onDuplicate={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Collapsed trigger leads with sorted Servant names on line 1 and campaign title on line 2
    const trigger = screen.getByRole("button", { name: /Summoning campaign/i });
    expect(
      trigger.querySelector(".summon-listbox-trigger-title")?.textContent,
    ).toBe("BB Dubai / Tenochtitlan (Moon Cancer)");
    expect(
      trigger.querySelector(".summon-listbox-trigger-sub")?.textContent,
    ).toBe(
      "Final Order Project: Arc 2 Retrospective - Ordeal Call III Edition",
    );

    await user.click(trigger);

    // Ungrouped Ordeal Call II & III options lead with Servant names and show muted edition subtitle
    const oc3Option = screen.getByRole("option", { name: /BB Dubai/i });
    expect(
      oc3Option.querySelector(".summon-listbox-option-title")?.textContent,
    ).toBe("BB Dubai / Tenochtitlan (Moon Cancer)");
    expect(
      oc3Option.querySelector(".summon-listbox-option-sub")?.textContent,
    ).toBe(
      "Final Order Project: Arc 2 Retrospective - Ordeal Call III Edition",
    );

    const oc2Option = screen.getByRole("option", { name: /Monte Cristo/i });
    expect(
      oc2Option.querySelector(".summon-listbox-option-title")?.textContent,
    ).toBe(
      "Monte Cristo / Hassan of the Shining Star / Alessandro di Cagliostro",
    );
    expect(
      oc2Option.querySelector(".summon-listbox-option-sub")?.textContent,
    ).toBe("Final Order Project: Arc 2 Retrospective - Ordeal Call II Edition");

    // Grouped Caster Weekly option renders line 1 only (no duplicated campaign subtitle)
    const tamamoOption = screen.getByRole("option", {
      name: /Tamamo-no-Mae/i,
    });
    expect(
      tamamoOption.querySelector(".summon-listbox-option-title")?.textContent,
    ).toBe("Tamamo-no-Mae / Nursery Rhyme / Gilles de Rais");
    expect(tamamoOption.querySelector(".summon-listbox-option-sub")).toBeNull();

    // Empty-roster banner falls back to raw banner name with no subtitle
    const emptyOption = screen.getByRole("option", {
      name: /Special Event Pickup/i,
    });
    expect(
      emptyOption.querySelector(".summon-listbox-option-title")?.textContent,
    ).toBe("Special Event Pickup");
    expect(emptyOption.querySelector(".summon-listbox-option-sub")).toBeNull();

    // Filtering matches both campaign titles ("ordeal call") and Servant aliases/names ("bb dubai")
    const filterInput = screen.getByRole("searchbox", {
      name: /Filter campaigns or Servants/i,
    });
    await user.type(filterInput, "ordeal call");
    expect(screen.getAllByRole("option")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    await user.type(filterInput, "bb dubai");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: /BB Dubai/i })).toBeTruthy();
  });

  it("groups fallback campaign prefixes case-insensitively and ignores Shift+Cmd/Ctrl+K", async () => {
    const { groupCampaignBanners } =
      await import("~/app/timeline/_components/plan-selector");
    const { isCommandKShortcut } =
      await import("~/app/_lib/use-search-shortcut");

    const grouped = groupCampaignBanners([
      {
        id: "b1",
        name: "Alter Ego Weekly: Kazuradrop",
        featuredServants: [
          { id: 423, name: "Kazuradrop", rarity: 5, className: "Alter Ego" },
        ],
      },
      {
        id: "b2",
        name: "alter ego weekly: Sitonai",
        featuredServants: [
          { id: 224, name: "Sitonai", rarity: 5, className: "Alter Ego" },
        ],
      },
    ]);
    expect(grouped.map((item) => item.groupLabel)).toEqual([
      "Alter Ego Weekly",
      "Alter Ego Weekly",
    ]);

    expect(
      isCommandKShortcut(
        new KeyboardEvent("keydown", { key: "k", metaKey: true }),
      ),
    ).toBe(true);
    expect(
      isCommandKShortcut(
        new KeyboardEvent("keydown", {
          key: "k",
          metaKey: true,
          shiftKey: true,
        }),
      ),
    ).toBe(false);
  });
});
