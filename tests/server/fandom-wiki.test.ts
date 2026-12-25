import { describe, expect, it, vi } from "vitest";
import {
  isValidFandomWikiUrl,
  normaliseFandomWikiUrl,
  officialNaNoticeUrl,
  resolveEffectiveBannerWikiUrl,
  resolveEffectiveEventWikiUrl,
} from "~/shared/fandom-wiki.mjs";
import {
  chunkBatch,
  extractFandomEventPageId,
  extractInfoboxServantId,
  extractSummonNotices,
  FANDOM_BACKFILL_USER_AGENT,
  fetchMediaWikiJson,
  fetchVerifiedUsSubpages,
  findVerifiedSummoningSectionAnchor,
  isDisambiguationPage,
  isEventWikiPage,
  matchAtlasEventToFandomListEntry,
  matchesNaEdition,
  parseRetryAfterMs,
  servantCandidateTitles,
  uniqueSummonPage,
  verifyServantWikiCandidate,
} from "../../scripts/lib/fandom-wiki-backfill.mjs";

describe("Fandom Wiki URL validation and resolution", () => {
  it("accepts canonical HTTPS Fandom Wiki URLs including /US subpages and verified #fragment anchors", () => {
    const validUrls = [
      "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)",
      "https://fategrandorder.fandom.com/wiki/New_Year_Campaign_2027/US",
      "https://fategrandorder.fandom.com/wiki/GUDAGUDA_2027#Summoning_Campaign",
      "https://fategrandorder.fandom.com/wiki/Jeanne_d%27Arc_(Alter)",
      "https://fategrandorder.fandom.com/wiki/Fate/Grand_Order:_10th_Anniversary/US#Pickup_1",
    ];

    for (const url of validUrls) {
      expect(isValidFandomWikiUrl(url)).toBe(true);
      expect(normaliseFandomWikiUrl(url)).toBe(url);
    }
  });

  it("rejects non-HTTPS, non-Fandom hosts, query strings, unsafe characters, and invalid paths", () => {
    const invalidUrls = [
      null,
      undefined,
      "",
      "   ",
      "http://fategrandorder.fandom.com/wiki/Morgan",
      "https://evil.example.com/wiki/Morgan",
      "https://user@fategrandorder.fandom.com/wiki/Morgan",
      "https://fategrandorder.fandom.com:8443/wiki/Morgan",
      "https://fategrandorder.fandom.com/api.php",
      "https://fategrandorder.fandom.com/wiki/",
      "https://fategrandorder.fandom.com/wiki/Morgan?action=edit",
      "https://fategrandorder.fandom.com/wiki/Morgan#Summoning?foo=bar",
      "https://fategrandorder.fandom.com/wiki/Morgan#a#b",
      "https://fategrandorder.fandom.com/wiki/Morgan <script>",
      'https://fategrandorder.fandom.com/wiki/Morgan"test',
      "https://fategrandorder.fandom.com/wiki/../api.php",
      `https://fategrandorder.fandom.com/wiki/${"a".repeat(500)}`,
    ];

    for (const url of invalidUrls) {
      expect(isValidFandomWikiUrl(url)).toBe(false);
      expect(normaliseFandomWikiUrl(url)).toBeNull();
    }
  });

  it("resolves effective banner wikiUrl in priority order: banner -> campaign -> event -> null", () => {
    const bannerUrl = "https://fategrandorder.fandom.com/wiki/Event_A#Pickup_2";
    const campaignUrl =
      "https://fategrandorder.fandom.com/wiki/Event_A#Summoning_Campaign";
    const eventUrl = "https://fategrandorder.fandom.com/wiki/Event_A/US";

    expect(
      resolveEffectiveBannerWikiUrl({
        bannerWikiUrl: bannerUrl,
        campaignWikiUrl: campaignUrl,
        eventWikiUrl: eventUrl,
      }),
    ).toBe(bannerUrl);

    expect(
      resolveEffectiveBannerWikiUrl({
        bannerWikiUrl: null,
        campaignWikiUrl: campaignUrl,
        eventWikiUrl: eventUrl,
      }),
    ).toBe(campaignUrl);

    expect(
      resolveEffectiveBannerWikiUrl({
        bannerWikiUrl: null,
        campaignWikiUrl: null,
        eventWikiUrl: eventUrl,
      }),
    ).toBe(eventUrl);

    expect(
      resolveEffectiveBannerWikiUrl({
        bannerWikiUrl: "https://invalid.example/wiki/Foo",
        campaignWikiUrl: null,
        eventWikiUrl: null,
      }),
    ).toBeNull();
  });

  it("resolves Event wikiUrl from explicit wikiUrl, falls back to Fandom sourceUrl, and respects wikiUrlLocked", () => {
    const fandomSource =
      "https://fategrandorder.fandom.com/wiki/New_Year_Campaign_2025";
    const usOverride =
      "https://fategrandorder.fandom.com/wiki/New_Year_Campaign_2025/US";

    expect(
      resolveEffectiveEventWikiUrl({
        wikiUrl: usOverride,
        wikiUrlLocked: false,
        sourceUrl: fandomSource,
      }),
    ).toBe(usOverride);

    expect(
      resolveEffectiveEventWikiUrl({
        wikiUrl: null,
        wikiUrlLocked: false,
        sourceUrl: fandomSource,
      }),
    ).toBe(fandomSource);

    expect(
      resolveEffectiveEventWikiUrl({
        wikiUrl: null,
        wikiUrlLocked: true,
        sourceUrl: fandomSource,
      }),
    ).toBeNull();

    expect(
      resolveEffectiveEventWikiUrl({
        wikiUrl: null,
        wikiUrlLocked: false,
        sourceUrl: "https://api.atlasacademy.io/nice/JP/event/80507",
      }),
    ).toBeNull();
  });

  it("validates official NA webview notice URLs strictly", () => {
    expect(
      officialNaNoticeUrl("https://webview.fate-go.us/2027/0101_new_year/"),
    ).toBe("https://webview.fate-go.us/2027/0101_new_year/");
    expect(
      officialNaNoticeUrl("https://news.fate-go.jp/2025/0101_new_year/"),
    ).toBeNull();
    expect(
      officialNaNoticeUrl("http://webview.fate-go.us/2027/0101_new_year/"),
    ).toBeNull();
  });
});

describe("Offline Fandom MediaWiki backfill helpers", () => {
  it("extracts Fandom pageIds from projected event sourceKeys and ignores non-Fandom keys", () => {
    expect(extractFandomEventPageId("fandom:JP:page:12345:projection:NA")).toBe(
      12345,
    );
    expect(extractFandomEventPageId("atlas:80002:projection:NA")).toBeNull();
    expect(extractFandomEventPageId("na:thanksgiving-2027")).toBeNull();
  });

  it("matches Atlas-sourced flagship events against Fandom Event List entries by JP start date and title overlap", () => {
    const entries = [
      {
        pageTitle: "Space_Phantasmoon_Event",
        name: "Space Phantasmoon: Another Christmas",
        type: "MAIN_EVENT",
        startsAt: "2024-12-25T00:00:00.000Z",
        exclusionReason: null,
        parseIssue: null,
      },
      {
        pageTitle: "Grow_Up!_My_Little_Dragon",
        name: "Grow Up! My Little Dragon",
        type: "MAIN_EVENT",
        startsAt: "2025-01-15T00:00:00.000Z",
        exclusionReason: null,
        parseIssue: null,
      },
    ];

    expect(
      matchAtlasEventToFandomListEntry(
        {
          name: "Space Phantasmoon: Another Christmas ~Midnight KonPhanta~",
          type: "MAIN_EVENT",
          sourceStartsAt: new Date("2024-12-24T09:00:00.000Z"),
        },
        entries,
      ),
    ).toEqual({
      pageTitle: "Space_Phantasmoon_Event",
      name: "Space Phantasmoon: Another Christmas",
    });

    expect(
      matchAtlasEventToFandomListEntry(
        {
          name: "Grow Up! My Little Dragon — The Dreams Seen by Those with Scales",
          type: "MAIN_EVENT",
          sourceStartsAt: new Date("2025-01-15T09:00:00.000Z"),
        },
        entries,
      ),
    ).toEqual({
      pageTitle: "Grow_Up!_My_Little_Dragon",
      name: "Grow Up! My Little Dragon",
    });
  });

  it("caps batch chunk size at 50", () => {
    const items = Array.from({ length: 120 }, (_, i) => i + 1);
    const chunks = chunkBatch(items, 100);
    expect(chunks.map((c) => c.length)).toEqual([50, 50, 20]);
  });

  it("builds diacritic-stripped and Artoria candidate titles for Servant infobox lookup", () => {
    expect(
      servantCandidateTitles({ name: "Tlāloc", className: "Pretender" }),
    ).toEqual(["Tlāloc", "Tlāloc (Pretender)", "Tlaloc", "Tlaloc (Pretender)"]);
    expect(
      servantCandidateTitles({
        name: "Altria Caster",
        className: "Berserker",
      }),
    ).toContain("Artoria Caster (Berserker)");
  });

  it("rejects disambiguation pages and verifies numeric Servant.id against infobox wikitext", () => {
    const disambigPage = {
      fullurl: "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon",
      wikitext: "{{Disambig}}\n* [[Artoria Pendragon (Saber)]]",
      categories: [{ title: "Category:Disambiguation" }],
    };
    expect(isDisambiguationPage(disambigPage)).toBe(true);
    expect(
      verifyServantWikiCandidate({ servantId: 2, page: disambigPage }),
    ).toBeNull();

    const wrongIdPage = {
      fullurl:
        "https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)",
      wikitext: "{{Servant\n|id = 119\n|name = Artoria Pendragon (Lancer)\n}}",
      categories: [{ title: "Category:Lancer" }],
    };
    expect(extractInfoboxServantId(wrongIdPage.wikitext)).toBe(119);
    expect(
      verifyServantWikiCandidate({ servantId: 2, page: wrongIdPage }),
    ).toBeNull();
    expect(
      verifyServantWikiCandidate({ servantId: 119, page: wrongIdPage }),
    ).toBe("https://fategrandorder.fandom.com/wiki/Artoria_Pendragon_(Lancer)");
  });

  it("only returns verified summoning section anchors and never blind-appends", () => {
    expect(
      findVerifiedSummoningSectionAnchor([
        { line: "Overview", anchor: "Overview" },
        { line: "Summoning Campaign", anchor: "Summoning_Campaign" },
      ]),
    ).toBe("Summoning_Campaign");

    expect(
      findVerifiedSummoningSectionAnchor([
        { line: "Overview", anchor: "Overview" },
        { line: "Shop", anchor: "Shop" },
      ]),
    ).toBeNull();
  });

  it("prefers /US subpage only when it exists and does not redirect back to the parent", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        query: {
          redirects: [
            {
              from: "Event_B/US",
              to: "Event_B",
            },
          ],
          pages: [
            {
              title: "Event_A/US",
              fullurl: "https://fategrandorder.fandom.com/wiki/Event_A/US",
            },
            {
              title: "Event_B",
              fullurl: "https://fategrandorder.fandom.com/wiki/Event_B",
            },
            {
              title: "Event_C/US",
              missing: true,
            },
          ],
        },
      }),
    }));

    const verified = await fetchVerifiedUsSubpages(
      ["Event_A", "Event_B", "Event_C"],
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        interBatchDelayMs: 0,
      },
    );

    expect(verified.get("Event_A")).toBe(
      "https://fategrandorder.fandom.com/wiki/Event_A/US",
    );
    expect(verified.has("Event_B")).toBe(false);
    expect(verified.has("Event_C")).toBe(false);
  });

  it("sends an identifying User-Agent and honours Retry-After on HTTP 429", async () => {
    const delays: number[] = [];
    let callCount = 0;
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      callCount += 1;
      const headers = init?.headers as Record<string, string>;
      expect(headers["user-agent"]).toBe(FANDOM_BACKFILL_USER_AGENT);
      if (callCount === 1) {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ "retry-after": "2" }),
          json: async () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ query: { pages: [] } }),
      };
    });

    expect(parseRetryAfterMs("3")).toBe(3000);

    const payload: unknown = await fetchMediaWikiJson(
      new URLSearchParams({ action: "query" }),
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        delayFn: async (ms) => {
          delays.push(ms);
        },
        randomFn: () => 0,
        baseBackoffMs: 500,
      },
    );

    expect(payload).toEqual({ query: { pages: [] } });
    expect(delays).toEqual([2000]);
  });
});

describe("Fandom audit identity checks", () => {
  const date = new Date("2026-08-01T00:00:00Z");
  const anniversary = "Fate/Grand Order ～11th Anniversary～";
  const entry = (name: string, type = "MAIN_EVENT") => ({
    name,
    type,
    pageTitle: name,
    startsAt: "2026-08-02",
  });
  const event = { name: anniversary, type: "MAIN_EVENT", sourceStartsAt: date };
  const page = (title: string, wikitext: string) => ({
    title,
    wikitext,
    missing: false,
    categories: [],
    fullurl:
      "https://fategrandorder.fandom.com/wiki/" + title.replaceAll(" ", "_"),
  });
  it("never substitutes the only nearby main event for an anniversary", () => {
    const other = entry("Azrael Mausoleum");
    expect(matchAtlasEventToFandomListEntry(event, [other])).toBeNull();
    expect(
      matchAtlasEventToFandomListEntry(event, [
        other,
        entry(anniversary, "CAMPAIGN"),
      ])?.pageTitle,
    ).toBe(anniversary);
    expect(
      matchAtlasEventToFandomListEntry(event, [
        entry(anniversary),
        entry(anniversary),
      ]),
    ).toBeNull();
  });
  it("rejects shared words, unrelated quest types and different editions", () => {
    for (const [name, target] of [
      ["Grand Duel", "Grand Duel: Saber"],
      ["Azrael Trial Quest", "Azrael Mausoleum"],
      ["Christmas 2026", "Christmas 2024"],
      ["Space Phantasmoon", "Space Phantasmoon Summoning Campaign"],
    ] as const) {
      expect(
        matchAtlasEventToFandomListEntry({ ...event, name }, [entry(target)]),
      ).toBeNull();
    }
  });
  it("requires an ID inside the character or enemy infobox", () => {
    expect(extractInfoboxServantId("{{BondLevel\n|id = 157\n}}")).toBeNull();
    expect(
      extractInfoboxServantId(
        "{{CharactersNew|name={{Ruby|A|B}}|id=424}}\n{{BondLevel|id=425}}",
      ),
    ).toBe(424);
    expect(extractInfoboxServantId("{{EnemiesNew|id=436}}")).toBe(436);
    expect(
      extractInfoboxServantId("<!--{{CharactersNew|id=424}}-->"),
    ).toBeNull();
  });
  it("rejects character, disambiguation and summoning pages for events", () => {
    for (const text of [
      "{{CharactersNew|id=1}}",
      "{{EnemiesNew|id=2}}",
      "{{Disambiguation}}",
      "{{EventHeaderJP|type=summon}}",
    ])
      expect(isEventWikiPage(page("Test", text))).toBe(false);
    expect(
      isEventWikiPage(
        page(
          "Space Phantasmoon",
          "{{EventHeaderJP|type=event}}\n{{:Space Phantasmoon Summoning Campaign}}",
        ),
      ),
    ).toBe(true);
  });
  it("checks the NA header and both Pacific calendar dates", () => {
    const start = new Date("2026-12-01T04:00:00Z");
    const end = new Date("2026-12-26T07:59:00Z");
    const title = "FGO Advent Calendar 2026 (US)";
    const text =
      "{{EventHeaderNA|start=November 30th 2026 20:00|end=December 25th 2026 23:59}}";
    expect(matchesNaEdition(page(title, text), start, end)).toBe(true);
    expect(
      matchesNaEdition(page(title, text.replace("NA", "JP")), start, end),
    ).toBe(false);
    expect(
      matchesNaEdition(page(title, text.replace("25th", "24th")), start, end),
    ).toBe(false);
    expect(
      matchesNaEdition(
        page(title, text.replaceAll("2026", "2025")),
        start,
        end,
      ),
    ).toBe(false);
  });
  it("only selects a unique summoning page covering the publisher notice", () => {
    const notice = "https://news.fate-go.jp/2024/space_phantasmoon_pu/";
    const summon = page(
      "Space Phantasmoon Summoning Campaign",
      "{{EventHeaderJP|type=summon|link=" + notice + "}}",
    );
    expect(uniqueSummonPage([notice, notice], [summon])).toEqual(summon);
    expect(uniqueSummonPage([notice, "another"], [summon])).toBeNull();
    expect(uniqueSummonPage([notice], [summon, summon])).toBeNull();
    expect(
      uniqueSummonPage([notice], [page("Placeholder", "Placeholder")]),
    ).toBeNull();
  });
  it("distinguishes embedded summoning notices from an event header", () => {
    const notice = "https://news.fate-go.jp/2026/01/winter2026_cp1_pu/";
    const tab = page(
      "Winter",
      "{{EventHeaderJP|type=campaign}}\nSummoning Campaign=\n{{EventHeaderJP|type=summon|link=" +
        notice +
        "}}",
    );
    expect(extractSummonNotices(tab, true).has(notice)).toBe(true);
    expect(extractSummonNotices(tab).size).toBe(0);
  });
});
