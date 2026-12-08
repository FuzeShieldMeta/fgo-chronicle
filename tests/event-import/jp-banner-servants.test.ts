import { describe, expect, it, vi } from "vitest";
import {
  fetchJpBannerServantCatalogue,
  parseJpBannerServantCatalogue,
  resolveJpBannerServantMentions,
  JP_BANNER_SERVANT_SOURCE,
} from "~/server/services/jp-banner-servants";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";

const row = (overrides = {}) => ({
  id: 406000,
  collectionNo: 483,
  name: "タマモアリア",
  originalName: "タマモアリア",
  rarity: 5,
  className: "rider",
  ...overrides,
});
const mention = (name = "タマモアリア", rarity = 5) => ({
  name,
  rarity,
  context: `期間限定サーヴァント「★${rarity}(SSR)${name}」をピックアップ！`,
  evidenceHash: "source-evidence",
});
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
const html = (value: string) =>
  new Response(value, { headers: { "content-type": "text/html" } });
const index =
  '<ul class="list_news"><li><p class="title">ピックアップ召喚</p><p class="date">2026.10.23</p><a href="/2026/10/test_pu/"></a></li></ul><div class="pager"></div>';
const article =
  '<div class="article"><h2 class="title">ピックアップ召喚</h2><p>期間限定サーヴァント「★5(SSR)タマモアリア」をピックアップ！</p></div>';

describe("JP banner name identity evidence", () => {
  it("uses collection number, not Atlas internal ID, and does not assert pickup membership", () => {
    const result = resolveJpBannerServantMentions(
      [mention()],
      parseJpBannerServantCatalogue([row()]),
    );
    expect(result[0]).toMatchObject({
      status: "MATCHED",
      servantId: 483,
      pickupMembershipConfirmed: false,
      evidenceHash: "source-evidence",
    });
    expect(result[0]!.servantId).not.toBe(406000);
  });
  it("normalizes width and whitespace but does not remove variant punctuation", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({ name: "ＡＢＣ〔水着〕", originalName: "ABC〔水着〕" }),
    ]);
    expect(
      resolveJpBannerServantMentions([mention("ABC 〔水着〕")], catalogue)[0]!
        .status,
    ).toBe("MATCHED");
    expect(
      resolveJpBannerServantMentions([mention("ABC")], catalogue)[0]!.status,
    ).toBe("NOT_FOUND");
  });
  it("recognizes original names without mixing IDs or fuzzy matches", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({ name: "別の表示名" }),
    ]);
    expect(
      resolveJpBannerServantMentions([mention()], catalogue)[0]!.status,
    ).toBe("MATCHED");
    expect(
      resolveJpBannerServantMentions([mention("タマモ")], catalogue)[0]!.status,
    ).toBe("NOT_FOUND");
  });
  it("uses recognized class suffixes as catalogue constraints, not arbitrary variant stripping", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({ name: "同名", originalName: "同名", className: "saber" }),
      row({
        collectionNo: 999,
        name: "同名",
        originalName: "同名",
        className: "archer",
      }),
    ]);
    expect(
      resolveJpBannerServantMentions(
        [mention("同名（セイバー）")],
        catalogue,
      )[0],
    ).toMatchObject({
      status: "MATCHED",
      servantId: 483,
      classHint: { className: "saber" },
    });
    expect(
      resolveJpBannerServantMentions(
        [mention("同名(キャスター)"), mention("同名(水着)")],
        catalogue,
      ).every((match) => match.status === "NOT_FOUND"),
    ).toBe(true);
    expect(
      resolveJpBannerServantMentions([mention("同名")], catalogue)[0]!.status,
    ).toBe("AMBIGUOUS");
  });
  it("retains ambiguous identities and rarity mismatches instead of selecting the first", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row(),
      row({ collectionNo: 999 }),
    ]);
    expect(
      resolveJpBannerServantMentions([mention()], catalogue)[0],
    ).toMatchObject({ status: "AMBIGUOUS", servantId: null });
    expect(
      resolveJpBannerServantMentions(
        [mention("タマモアリア", 4)],
        catalogue,
      )[0],
    ).toMatchObject({ status: "RARITY_MISMATCH", servantId: null });
  });
  it("keeps duplicate forms of one collection identity from causing false ambiguity", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row(),
      row({ id: 406001, name: "別名" }),
    ]);
    expect(
      resolveJpBannerServantMentions([mention()], catalogue)[0],
    ).toMatchObject({ status: "MATCHED", servantId: 483 });
  });
  it.each(
    [
      [],
      [row({ rarity: 6 })],
      [row({ collectionNo: undefined })],
      [row({ originalName: "" })],
      [row(), row({ rarity: 4 })],
      [row(), row({ className: "caster" })],
    ].map((value) => ({ value })),
  )("rejects incomplete/conflicting catalogue input %#", ({ value }) => {
    expect(() => parseJpBannerServantCatalogue(value)).toThrow();
  });
  it("uses alternate names supplied by the catalogue without adding hard-coded aliases", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({
        name: "元の名前",
        originalName: "元の名前",
        overwriteName: "別名",
        originalOverwriteName: "別の表記",
      }),
    ]);
    const results = resolveJpBannerServantMentions(
      [
        mention("別名"),
        mention("別の表記"),
        mention("別名(元の名前)"),
        mention("別名(ライダー)(元の名前)"),
      ],
      catalogue,
    );
    expect(results.map((r) => r.servantId)).toEqual([483, 483, 483, 483]);
    expect(results[2]).toMatchObject({
      name: "別名(元の名前)",
      catalogueNameParts: ["別名", "元の名前"],
      matchingRule: "EXACT_CATALOGUE_NAME_COMPONENTS_AND_RARITY",
      pickupMembershipConfirmed: false,
    });
    expect(results[3]!.classHint).toEqual({
      label: "ライダー",
      className: "rider",
    });
  });
  it.each([
    "別名(未知の名前)",
    "別名(水着)",
    "別名(セイバー)(元の名前)",
    "別名(ライダー)(セイバー)",
    "別名(別人)",
    "別名(元の名前)(不明)",
  ])(
    "does not discard an unknown or conflicting name component: %s",
    (name) => {
      const catalogue = parseJpBannerServantCatalogue([
        row({
          name: "元の名前",
          originalName: "元の名前",
          overwriteName: "別名",
        }),
        row({ collectionNo: 999, name: "別人", originalName: "別人" }),
      ]);
      expect(
        resolveJpBannerServantMentions([mention(name)], catalogue)[0],
      ).toMatchObject({ status: "NOT_FOUND", servantId: null });
    },
  );
  it("retains alias collisions and composite rarity conflicts", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({ name: "名前A", originalName: "名前A", overwriteName: "同じ別名" }),
      row({
        collectionNo: 999,
        name: "名前B",
        originalName: "名前B",
        overwriteName: "同じ別名",
      }),
    ]);
    expect(
      resolveJpBannerServantMentions([mention("同じ別名")], catalogue)[0],
    ).toMatchObject({ status: "AMBIGUOUS", servantId: null });
    expect(
      resolveJpBannerServantMentions(
        [mention("同じ別名(名前A)", 4)],
        catalogue,
      )[0],
    ).toMatchObject({ status: "RARITY_MISMATCH", servantId: null });
    expect(
      resolveJpBannerServantMentions(
        [mention("同じ別名(名前A)")],
        catalogue,
      )[0],
    ).toMatchObject({ status: "MATCHED", servantId: 483 });
  });
  it("keeps full literal variant names ahead of parenthetical interpretation", () => {
    const catalogue = parseJpBannerServantCatalogue([
      row({ name: "名前(特別)", originalName: "名前(特別)" }),
      row({
        collectionNo: 999,
        name: "名前",
        originalName: "名前",
        overwriteName: "特別",
      }),
    ]);
    expect(
      resolveJpBannerServantMentions(
        [mention("名前(特別)"), mention("名前(特別)(ライダー)")],
        catalogue,
      ).map((r) => r.servantId),
    ).toEqual([483, 483]);
  });
  it.each([
    { overwriteName: 42 },
    { originalOverwriteName: [] },
    { overwriteName: "" },
    { overwriteName: "x".repeat(201) },
  ])("rejects unsupported alternate-name metadata: %j", (extra) => {
    expect(() => parseJpBannerServantCatalogue([row(extra)])).toThrow(
      /alternate name/,
    );
  });
  it("carries alternate-name evidence through inspection, pickup association and the catalogue hash", async () => {
    const source = "https://news.fate-go.jp/2025/catalogue_alias_pu/";
    const body =
      '<div class="article"><h2 class="title">別名ピックアップ召喚</h2><p>「別名ピックアップ召喚」期間 2025年1月15日 18:00～2月5日 12:59</p><p>【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)別名(ライダー)(元の名前)</p></div>';
    const fetchFn = vi.fn<typeof fetch>(async (input) =>
      (input instanceof Request ? input.url : input.toString()) ===
      JP_BANNER_SERVANT_SOURCE
        ? json([
            row({
              name: "元の名前",
              originalName: "元の名前",
              overwriteName: "別名",
            }),
          ])
        : html(body),
    );
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [source], resolveServants: true, projectNa: true },
      { fetchFn },
    );
    const inspection = report.articles[0]!.inspection!;
    expect(report.servantCatalogue.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(
      inspection.pickupEvidence!.windows[0]!.associations.map(
        (m) => m.servantId,
      ),
    ).toEqual([483]);
    expect(inspection.servantIdentities![0]).toMatchObject({
      catalogueNameParts: ["別名", "元の名前"],
      servantId: 483,
    });
    expect(inspection.publicationAllowed).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it("uses a fixed credential-free JSON source with limits and revision hash", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(json([row()]));
    const result = await fetchJpBannerServantCatalogue(fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(
      JP_BANNER_SERVANT_SOURCE,
      expect.objectContaining({ redirect: "error", credentials: "omit" }),
    );
    expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.servants[0]!.collectionNo).toBe(483);
    await expect(
      fetchJpBannerServantCatalogue(
        vi.fn<typeof fetch>().mockResolvedValue(html("<h1>not JSON</h1>")),
      ),
    ).rejects.toThrow();
    const response = json([row()]);
    response.headers.set("content-length", String(9 * 1024 * 1024));
    await expect(
      fetchJpBannerServantCatalogue(
        vi.fn<typeof fetch>().mockResolvedValue(response),
      ),
    ).rejects.toThrow();
  });
  it("does not request Atlas unless explicitly enabled with inspected name evidence", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(article));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report.servantCatalogue.status).toBe("NOT_REQUESTED");
    expect(report.articles[0]!.inspection!.servantIdentities).toBeNull();
    await expect(
      inventoryJpBannerAnnouncements({ resolveServants: true }, { fetchFn }),
    ).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it("fetches the catalogue once, preserving existing article evidence and unresolved window binding", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(article))
      .mockResolvedValueOnce(json([row()]));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, resolveServants: true },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(report).toMatchObject({
      status: "succeeded",
      publicationAllowed: false,
      servantCatalogue: { status: "SUCCEEDED" },
      counts: {
        matchedServantNameMentions: 1,
        unresolvedServantNameMentions: 0,
        parsedBanners: 0,
        publishedBanners: 0,
      },
    });
    expect(report.articles[0]!.inspection!.servantIdentities![0]).toMatchObject(
      { servantId: 483, status: "MATCHED" },
    );
    expect(report.articles[0]!.inspection!.schedule.pendingEvidence).toContain(
      "WINDOW_ROSTER_BINDING_UNRESOLVED",
    );
  });
  it("integrates named period evidence while keeping parsed/published banners at zero", async () => {
    const withPeriod = article.replace(
      "</div>",
      "<p>「タマモアリアピックアップ召喚」期間 2026年10月23日 18:00～11月11日 12:59</p></div>",
    );
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(withPeriod))
      .mockResolvedValueOnce(json([row()]));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, resolveServants: true },
      { fetchFn },
    );
    expect(report.counts).toMatchObject({
      pickupPeriodsWithNameAssociations: 1,
      parsedBanners: 0,
      publishedBanners: 0,
    });
    expect(
      report.articles[0]!.inspection!.pickupEvidence!.windows[0],
    ).toMatchObject({
      associations: [{ servantId: 483 }],
      rosterComplete: false,
      publicationAllowed: false,
    });
  });
  it("reports catalogue failure separately without losing article results or leaking errors", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(article))
      .mockRejectedValueOnce(new Error("secret token"));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, resolveServants: true },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      servantCatalogue: {
        status: "FAILED",
        error: "SERVANT_CATALOGUE_FETCH_OR_PARSE_FAILED",
      },
      counts: { inspectedArticles: 1 },
    });
    expect(JSON.stringify(report)).not.toContain("secret");
    expect(report.articles[0]!.inspection!.servantIdentities).toBeNull();
  });
  it("resolves exact named-plus-class epithets when rarity and class uniquely match and rejects variants or conflicts", () => {
    const circe = row({
      collectionNo: 192,
      name: "キルケー",
      originalName: "キルケー",
      rarity: 4,
      className: "caster",
    });
    const sameNameOtherClass = row({
      collectionNo: 991,
      name: "同名",
      originalName: "同名",
      rarity: 4,
      className: "rider",
    });
    const sameNameCaster = row({
      collectionNo: 992,
      name: "同名",
      originalName: "同名",
      rarity: 4,
      className: "caster",
    });
    const duplicateCaster = row({
      collectionNo: 993,
      name: "同名",
      originalName: "同名",
      rarity: 4,
      className: "caster",
    });
    const catalogue = parseJpBannerServantCatalogue([
      circe,
      sameNameOtherClass,
      sameNameCaster,
    ]);
    const matched = resolveJpBannerServantMentions(
      [mention("キルケー(オケアノスのキャスター)", 4)],
      catalogue,
    )[0]!;
    expect(matched).toMatchObject({
      status: "MATCHED",
      servantId: 192,
      classHint: { label: "オケアノスのキャスター", className: "caster" },
      matchingRule: "EXACT_NORMALIZED_JP_NAME_RARITY_AND_CLASS",
    });
    expect(
      resolveJpBannerServantMentions(
        [mention("同名(オケアノスのキャスター)", 4)],
        catalogue,
      )[0],
    ).toMatchObject({
      status: "NOT_FOUND",
      servantId: null,
    });
    const ambiguous = parseJpBannerServantCatalogue([
      sameNameOtherClass,
      sameNameCaster,
      duplicateCaster,
    ]);
    expect(
      resolveJpBannerServantMentions(
        [mention("同名(オケアノスのキャスター)", 4)],
        ambiguous,
      )[0],
    ).toMatchObject({
      status: "NOT_FOUND",
      servantId: null,
    });
    expect(
      resolveJpBannerServantMentions(
        [
          mention("キルケー(オケアノスのキャスター)", 5),
          mention("キルケー(オケアノスのアーチャー)", 4),
          mention("キルケー(のキャスター)", 4),
          mention("キルケー(オケアノスのキャスター)(水着)", 4),
          mention("キルケー(セイバー)(オケアノスのキャスター)", 4),
          mention("キルケー(オケアノスのキャスター)(セイバー)", 4),
        ],
        catalogue,
      ).every(
        (result) => result.status === "NOT_FOUND" && result.servantId === null,
      ),
    ).toBe(true);
    expect(
      resolveJpBannerServantMentions(
        [
          {
            ...mention("キルケー(オケアノスのキャスター)", 4),
            rarityLabel: "SSR",
          },
        ],
        catalogue,
      )[0],
    ).toMatchObject({ status: "RARITY_MISMATCH", servantId: null });
  });
  it("does not download a catalogue when inspection found no name mentions", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(
        html(article.replace(/<p>.*<\/p>/u, "<p>召喚期間について</p>")),
      );
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, resolveServants: true },
      { fetchFn },
    );
    expect(report.servantCatalogue.status).toBe("NO_NAME_MENTIONS");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
