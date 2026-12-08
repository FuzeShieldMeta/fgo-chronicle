import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  inventoryJpBannerAnnouncements,
  parseJpBannerArticle,
} from "~/server/services/jp-banner-inventory";
import {
  JP_BANNER_SERVANT_SOURCE,
  parseJpBannerServantCatalogue,
  resolveJpBannerHtmlSectionNames,
  resolveJpBannerServantMentions,
} from "~/server/services/jp-banner-servants";

const url = "https://news.fate-go.jp/2025/valentine2025_pu/";
const secondUrl = "https://news.fate-go.jp/2025/section_identity_test/";
// Synthetic catalogue IDs isolate matching rules; these are not real Atlas identity claims.
const catalogueRows = [
  {
    collectionNo: 990001,
    name: "刑部姫",
    originalName: "刑部姫",
    rarity: 5,
    className: "assassin",
  },
  {
    collectionNo: 990002,
    name: "ドブルイニャ・ニキチッチ",
    originalName: "ドブルイニャ・ニキチッチ",
    rarity: 4,
    className: "rider",
  },
  {
    collectionNo: 990003,
    name: "アルトリア・ペンドラゴン",
    originalName: "アルトリア・ペンドラゴン",
    rarity: 5,
    className: "saber",
  },
  {
    collectionNo: 990004,
    name: "アルトリア・ペンドラゴン",
    originalName: "アルトリア・ペンドラゴン",
    rarity: 5,
    className: "lancer",
  },
];
const catalogue = parseJpBannerServantCatalogue(catalogueRows);
const body = JSON.stringify(catalogueRows);
const provenance = {
  sourceUrl: JP_BANNER_SERVANT_SOURCE,
  contentHash: createHash("sha256").update(body).digest("hex"),
};
function html(
  names = ["刑部姫", "ドブルイニャ･ニキチッチ"],
  extra = "",
  role = "恒常サーヴァント",
) {
  return `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2025年2月12日 18:00～3月5日 12:59</p><div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2025年2月14日 18:00～3月5日 12:59</p><p><span class="tips">${role}</span></p>${names.map((name) => `<div class="heading_ttl"><span class="hd_text">${name}</span></div>`).join("")}<p><span class="tips">期間限定概念礼装</span></p>${extra}</div></div>`;
}
function sections(names?: string[], role?: string) {
  return parseJpBannerArticle(html(names, "", role), url).htmlPickupSections
    .sections;
}
async function inventory(
  options: {
    names?: string[];
    extra?: string;
    resolve?: boolean;
    failure?: "missing" | "malformed";
    articles?: string[];
    role?: string;
  } = {},
) {
  const fetchFn = vi.fn<typeof fetch>(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    if (address === JP_BANNER_SERVANT_SOURCE) {
      if (options.failure === "missing")
        throw new Error("Catalogue not in offline fixture");
      return new Response(options.failure === "malformed" ? "{}" : body, {
        headers: { "content-type": "application/json" },
      });
    }
    if (![url, secondUrl].includes(address))
      throw new Error("Live or uncached request forbidden");
    return new Response(html(options.names, options.extra, options.role), {
      headers: { "content-type": "text/html" },
    });
  });
  const report = await inventoryJpBannerAnnouncements(
    {
      articleUrls: options.articles ?? [url],
      resolveServants: options.resolve ?? true,
      projectNa: true,
    },
    { fetchFn },
  );
  return { report, inspection: report.articles[0]!.inspection!, fetchFn };
}

describe("catalogue identities for HTML section names", () => {
  it("rejects conflicting rarity labels in paragraph evidence too", () => {
    const [result] = resolveJpBannerServantMentions(
      [
        {
          name: "刑部姫",
          rarity: 5,
          rarityLabel: "SR",
          context: "source",
          evidenceHash: "paragraph",
        },
      ],
      catalogue,
    );
    expect(result).toMatchObject({
      status: "RARITY_MISMATCH",
      servantId: null,
    });
  });
  it.each([
    { rarities: [5], label: "SSR", expected: "MATCHED", id: 990101 },
    { rarities: [], label: undefined, expected: "AMBIGUOUS", id: null },
    { rarities: [5, 4], label: undefined, expected: "AMBIGUOUS", id: null },
    { rarities: [5], label: "SR", expected: "UNRESOLVED", id: null },
    { rarities: [3], label: undefined, expected: "UNRESOLVED", id: null },
  ])(
    "uses explicit article rarity without guessing a same-name variant: $rarities / $label",
    ({ rarities, label, expected, id }) => {
      const rows = [
        {
          collectionNo: 990101,
          name: "小野小町",
          originalName: "小野小町",
          rarity: 5,
          className: "caster",
        },
        {
          collectionNo: 990102,
          name: "小野小町",
          originalName: "小野小町",
          rarity: 4,
          className: "archer",
        },
      ];
      const mentions = rarities.map((rarity, index) => ({
        name: "小野小町",
        rarity,
        rarityLabel: label,
        context: "期間限定サーヴァントをピックアップ",
        evidenceHash: String(index).padStart(64, "a"),
      }));
      const result = resolveJpBannerHtmlSectionNames(
        sections(["小野小町"]),
        parseJpBannerServantCatalogue(rows),
        provenance,
        mentions,
      );
      expect(result[0]!.names[0]).toMatchObject({
        identityStatus: expected,
        catalogueIdentity: { servantId: id },
      });
      if (rarities.length)
        expect(
          result[0]!.names[0]!.rarityEvidence?.mentionEvidenceHashes,
        ).toEqual(mentions.map((m) => m.evidenceHash));
    },
  );

  it("does not use another servant's rarity or distinguish same-rarity classes", () => {
    const mention = {
      name: "別の対象",
      rarity: 5,
      context: "サーヴァントをピックアップ",
      evidenceHash: "a".repeat(64),
    };
    const result = resolveJpBannerHtmlSectionNames(
      sections(["アルトリア・ペンドラゴン"]),
      catalogue,
      provenance,
      [mention],
    );
    expect(result[0]!.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
    const sameName = resolveJpBannerHtmlSectionNames(
      sections(["アルトリア・ペンドラゴン"]),
      catalogue,
      provenance,
      [{ ...mention, name: "アルトリア・ペンドラゴン" }],
    );
    expect(sameName[0]!.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
  });
  it("resolves unique names while keeping raw source claims and evidence unchanged", () => {
    const source = sections(),
      before = structuredClone(source);
    const resolved = resolveJpBannerHtmlSectionNames(
      source,
      catalogue,
      provenance,
    );
    expect(
      resolved[0]!.names.map((member) => member.catalogueIdentity!.servantId),
    ).toEqual([990001, 990002]);
    expect(resolved[0]!.names.map((member) => member.identityStatus)).toEqual([
      "MATCHED",
      "MATCHED",
    ]);
    expect(
      resolved[0]!.names.map((member) => [member.rarity, member.className]),
    ).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(resolved[0]!.names[0]!.catalogueIdentity).toMatchObject({
      sourceUrl: JP_BANNER_SERVANT_SOURCE,
      contentHash: provenance.contentHash,
      candidates: [
        { servantId: 990001, name: "刑部姫", rarity: 5, className: "assassin" },
      ],
      matchingRule: "EXACT_NORMALIZED_JP_NAME_UNIQUE_CATALOGUE",
      pickupMembershipConfirmed: false,
    });
    expect(resolved[0]!.evidenceHash).toBe(before[0]!.evidenceHash);
    expect(resolved[0]!.names.map((member) => member.evidenceHash)).toEqual(
      before[0]!.names.map((member) => member.evidenceHash),
    );
    expect(source).toEqual(before);
    expect(resolved[0]!.publicationAllowed).toBe(false);
    expect(resolved[0]!.rosterComplete).toBe(false);
  });
  it.each([
    "恒常サーヴァント",
    "ストーリー召喚サーヴァント",
    "期間限定サーヴァント",
  ])("keeps same-name variants ambiguous regardless of role: %s", (role) => {
    const member = resolveJpBannerHtmlSectionNames(
      sections(["アルトリア･ペンドラゴン"], role),
      catalogue,
      provenance,
    )[0]!.names[0]!;
    expect(member.identityStatus).toBe("AMBIGUOUS");
    expect(member.catalogueIdentity!.servantId).toBeNull();
    expect(
      member.catalogueIdentity!.candidates.map(
        (candidate) => candidate.servantId,
      ),
    ).toEqual([990003, 990004]);
  });
  it("uses a recognized explicit class suffix without inferring a source rarity", () => {
    const member = resolveJpBannerHtmlSectionNames(
      sections(["アルトリア･ペンドラゴン（ランサー）"]),
      catalogue,
      provenance,
    )[0]!.names[0]!;
    expect(member.identityStatus).toBe("MATCHED");
    expect(member.catalogueIdentity).toMatchObject({
      servantId: 990004,
      classHint: { label: "ランサー", className: "lancer" },
      matchingRule: "EXACT_NORMALIZED_JP_NAME_AND_CLASS_UNIQUE_CATALOGUE",
    });
    expect(member.rarity).toBeNull();
    expect(member.className).toBeNull();
  });
  it("shares catalogue-backed composite aliases without filling unknown source rarity or class", () => {
    const rows = [{ ...catalogueRows[1]!, overwriteName: "別名" }];
    const source = sections(["別名(ライダー)(ドブルイニャ・ニキチッチ)"]);
    const before = structuredClone(source);
    const result = resolveJpBannerHtmlSectionNames(
      source,
      parseJpBannerServantCatalogue(rows),
      {
        sourceUrl: provenance.sourceUrl,
        contentHash: createHash("sha256")
          .update(JSON.stringify(rows))
          .digest("hex"),
      },
    );
    expect(source).toEqual(before);
    expect(result[0]!.names[0]).toMatchObject({
      name: "別名(ライダー)(ドブルイニャ・ニキチッチ)",
      identityStatus: "MATCHED",
      rarity: null,
      className: null,
      catalogueIdentity: {
        servantId: 990002,
        catalogueNameParts: ["別名", "ドブルイニャ・ニキチッチ"],
        matchingRule: "EXACT_CATALOGUE_NAME_COMPONENTS_UNIQUE_CATALOGUE",
        pickupMembershipConfirmed: false,
      },
    });
    expect(result[0]!.publicationAllowed).toBe(false);
  });
  it("holds an ambiguous catalogue alias in a section even when its raw source role says limited", () => {
    const rows = catalogueRows
      .slice(0, 2)
      .map((row) => ({ ...row, overwriteName: "同じ別名" }));
    const result = resolveJpBannerHtmlSectionNames(
      sections(["同じ別名"], "期間限定サーヴァント"),
      parseJpBannerServantCatalogue(rows),
      provenance,
    );
    expect(result[0]!.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      rarity: null,
      className: null,
      catalogueIdentity: { servantId: null },
    });
  });
  it("prefers an exact full catalogue name over interpreting its suffix", () => {
    const exact = parseJpBannerServantCatalogue([
      ...catalogueRows,
      {
        collectionNo: 990005,
        name: "アルトリア・ペンドラゴン(ランサー)",
        originalName: "アルトリア・ペンドラゴン(ランサー)",
        rarity: 4,
        className: "caster",
      },
    ]);
    const member = resolveJpBannerHtmlSectionNames(
      sections(["アルトリア･ペンドラゴン(ランサー)"]),
      exact,
      provenance,
    )[0]!.names[0]!;
    expect(member.catalogueIdentity).toMatchObject({
      servantId: 990005,
      classHint: null,
      matchingRule: "EXACT_NORMALIZED_JP_NAME_UNIQUE_CATALOGUE",
    });
  });
  it.each([
    "アルトリア･ペンドラゴン(別衣装)",
    "アルトリア",
    "Artoria",
    "未確認",
  ])(
    "does not strip unknown suffixes or use fuzzy/translated aliases: %s",
    (name) => {
      const member = resolveJpBannerHtmlSectionNames(
        sections([name]),
        catalogue,
        provenance,
      )[0]!.names[0]!;
      expect(member.identityStatus).toBe("NOT_FOUND");
      expect(member.catalogueIdentity!.servantId).toBeNull();
      expect(member.catalogueIdentity!.candidates).toEqual([]);
    },
  );
  it("normalizes whitespace and width while retaining the original source spelling", () => {
    const member = resolveJpBannerHtmlSectionNames(
      sections(["ドブルイニャ･ ニキチッチ"]),
      catalogue,
      provenance,
    )[0]!.names[0]!;
    expect(member.name).toBe("ドブルイニャ･ ニキチッチ");
    expect(member.catalogueIdentity!.servantId).toBe(990002);
  });
  it("counts duplicate catalogue records for the same ID once", () => {
    const duplicate = parseJpBannerServantCatalogue([
      ...catalogueRows,
      catalogueRows[0]!,
    ]);
    const member = resolveJpBannerHtmlSectionNames(
      sections(["刑部姫"]),
      duplicate,
      provenance,
    )[0]!.names[0]!;
    expect(member.identityStatus).toBe("MATCHED");
    expect(
      member.catalogueIdentity!.candidates.map(
        (candidate) => candidate.servantId,
      ),
    ).toEqual([990001]);
  });
  it("retains the normal paragraph rarity constraint and its existing rule", () => {
    const matched = resolveJpBannerServantMentions(
      [
        {
          name: "刑部姫",
          rarity: 5,
          evidenceHash: "paragraph",
          context: "source",
        },
      ],
      catalogue,
    )[0]!;
    const mismatch = resolveJpBannerServantMentions(
      [
        {
          name: "刑部姫",
          rarity: 4,
          evidenceHash: "paragraph",
          context: "source",
        },
      ],
      catalogue,
    )[0]!;
    expect(matched).toMatchObject({
      status: "MATCHED",
      servantId: 990001,
      matchingRule: "EXACT_NORMALIZED_JP_NAME_AND_RARITY",
    });
    expect(mismatch).toMatchObject({
      status: "RARITY_MISMATCH",
      servantId: null,
      matchingRule: "EXACT_NORMALIZED_JP_NAME_AND_RARITY",
    });
  });
  it("replaces stale resolution metadata on an explicit new catalogue pass", () => {
    const old = resolveJpBannerHtmlSectionNames(
      sections(["刑部姫"]),
      catalogue,
      provenance,
    );
    const changed = resolveJpBannerHtmlSectionNames(
      old,
      catalogue.filter((member) => member.collectionNo !== 990001),
      {
        sourceUrl: JP_BANNER_SERVANT_SOURCE,
        contentHash: "a".repeat(64),
      },
    );
    expect(changed[0]!.names[0]!.identityStatus).toBe("NOT_FOUND");
    expect(changed[0]!.names[0]!.catalogueIdentity).toMatchObject({
      servantId: null,
      contentHash: "a".repeat(64),
    });
    expect(old[0]!.names[0]!.catalogueIdentity!.servantId).toBe(990001);
  });
  it("resolves section-only notices and builds projection from the enriched names", async () => {
    const { report, inspection, fetchFn } = await inventory();
    expect(inspection.schedule.servantMentions).toEqual([]);
    expect(report.servantCatalogue).toMatchObject({
      status: "SUCCEEDED",
      contentHash: provenance.contentHash,
    });
    expect(
      inspection.htmlPickupSections.sections[0]!.names.map(
        (member) => member.catalogueIdentity!.servantId,
      ),
    ).toEqual([990001, 990002]);
    expect(
      inspection.naProjection!.htmlSectionWindows[0]!.names.map(
        (member) => member.catalogueIdentity!.servantId,
      ),
    ).toEqual([990001, 990002]);
    expect(inspection.naProjection!.htmlSectionWindows[0]!.identityStatus).toBe(
      "UNRESOLVED",
    ); // Permanent banner identity is still unregistered.
    expect(inspection.naProjection!.publicationAllowed).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report.counts).toMatchObject({
      matchedServantNameMentions: 0,
      matchedHtmlSectionNames: 2,
      unresolvedHtmlSectionNames: 0,
    });
  });
  it("carries ambiguous matches into the preview without choosing a variant", async () => {
    const { report, inspection } = await inventory({
      names: ["アルトリア･ペンドラゴン"],
      role: "ストーリー召喚サーヴァント",
    });
    const member = inspection.naProjection!.htmlSectionWindows[0]!.names[0]!;
    expect(member.identityStatus).toBe("AMBIGUOUS");
    expect(member.catalogueIdentity!.servantId).toBeNull();
    expect(member.rarity).toBeNull();
    expect(report.counts).toMatchObject({
      matchedHtmlSectionNames: 0,
      unresolvedHtmlSectionNames: 1,
    });
    expect(
      inspection.naProjection!.htmlSectionWindows[0]!.publicationAllowed,
    ).toBe(false);
  });
  it("shares one catalogue response across paragraph and section consumers and multiple articles", async () => {
    const { report, fetchFn } = await inventory({
      articles: [url, secondUrl],
      extra: "<p>期間限定サーヴァント「★5(SSR)刑部姫」をピックアップ！</p>",
    });
    expect(
      fetchFn.mock.calls.filter(
        ([input]) =>
          (input instanceof Request ? input.url : input.toString()) ===
          JP_BANNER_SERVANT_SOURCE,
      ),
    ).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    for (const article of report.articles) {
      expect(article.inspection!.servantIdentities![0]).toMatchObject({
        status: "MATCHED",
        servantId: 990001,
      });
      expect(
        article.inspection!.naProjection!.htmlSectionWindows[0]!.names[0]!
          .catalogueIdentity!.servantId,
      ).toBe(990001);
    }
  });
  it("does not request or infer catalogue identities without the resolution option", async () => {
    const { report, inspection, fetchFn } = await inventory({ resolve: false });
    expect(report.servantCatalogue.status).toBe("NOT_REQUESTED");
    expect(report.counts).toMatchObject({
      matchedHtmlSectionNames: 0,
      unresolvedHtmlSectionNames: 0,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(
      inspection.htmlPickupSections.sections[0]!.names.map(
        (member) => member.identityStatus,
      ),
    ).toEqual(["UNRESOLVED", "UNRESOLVED"]);
    expect(
      inspection.naProjection!.htmlSectionWindows[0]!.names[0]!
        .catalogueIdentity,
    ).toBeUndefined();
  });
  it.each(["missing", "malformed"] as const)(
    "leaves source identities unresolved when the offline catalogue is %s",
    async (failure) => {
      const { report, inspection, fetchFn } = await inventory({ failure });
      expect(report.servantCatalogue.status).toBe("FAILED");
      expect(report.status).toBe("partial_failure");
      expect(report.counts).toMatchObject({
        matchedHtmlSectionNames: 0,
        unresolvedHtmlSectionNames: 2,
      });
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(
        inspection.htmlPickupSections.sections[0]!.names[0]!.identityStatus,
      ).toBe("UNRESOLVED");
      expect(
        inspection.naProjection!.htmlSectionWindows[0]!.names[0]!
          .catalogueIdentity,
      ).toBeUndefined();
    },
  );
  it("does not clear article holds or infer rates after a catalogue match", async () => {
    const { inspection } = await inventory({
      extra: "<p>説明</p>".repeat(1025),
    });
    const section = inspection.htmlPickupSections.sections[0]!;
    expect(section.names[0]!.identityStatus).toBe("MATCHED");
    expect(section.issues).toContain("NOTICE_EVIDENCE_UNRESOLVED");
    expect(section.status).toBe("HELD");
    expect(inspection.naProjection!.htmlSectionWindows[0]!).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
      rosterComplete: false,
      publicationAllowed: false,
    });
    expect(section.names[0]).not.toHaveProperty("soloRateUp");
  });
  it("skips catalogue retrieval when neither evidence format contains a name", async () => {
    const { report, fetchFn } = await inventory({ names: [] });
    expect(report.servantCatalogue.status).toBe("NO_NAME_MENTIONS");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
