// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommunitySpellingsCheckbox,
  CommunitySpellingsProvider,
} from "~/app/_components/community-spellings-provider";
import {
  ScheduleLedgerClient,
  type SchedulePortraits,
  type ScheduleRow,
} from "~/app/schedule/[year]/_components/schedule-ledger-client";
import { ServantDirectoryClient } from "~/app/servants/_components/servant-directory-client";
import { ServantBannerList } from "~/app/servants/[slug]/_components/servant-banner-list";
import { ServantDisplayHeading } from "~/app/servants/[slug]/_components/servant-display-heading";
import {
  buildServantAliasSubtitle,
  communitySpellingsStorageKey,
  formatServantDisplayName,
} from "~/shared/community-spellings";
import { getServantDisplayAliases } from "~/shared/timeline-search";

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
  return store;
}

beforeEach(() => {
  installMemoryLocalStorage();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("formatServantDisplayName", () => {
  it("applies all visual community spellings at whole-phrase boundaries only", () => {
    const cases: Array<[string, string]> = [
      ["Altria Pendragon", "Artoria Pendragon"],
      ["Altria Pendragon (Alter)", "Artoria Pendragon (Alter)"],
      ["Altria Pendragon (Lily)", "Artoria Pendragon (Lily)"],
      ["Altria Pendragon (Santa Alter)", "Artoria Pendragon (Santa Alter)"],
      ["Altria Caster", "Artoria Caster"],
      ["Tam Lin Gawain", "Barghest"],
      ["Tam Lin Tristan", "Baobhan Sith"],
      ["Tam Lin Lancelot", "Mélusine"],
      ["Aŋra Mainiiu", "Angra Mainyu"],
      ["Kukulcan", "Kukulkan"],
      ["Ptolemaîos", "Ptolemy"],
      ["Kōnstantînos XI", "Constantine XI"],
      ["Hephaistíon", "Hephaestion"],
      ["Attila the San(ta)", "Altera the San(ta)"],
      ["Brynhild", "Brynhildr"],
      ["Brynhild (Berserker)", "Brynhildr (Berserker)"],
      ["Takeda Harunobu", "Takeda Shingen"],
    ];

    for (const [official, expected] of cases) {
      expect(formatServantDisplayName(official, true)).toBe(expected);
      expect(formatServantDisplayName(official, false)).toBe(official);
    }

    // Whole-phrase boundary safety, unmapped names, and no casual slang overrides
    expect(formatServantDisplayName("Notaltria", true)).toBe("Notaltria");
    expect(formatServantDisplayName("Aśvatthāman", true)).toBe("Aśvatthāman");
    expect(formatServantDisplayName("Cnoc na Riabh Yaraan-doo", true)).toBe(
      "Cnoc na Riabh Yaraan-doo",
    );
    expect(
      formatServantDisplayName("Zhuge Liang (Lord El-Melloi II)", true),
    ).toBe("Zhuge Liang (Lord El-Melloi II)");
    expect(formatServantDisplayName("Oberon", true)).toBe("Oberon");
  });
});

describe("buildServantAliasSubtitle", () => {
  it("omits duplicated displayed spellings and appends Official NA when transformed", () => {
    expect(
      buildServantAliasSubtitle({
        officialName: "Tam Lin Gawain",
        displayName: "Barghest",
        aliases: getServantDisplayAliases({
          id: 310,
          name: "Tam Lin Gawain",
          className: "Saber",
          rarity: 4,
        }),
      }),
    ).toBe("Also known as: Fairy Knight Gawain · Official NA: Tam Lin Gawain");

    expect(
      buildServantAliasSubtitle({
        officialName: "Tam Lin Lancelot",
        displayName: "Mélusine",
        aliases: getServantDisplayAliases({
          id: 312,
          name: "Tam Lin Lancelot",
          className: "Lancer",
          rarity: 5,
        }),
      }),
    ).toBe(
      "Also known as: Fairy Knight Lancelot · Official NA: Tam Lin Lancelot",
    );

    expect(
      buildServantAliasSubtitle({
        officialName: "Ptolemaîos",
        displayName: "Ptolemy",
        aliases: getServantDisplayAliases({
          id: 392,
          name: "Ptolemaîos",
          className: "Archer",
          rarity: 5,
        }),
      }),
    ).toBe("Official NA: Ptolemaîos");

    expect(
      buildServantAliasSubtitle({
        officialName: "Altria Pendragon",
        displayName: "Artoria Pendragon",
        aliases: [],
      }),
    ).toBe("Official NA: Altria Pendragon");

    expect(
      buildServantAliasSubtitle({
        officialName: "Altria Pendragon",
        displayName: "Altria Pendragon",
        aliases: [],
      }),
    ).toBeNull();
  });
});

describe("CommunitySpellingsProvider & UI integration", () => {
  it("renders canonical official names during SSR, switches on after mount, and toggles live with localStorage persistence", async () => {
    const ssrHtml = renderToStaticMarkup(
      <CommunitySpellingsProvider>
        <ServantDisplayHeading
          officialName="Tam Lin Gawain"
          aliases={["Barghest", "Fairy Knight Gawain"]}
          meta={null}
        />
      </CommunitySpellingsProvider>,
    );
    expect(ssrHtml).toContain("<h1>Tam Lin Gawain</h1>");
    expect(ssrHtml).toContain("Also known as: Barghest, Fairy Knight Gawain");

    render(
      <CommunitySpellingsProvider>
        <CommunitySpellingsCheckbox />
        <ServantDisplayHeading
          officialName="Tam Lin Gawain"
          aliases={["Barghest", "Fairy Knight Gawain"]}
          meta={null}
        />
      </CommunitySpellingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
        "Barghest",
      );
    });
    expect(
      screen.getByText(
        "Also known as: Fairy Knight Gawain · Official NA: Tam Lin Gawain",
      ),
    ).toBeTruthy();

    const checkbox = screen.getByRole("checkbox", {
      name: "Community spellings (Artoria, Barghest, and more)",
    });
    expect((checkbox as HTMLInputElement).checked).toBe(true);

    // Turning off immediately reverts to official NA spelling and persists
    fireEvent.click(checkbox);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Tam Lin Gawain",
    );
    expect(window.localStorage.getItem(communitySpellingsStorageKey)).toBe(
      "false",
    );
    expect(
      screen.getByText("Also known as: Barghest, Fairy Knight Gawain"),
    ).toBeTruthy();
  });

  it("transforms Servant tiles on /schedule/[year] while keeping banner titles verbatim", async () => {
    const portraits: SchedulePortraits = {
      284: ["Altria Caster", null, "caster", 5],
      310: ["Tam Lin Gawain", null, "saber", 4],
    };
    const rows: ScheduleRow[] = [
      {
        key: "banner:castoria-2027",
        name: "Altria Caster Pickup Summon",
        start: "2027-05-01",
        end: "2027-05-14",
        kind: "Banner",
        official: false,
        status: "PROJECTED",
        ids: [284, 310],
      },
    ];

    render(
      <CommunitySpellingsProvider>
        <ScheduleLedgerClient
          year={2027}
          years={[2027]}
          rows={rows}
          portraits={portraits}
          initialTodayUtc="2027-01-01"
        />
      </CommunitySpellingsProvider>,
    );

    // Banner title stays verbatim; Servant tiles display community spellings; href stays canonical
    await waitFor(() => {
      expect(screen.getByText("Artoria Caster")).toBeTruthy();
    });
    expect(screen.getByText("Altria Caster Pickup Summon")).toBeTruthy();
    expect(screen.getByText("Barghest")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: /^Artoria Caster\b/ })
        .getAttribute("href"),
    ).toBe("/servants/284-altria-caster");
    expect(
      screen.getByRole("link", { name: /^Barghest\b/ }).getAttribute("href"),
    ).toBe("/servants/310-tam-lin-gawain");
  });

  it("sorts /servants directory alphabetically by displayed name when Community spellings is toggled", async () => {
    render(
      <CommunitySpellingsProvider>
        <CommunitySpellingsCheckbox />
        <ServantDirectoryClient
          bannerNames={[null]}
          servants={[
            [310, "Tam Lin Gawain", "Saber", 4, null, null, 0, 1, 0, false],
            [
              133,
              "Chloe von Einzbern",
              "Archer",
              4,
              null,
              null,
              0,
              1,
              0,
              false,
            ],
            [312, "Tam Lin Lancelot", "Lancer", 5, null, null, 0, 1, 0, false],
          ]}
        />
      </CommunitySpellingsProvider>,
    );

    fireEvent.change(screen.getByLabelText("Sort by"), {
      target: { value: "name" },
    });

    await waitFor(() => {
      const names = Array.from(
        document.querySelectorAll(".directory-name strong"),
      ).map((el) => el.textContent);
      expect(names).toEqual(["Barghest", "Chloe von Einzbern", "Mélusine"]);
    });

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Community spellings (Artoria, Barghest, and more)",
      }),
    );
    const officialNames = Array.from(
      document.querySelectorAll(".directory-name strong"),
    ).map((el) => el.textContent);
    expect(officialNames).toEqual([
      "Chloe von Einzbern",
      "Tam Lin Gawain",
      "Tam Lin Lancelot",
    ]);
  });

  it("formats standard banner co-featured Servant notes on /servants/[slug] while leaving paid pool notes verbatim", async () => {
    render(
      <CommunitySpellingsProvider>
        <ServantBannerList
          initialTodayUtc="2027-01-01"
          banners={[
            {
              id: "banner:std-1",
              focusHref: "/#focus=banner%3Astd-1",
              name: "Altria Caster Pickup Summon",
              startsAtIso: "2027-05-01T04:00:00.000Z",
              endsAtIso: "2027-05-14T03:59:00.000Z",
              startsAtPrecision: "EXACT",
              endsAtPrecision: "EXACT",
              formatLabel: null,
              detailNote:
                "Also featured: Altria Caster, Tam Lin Lancelot +2 more",
              coFeaturedNames: ["Altria Caster", "Tam Lin Lancelot"],
              coFeaturedExtraCount: 2,
              paid: false,
              statusLabel: "Projected",
              statusTone: "projected",
            },
            {
              id: "banner:paid-1",
              focusHref: "/#focus=banner%3Apaid-1",
              name: "New Year Lucky Bag",
              startsAtIso: "2027-01-01T04:00:00.000Z",
              endsAtIso: "2027-01-10T03:59:00.000Z",
              startsAtPrecision: "EXACT",
              endsAtPrecision: "EXACT",
              formatLabel: "Lucky Bag · 15 Paid SQ",
              detailNote:
                "Altria & Tam Lin Pool (10 SSRs, 10% odds) · Excluded from SQ forecast.",
              paid: true,
              statusLabel: "Projected",
              statusTone: "projected",
            },
          ]}
        />
      </CommunitySpellingsProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Also featured: Artoria Caster, Mélusine +2 more"),
      ).toBeTruthy();
    });
    // Banner title and paid pool label remain verbatim
    expect(screen.getByText("Altria Caster Pickup Summon")).toBeTruthy();
    expect(
      screen.getByText(
        "Altria & Tam Lin Pool (10 SSRs, 10% odds) · Excluded from SQ forecast.",
      ),
    ).toBeTruthy();
  });
});
