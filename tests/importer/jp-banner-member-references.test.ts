import { describe, expect, it } from "vitest";
import {
  inventoryJpBannerAnnouncements,
  parseJpBannerArticle,
} from "~/server/services/jp-banner-inventory";
import {
  JP_BANNER_SERVANT_SOURCE,
  resolveJpBannerServantMentions,
} from "~/server/services/jp-banner-servants";
import {
  prepareJpBannerCampaign,
  completeJpHtmlPickupSections,
  completeJpHtmlPickupWindows,
  jpHtmlPickupServantCountMismatch,
  jpBannerRosterSourceIssues,
} from "~/server/services/jp-banner-roster";
import { jpBannerOccurrences } from "~/server/services/banner-campaign";
import {
  jpServantClass,
  jpServantClassFromAssetKey,
  lookupServantName,
  matchesJpServantClass,
  servantNameIndex,
} from "~/server/services/servant-name-lookup";
import {
  bannerImportFields,
  planBannerCampaignImport,
  planBannerPickupImport,
} from "~/server/services/banner-import-engine";
import { JP_BANNER_HTML_SECTION_LIMITS } from "~/server/services/jp-banner-schedule";
const url = "https://news.fate-go.jp/2026/member_reference_qa/";
const catalogue = [
  {
    collectionNo: 998201,
    name: "同名",
    originalName: "同名",
    rarity: 5,
    className: "assassin",
  },
  {
    collectionNo: 998202,
    name: "同名",
    originalName: "同名",
    rarity: 4,
    className: "archer",
  },
  {
    collectionNo: 998203,
    name: "別の対象",
    originalName: "別の対象",
    rarity: 5,
    className: "ruler",
  },
  {
    collectionNo: 998204,
    name: "別の対象",
    originalName: "別の対象",
    rarity: 5,
    className: "archer",
  },
];
const caption = (name = "同名(アサシン)", rarity = "★5(SSR)") =>
  `<p>※上記の「${rarity}${name}」のイラストは霊基再臨第2段階のものです。</p>`;
const member = (name: string) =>
  `<div class="heading_ttl"><span class="hd_text">${name}</span></div>`;
const html = (members: string) =>
  `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2026年1月23日 18:00～2月13日 12:59</p><div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p><p><span class="tips">期間限定サーヴァント</span></p>${members}</div></div>`;
async function resolve(
  members: string,
  document = html(members),
  servants = catalogue,
) {
  const requests: string[] = [];
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : String(input);
        requests.push(address);
        if (address === url)
          return new Response(document, {
            headers: { "content-type": "text/html" },
          });
        if (address === JP_BANNER_SERVANT_SOURCE)
          return Response.json(servants);
        throw new Error("Uncached source request");
      },
    },
  );
  return {
    report,
    section: report.articles[0]!.inspection!.htmlPickupSections.sections[0]!,
    requests,
  };
}
describe("section-scoped servant illustration captions", () => {
  it("uses an adjacent official servant profile card only to corroborate the heading class", async () => {
    const heading = member("同名(別名のアサシン)");
    const card = (src: string) =>
      `<div class="card_box"><p><img src="${src}"></p></div>`;
    const path =
      "/wp-content/uploads/all_servant_details_l/06_assassin/fixture/servant_details_l_np.png";
    const match = await resolve(heading + card(path));
    const without = await resolve(heading);
    expect(match.section.names[0]).toMatchObject({
      identityStatus: "MATCHED",
      detailAssetClass: { className: "assassin" },
      catalogueIdentity: { servantId: 998201 },
    });
    expect(match.section.evidenceHash).toBe(without.section.evidenceHash);
    for (const content of [
      heading + card(`https://other.example${path}`),
      heading + card(path.replace("assassin", "archer")),
      heading + "<p>Other content</p>" + card(path),
      card(path) + heading,
    ]) {
      const { section } = await resolve(content);
      expect(section.names[0]!.catalogueIdentity?.servantId).toBeNull();
    }
  });
  it("uses explicit ascension name changes for catalogue-backed table rows", async () => {
    const servants = [
      ...catalogue,
      {
        collectionNo: 998290,
        name: "獣の名前",
        originalName: "獣の名前",
        rarity: 5,
        className: "beastEresh",
      },
    ];
    const table = `<table><tr><th>クラス</th><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>ビースト</td><td>★★★★★</td><td></td><td>別の姿</td></tr></table>`;
    const claim = (base = "獣の名前(ビースト)", final = "別の姿") =>
      `<p>※「★5(SSR)別の姿」は、「★5(SSR)${base}」を霊基再臨第3段階にすることで名称が「★5(SSR)${final}」に変化します。</p>`;
    const document = (notes: string) =>
      html(table + notes)
        .replace(
          '<div class="heading_ttl" id="ttl1">',
          '<p>1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
        )
        .replace(
          '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
          "",
        );
    const matched = await resolve("", document(claim()), servants);
    expect(matched.section.names[0]).toMatchObject({
      identityStatus: "MATCHED",
      catalogueIdentity: { servantId: 998290 },
    });
    expect(
      matched.section.names[0]!.rarityEvidence?.mentionEvidenceHashes.length,
    ).toBeGreaterThan(0);
    for (const notes of [
      "",
      claim("獣の名前(ビースト)", "別の姿ではない"),
      claim() + claim("異なるサーヴァント"),
      claim().replace("★5(SSR)獣の名前", "★4(SR)獣の名前"),
    ]) {
      const { section } = await resolve("", document(notes), servants);
      expect(section.names[0]!.catalogueIdentity?.servantId).toBeNull();
    }
  });
  it("resolves equivalent kana only when the table gives a unique class and rarity match", async () => {
    const servant = {
      collectionNo: 998291,
      name: "ベディヴィエール",
      originalName: "ベディヴィエール",
      rarity: 3,
      className: "saber",
    };
    const table = (
      className: string,
    ) => `<table><tr><th>クラス</th><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>${className}</td><td>★★★</td><td></td><td>べディヴィエール</td></tr></table>`;
    const document = (className: string) =>
      html(table(className))
        .replace(
          '<div class="heading_ttl" id="ttl1">',
          '<p>1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
        )
        .replace(
          '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
          "",
        );
    const matched = await resolve("", document("セイバー"), [servant]);
    expect(matched.section.names[0]).toMatchObject({
      identityStatus: "MATCHED",
      catalogueIdentity: {
        servantId: 998291,
        matchingRule: "VISUALLY_EQUIVALENT_KANA_AND_CLASS_AND_RARITY",
      },
    });
    const wrongClass = await resolve("", document("アーチャー"), [servant]);
    expect(
      wrongClass.section.names[0]?.catalogueIdentity?.servantId,
    ).toBeNull();
    const ambiguous = await resolve("", document("セイバー"), [
      servant,
      { ...servant, collectionNo: 998292 },
    ]);
    expect(ambiguous.section.names[0]?.catalogueIdentity?.servantId).toBeNull();
  });
  it("resolves verified publisher aliases only against the expected Atlas identity", () => {
    const name = "巌窟王 エドモン･ダンテス";
    const dantes = {
      collectionNo: 96,
      name: "巌窟王",
      originalName: "巌窟王",
      rarity: 5,
      className: "avenger",
    };
    const monteCristo = {
      ...dantes,
      collectionNo: 410,
      name: "巌窟王 モンテ・クリスト",
      originalName: "巌窟王 モンテ・クリスト",
    };
    const resolve = (entries: (typeof dantes)[]) =>
      lookupServantName(name, servantNameIndex(entries)).named.map(
        ({ collectionNo }) => collectionNo,
      );
    expect(resolve([dantes, monteCristo])).toEqual([96]);
    expect(resolve([{ ...dantes, originalName: "別人" }, monteCristo])).toEqual(
      [],
    );
    expect(resolve([{ ...dantes, rarity: 4 }, monteCristo])).toEqual([]);
  });
  it("merges Un-Beast labels into Beast without creating a separate canonical class", () => {
    expect(jpServantClass("ビースト")).toBe("beast");
    expect(jpServantClass("アンビースト")).toBe("beast");
    expect(jpServantClassFromAssetKey("beast")).toBe("beast");
    expect(jpServantClassFromAssetKey("unBeastOlgaMarie")).toBeNull();
    expect(matchesJpServantClass("beast", "beast")).toBe(true);
    expect(matchesJpServantClass("beastEresh", "beast")).toBe(true);
    expect(matchesJpServantClass("unBeastOlgaMarie", "beast")).toBe(true);
    expect(matchesJpServantClass("unBeastOlgaMarie", "avenger")).toBe(false);
    const olga = {
      collectionNo: 444,
      name: "U-オルガマリー",
      originalName: "U-オルガマリー",
      rarity: 5,
      className: "unBeastOlgaMarie",
    };
    const index = servantNameIndex([olga]);
    expect(
      lookupServantName("U-オルガマリー(アンビースト)", index, "beast", 5)
        .named,
    ).toEqual([olga]);
  });
  it("resolves unique-base class-suffix epithets without declared rarity while rejecting ambiguous bases", () => {
    const scheherazade = {
      collectionNo: 169,
      name: "シェヘラザード",
      originalName: "シェヘラザード",
      rarity: 5,
      className: "caster",
    };
    const index = servantNameIndex([...catalogue, scheherazade]);
    expect(
      lookupServantName("シェヘラザード(不夜城のキャスター)", index).named,
    ).toEqual([scheherazade]);
    expect(
      lookupServantName("シェヘラザード(不夜城のキャスター)", index, null, 4)
        .named,
    ).toEqual([]);
    expect(
      lookupServantName("シェヘラザード(不夜城のアサシン)", index).named,
    ).toEqual([]);
    expect(lookupServantName("同名(謎のアサシン)", index).named).toEqual([]);
  });
  it("accepts dated HTML sections spanning a single envelope without a unified count only when no info_pulist card exists", async () => {
    const dated = (extraImage = "") =>
      `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2>` +
      `<p>「テストピックアップ召喚」期間 2026年1月23日(金) 18:00～1月27日(火) 12:59まで</p>` +
      `${extraImage}` +
      `<div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2026年1月23日(金) 18:00～1月25日(日) 12:59まで</p><p><span class="tips">期間限定サーヴァント</span></p>${member("同名(アサシン)")}` +
      `<div class="heading_ttl" id="ttl2"></div><p class="pu_day_tx">2026年1月25日(日) 18:00～1月27日(火) 12:59まで</p><p><span class="tips">期間限定サーヴァント</span></p>${member("別の対象(ルーラー)")}` +
      `</div></div>`;
    const withSummary = await resolve(
      "",
      dated(
        `<p>◆「テストピックアップ召喚」スケジュール◆</p><p><img src="/wp-content/uploads/2026/test/info_image_02.png" alt=""></p>`,
      ),
    );
    expect(
      completeJpHtmlPickupWindows(withSummary.report.articles[0]!.inspection!)
        ?.length,
    ).toBe(2);
    const withPulist = await resolve(
      "",
      dated(
        `<p><img src="/wp-content/uploads/2026/test/info_pulist_01.png" alt=""></p>`,
      ),
    );
    expect(
      completeJpHtmlPickupWindows(withPulist.report.articles[0]!.inspection!),
    ).toBeNull();
    const partialSpan = await resolve(
      "",
      dated().replace(
        '1月27日(火) 12:59まで</p><p><span class="tips">期間限定サーヴァント</span></p><div class="heading_ttl"><span class="hd_text">別の対象',
        '1月26日(月) 12:59まで</p><p><span class="tips">期間限定サーヴァント</span></p><div class="heading_ttl"><span class="hd_text">別の対象',
      ),
    );
    expect(
      completeJpHtmlPickupWindows(partialSpan.report.articles[0]!.inspection!),
    ).toBeNull();
  });
  it("ignores double-quoted ongoing cross-campaign comparison cards on info_pulist images", async () => {
    const document =
      `<div class="article"><div class="wrap"><h2 class="title">『「新章」開幕直前キャンペーン 第1弾ピックアップ召喚』</h2>` +
      `<p>『「新章」開幕直前キャンペーン 第1弾ピックアップ召喚』期間 2026年5月13日(水) 18:00～5月20日(水) 12:59まで</p>` +
      `<p>「★5(SSR)同名」は『「新章」開幕直前キャンペーン 第1弾ピックアップ召喚』でピックアップされるほかに、5月6日(水) 18:00より開催されている「別のピックアップ召喚」でもピックアップされます。それぞれピックアップ対象が異なりますのでご注意ください。<img src="/wp-content/uploads/2026/05/test/info_pulist_05.png" alt=""></p>` +
      `</div></div>`;
    const { report } = await resolve("", document);
    expect(
      report.articles[0]!.inspection!.schedule.scheduleImageCandidates,
    ).toEqual([]);
  });
  it("allows promoting a standalone banner campaign into a matched family while blocking cross-event reassociation", () => {
    const baseTarget = {
      id: "banner-1",
      sourceKey: "publisher:JP:pickup:test",
      familyId: null,
      name: "Raw JP Name",
      startsAt: new Date("2027-05-09T04:00:00.000Z"),
      startsAtPrecision: "EXACT" as const,
      endsAt: new Date("2027-05-28T03:59:00.000Z"),
      endsAtPrecision: "EXACT" as const,
      sourceUrl: "https://news.fate-go.jp/2025/2025_saber_pu/",
      sourceRegion: "JP_PROJECTED",
      status: "PROJECTED" as const,
      hidden: false,
      updatedAt: new Date("2026-11-27T00:00:00.000Z"),
      featured: [{ servantId: 1, soloRateUp: true }],
      summonLineups: [],
      sourceIdentities: [
        {
          sourceKey: "publisher:JP:pickup:test",
          campaignKey: "publisher:JP:campaign:standalone",
          campaign: { eventId: null, sourceRegion: "JP" },
          sourceUrl: "https://news.fate-go.jp/2025/2025_saber_pu/",
          articleContentHash: "a".repeat(64),
          periodEvidenceHash: "b".repeat(64),
        },
      ],
      sourcePublication: {
        sourceKey: "publisher:JP:pickup:test",
        ownedFields: [...bannerImportFields],
        articleContentHash: "a".repeat(64),
        periodEvidenceHash: "b".repeat(64),
        publishedContentHash: "c".repeat(64),
        timingAnchorFamilyId: null,
        timingAnchorRevision: null,
      },
    };
    const pickup = {
      sourceKey: "publisher:JP:pickup:test",
      campaignKey: "campaign:event:grand-saber",
      sourceUrl: "https://news.fate-go.jp/2025/2025_saber_pu/",
      articleContentHash: "a".repeat(64),
      periodEvidenceHash: "b".repeat(64),
      targetId: "banner-1",
      familyId: "family-grand-saber",
      fields: [...bannerImportFields],
      roster: [{ servantId: 1, rarity: 5, className: "saber" }],
      issues: [],
      values: {
        name: "Grand Duel Saber: Altria",
        startsAt: "2027-05-09T04:00:00.000Z",
        startsAtPrecision: "EXACT" as const,
        endsAt: "2027-05-28T03:59:00.000Z",
        endsAtPrecision: "EXACT" as const,
        sourceUrl: "https://news.fate-go.jp/2025/2025_saber_pu/",
        sourceRegion: "JP_PROJECTED",
        status: "PROJECTED" as const,
        familyId: "family-grand-saber",
        featured: [{ servantId: 1, soloRateUp: true }],
      },
    };
    const policy = {
      mode: "AUTOMATIC" as const,
      operations: ["CREATE", "ADOPT", "UPDATE"] as const,
      fields: [...bannerImportFields],
    };
    const promoted = planBannerPickupImport(pickup, [baseTarget], policy);
    expect(promoted.status).toBe("READY_TO_UPDATE");
    expect(promoted.operation).toBe("UPDATE");
    const otherEventTarget = {
      ...baseTarget,
      sourceIdentities: [
        {
          ...baseTarget.sourceIdentities[0]!,
          campaign: { eventId: "other-event", sourceRegion: "JP" },
        },
      ],
    };
    const blocked = planBannerPickupImport(pickup, [otherEventTarget], policy);
    expect(blocked.issues).toContain("CAMPAIGN_MEMBERSHIP_REQUIRES_REVIEW");
  });
  it("uses class-qualified table epithets without accepting conflicting or ambiguous identities", () => {
    const name = "同名(アーチャー･別名)";
    const index = servantNameIndex(catalogue);
    expect(
      lookupServantName(name, index, "archer", 4).named.map(
        ({ collectionNo }) => collectionNo,
      ),
    ).toEqual([998202]);
    expect(lookupServantName(name, index, "archer", 5).named).toEqual([]);
    expect(lookupServantName(name, index, "archer").named).toEqual([]);
    expect(lookupServantName(name, index, "assassin", 5).named).toEqual([]);
    const ambiguous = servantNameIndex([
      ...catalogue,
      { ...catalogue[1]!, collectionNo: 998299 },
    ]);
    expect(lookupServantName(name, ambiguous, "archer", 4).named).toEqual([]);
  });
  it("resolves a parenthesized alias from a roster table only when class and rarity agree", async () => {
    const table = `<table>
      <tr><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>★★★★★</td><td></td><td>知られていない名(別の対象)</td></tr>
    </table>`;
    const document = html(table)
      .replace(
        '<div class="heading_ttl" id="ttl1">',
        '<p>ルーラークラスのサーヴァントの中から1騎をピックアップする1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
      )
      .replace(
        '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
        "",
      );
    const { section } = await resolve("", document);
    expect(section.names[0]).toMatchObject({
      identityStatus: "MATCHED",
      catalogueIdentity: { servantId: 998203 },
    });
    const index = servantNameIndex(catalogue);
    expect(
      lookupServantName("知られていない名(別の対象)", index, "ruler", 4).named,
    ).toEqual([]);
    expect(
      lookupServantName("知られていない名(別の対象)", index, "ruler").named,
    ).toEqual([]);
    expect(
      lookupServantName("同名(別の対象)", index, "ruler", 5).named,
    ).toEqual([]);
    expect(
      lookupServantName("別の対象(知られていない名)", index, "ruler", 5).named,
    ).toEqual([]);
  });
  it("includes class detail notices in discovery and holds their explicit rotating-counter rules", async () => {
    const document = html(`
      <p>本召喚は『キャンペーン』ピックアップスケジュールに記載された日程で召喚内容が切り替わりますが、開催期間内において複数回おこなわれる<span>同名ピックアップ召喚は召喚回数がリセットされずに引き継がれます。</span></p>
    `).replace(
      "テストピックアップ召喚</h2>",
      "アーチャークラスのピックアップ内容をご紹介！</h2>",
    );
    const { report } = await resolve("", document);
    const [occurrence] = jpBannerOccurrences([report]);
    expect(occurrence?.article.url).toBe(url);
    expect(jpBannerRosterSourceIssues(occurrence?.article)).toEqual(
      expect.arrayContaining([
        "ROTATING_PICKUP_SCHEDULE_UNSUPPORTED",
        "ROTATING_SUMMON_COUNTER_CARRYOVER_UNSUPPORTED",
      ]),
    );
  });
  it.each([
    [1, true],
    [2, false],
  ])(
    "validates the declared distinct roster count (%i) after applying the stated class",
    async (declaredCount, complete) => {
      const table = `<table>
      <tr><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>★★★★★</td><td></td><td>別の対象</td></tr>
    </table>`;
      const document = html(table)
        .replace(
          '<div class="heading_ttl" id="ttl1">',
          `<p>ルーラークラスのサーヴァントの中から${declaredCount}騎をピックアップする2種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">`,
        )
        .replace(
          '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
          "",
        )
        .replace(
          `${table}</div></div>`,
          `${table}<div class="heading_ttl" id="ttl2"></div>${table}</div></div>`,
        );
      const { report } = await resolve("", document);
      const inspection = report.articles[0]!.inspection!;
      const windows = completeJpHtmlPickupWindows(inspection)!;
      expect(windows).toHaveLength(2);
      expect(
        windows.flatMap((window) =>
          window.names.map((name) => name.catalogueIdentity?.servantId),
        ),
      ).toEqual([998203, 998203]);
      expect(jpHtmlPickupServantCountMismatch(inspection, windows)).toBe(
        !complete,
      );
      expect(completeJpHtmlPickupSections(inspection) !== null).toBe(complete);
    },
  );
  it("does not scope a roster to a class mentioned only in campaign prose", async () => {
    const table = `<table>
      <tr><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>★★★★★</td><td></td><td>別の対象</td></tr>
    </table>`;
    const document = html(table)
      .replace(
        '<div class="heading_ttl" id="ttl1">',
        '<p>ルーラークラスの紹介にあわせて1騎をピックアップする1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
      )
      .replace(
        '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
        "",
      );
    const { section } = await resolve("", document);
    expect(section.names[0]).toMatchObject({
      className: null,
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
  });
  it("does not assign a caption for the first table servant to the final table row", async () => {
    const table = `<table>
      <tr><th>クラス</th><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr>
      <tr><td>アサシン</td><td>★★★★★</td><td></td><td>同名</td></tr>
      <tr><td>ルーラー</td><td>★★★★★</td><td></td><td>別の対象</td></tr>
    </table>`;
    const document = html(table + caption())
      .replace(
        '<div class="heading_ttl" id="ttl1">',
        '<p>1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
      )
      .replace(
        '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
        "",
      );
    const { section } = await resolve("", document);
    expect(
      section.names.map((name) => name.catalogueIdentity?.servantId),
    ).toEqual([998201, 998203]);
    expect(section.names[1]!.detailReferences).toBeUndefined();
  });
  it("keeps contradictory article-wide rarity evidence held", async () => {
    const { section } = await resolve(
      member("同名") +
        caption() +
        "<p>期間限定サーヴァント「★4(SR)同名」をピックアップ！</p>",
    );
    expect(section.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
    expect(section.names[0]!.rarityEvidence?.values).toEqual([4, 5]);
  });
  it("uses only the explicit illustrated-member claim when later prose names other variants", async () => {
    const note = caption().replace(
      "</p>",
      "※「★4(SR)同名(アーチャー)」についての別の説明。</p>",
    );
    const { section } = await resolve(member("同名") + note);
    expect(section.names[0]!.catalogueIdentity?.servantId).toBe(998201);
    expect(section.names[0]!.detailReferences).toHaveLength(1);
  });
  it("holds unparsed correction wording instead of ignoring it", async () => {
    const note =
      "<p>※上記の「★5(SSR)同名(アサシン)」ではなく「★4(SR)同名(アーチャー)」のイラストを掲載しています。</p>";
    const { section } = await resolve(member("同名") + caption() + note);
    expect(section.names[0]).toMatchObject({
      identityStatus: "UNRESOLVED",
      catalogueIdentity: { servantId: null },
    });
    expect(section.names[0]!.detailReferenceIssues).toContain(
      "HTML_SECTION_MEMBER_REFERENCE_UNPARSED",
    );
    expect(section.period?.startsAt).toBe("2026-01-23T09:00:00.000Z");
  });

  it("resolves a class/rarity variant through the normal source adapter and shared creation planner", async () => {
    const { report, section, requests } = await resolve(
      member("同名") + caption(),
    );
    expect(section.names[0]).toMatchObject({
      name: "同名",
      rarity: 5,
      className: "assassin",
      identityStatus: "MATCHED",
      catalogueIdentity: {
        servantId: 998201,
        matchingRule: "EXACT_MEMBER_DETAIL_REFERENCE_UNIQUE_CATALOGUE",
      },
    });
    expect(section.names[0]!.detailReferences![0]).toMatchObject({
      name: "同名(アサシン)",
      rarity: 5,
    });
    expect(section.names[0]!.rarityEvidence?.mentionEvidenceHashes).toEqual([
      section.names[0]!.detailReferences![0]!.evidenceHash,
    ]);
    const inspection = report.articles[0]!.inspection!;
    const campaign = prepareJpBannerCampaign(
      report,
      {
        sourceKey: "publisher:JP:campaign:member-reference-qa",
        name: "Test campaign",
        familyId: "family",
        pickups: [
          {
            sourceKey: "publisher:JP:pickup:member-reference-qa",
            sourceUrl: url,
            articleContentHash: inspection.contentHash,
            periodEvidenceHash: section.evidenceHash,
            sectionId: "ttl1",
            completeRoster: true,
            standardRates: true,
          },
        ],
      },
      {
        revision: 1,
        jpResetDay: new Date("2026-01-23"),
        naResetDay: new Date("2028-01-23"),
        referenceStartsAt: new Date("2028-01-23T04:00Z"),
        sourceStartsAt: new Date("2026-01-23T09:00Z"),
        effectiveStartsAt: new Date("2028-01-23T04:00Z"),
      },
    );
    expect(campaign.pickups[0]!.values?.featured).toEqual([
      { servantId: 998201, soloRateUp: true },
    ]);
    expect(
      planBannerCampaignImport(campaign, [], {
        operations: ["CREATE"],
        fields: bannerImportFields,
      }).rows[0]!.status,
    ).toBe("READY_TO_CREATE");
    expect(requests.sort()).toEqual([url, JP_BANNER_SERVANT_SOURCE].sort());
  });
  it("does not resolve a same-rarity variant without an explicit class", async () => {
    const { section } = await resolve(member("別の対象") + caption("別の対象"));
    expect(section.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      className: null,
      catalogueIdentity: { servantId: null },
    });
  });
  it.each([
    ["another servant", caption("別の対象(ルーラー)")],
    ["unsupported class", caption("同名(ランサー)")],
    ["conflicting rank", caption("同名(アサシン)", "★5(SR)")],
    ["unknown variant", caption("同名(別衣装)")],
    ["unverified epithet", caption("同名(謎のアサシン)")],
    [
      "contradictory captions",
      caption() + caption("同名(アーチャー)", "★4(SR)"),
    ],
  ])(
    "holds %s instead of silently selecting an identity",
    async (_reason, note) => {
      const { section } = await resolve(member("同名") + note);
      expect(section.names[0]).toMatchObject({
        identityStatus: "UNRESOLVED",
        catalogueIdentity: { servantId: null },
      });
      expect(section.names[0]!.rarityEvidence?.issues.length).toBeGreaterThan(
        0,
      );
    },
  );
  it("does not borrow a sibling's caption or a craft-essence note", async () => {
    const { section } = await resolve(
      member("同名") +
        caption() +
        member("別の対象") +
        '<p><span class="tips">期間限定概念礼装</span></p>' +
        caption("別の対象(ルーラー)"),
    );
    expect(section.names[0]!.catalogueIdentity?.servantId).toBe(998201);
    expect(section.names[1]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
    expect(section.names[1]!.detailReferences).toBeUndefined();
  });
  it("does not borrow a caption before the member heading", async () => {
    const { section } = await resolve(caption() + member("同名"));
    expect(section.names[0]).toMatchObject({
      identityStatus: "AMBIGUOUS",
      catalogueIdentity: { servantId: null },
    });
  });
  it("bounds per-member evidence and retains a diagnostic hold", async () => {
    const { section } = await resolve(
      member("同名") +
        caption().repeat(
          JP_BANNER_HTML_SECTION_LIMITS.maxReferencesPerMember + 1,
        ),
    );
    expect(section.names[0]!.detailReferenceIssues).toContain(
      "HTML_SECTION_MEMBER_REFERENCE_LIMIT",
    );
    expect(section.period?.startsAt).toBe("2026-01-23T09:00:00.000Z");
    expect(section.names[0]!.detailReferences).toHaveLength(
      JP_BANNER_HTML_SECTION_LIMITS.maxReferencesPerMember,
    );
  });
  it("preserves the section identity while binding new caption evidence to the article", () => {
    const before = parseJpBannerArticle(html(member("同名")), url);
    const after = parseJpBannerArticle(html(member("同名") + caption()), url);
    expect(after.htmlPickupSections.sections[0]!.evidenceHash).toBe(
      before.htmlPickupSections.sections[0]!.evidenceHash,
    );
    expect(after.contentHash).not.toBe(before.contentHash);
    expect(
      after.htmlPickupSections.sections[0]!.names[0]!.detailReferences![0]!
        .evidenceHash,
    ).toMatch(/^[a-f0-9]{64}$/);
  });
  it("resolves explicit form-discharge and base-outer ascension aliases even when the base name is in the catalogue", async () => {
    const prelate = {
      collectionNo: 467,
      name: "フランソワ・プレラーティ",
      originalName: "フランソワ・プレラーティ",
      rarity: 5,
      className: "caster",
    };
    const azrael = {
      collectionNo: 474,
      name: "ハサン・サッバーハ",
      originalName: "ハサン・サッバーハ",
      rarity: 5,
      className: "assassin",
    };
    const claim =
      "本召喚のピックアップ対象「★5(SSR)フランソワ･プレラーティ(フランチェスカ･プレラーティ)」は、男性の姿の「フランソワ･プレラーティ」で排出されます。";
    const document = html(
      `<table><tr><th>クラス</th><th>レアリティ</th><th colspan="2">サーヴァント名</th></tr><tr><td>キャスター</td><td>★★★★★</td><td></td><td>フランソワ･プレラーティ(フランチェスカ･プレラーティ)</td></tr></table><p>${claim}</p>`,
    )
      .replace(
        '<div class="heading_ttl" id="ttl1">',
        '<p>1種類の召喚を同時開催します。</p><div class="heading_ttl" id="ttl1">',
      )
      .replace(
        '<p class="pu_day_tx">2026年1月23日 18:00～2月13日 12:59</p>',
        "",
      );
    const { section } = await resolve("", document, [prelate]);
    expect(section.names[0]).toMatchObject({
      identityStatus: "MATCHED",
      catalogueIdentity: { servantId: 467 },
    });
    const mentionResolved = resolveJpBannerServantMentions(
      [
        {
          name: "フランソワ･プレラーティ(フランチェスカ･プレラーティ)",
          rarity: 5,
          rarityLabel: "SSR",
          context:
            "・★5(SSR)フランソワ･プレラーティ(フランチェスカ･プレラーティ)",
          evidenceHash: "0".repeat(64),
        },
      ],
      [prelate],
      { sourceUrl: url, blocks: [claim] },
    );
    expect(mentionResolved[0]).toMatchObject({
      status: "MATCHED",
      servantId: 467,
      matchingRule: "EXACT_ARTICLE_ASCENSION_ALIAS_AND_RARITY",
    });
    const azraelClaim =
      "※「★5(SSR)ハサン･サッバーハ(アズライール)」は、「★5(SSR)ハサン･サッバーハ」を霊基再臨第2段階にすることで名称が「★5(SSR)アズライール」に変化します。";
    const azraelResolved = resolveJpBannerServantMentions(
      [
        {
          name: "ハサン・サッバーハ(アズライール)",
          rarity: 5,
          rarityLabel: "SSR",
          context: "・★5(SSR)ハサン･サッバーハ(アズライール)",
          evidenceHash: "0".repeat(64),
        },
      ],
      [azrael],
      { sourceUrl: url, blocks: [azraelClaim] },
    );
    expect(azraelResolved[0]).toMatchObject({
      status: "MATCHED",
      servantId: 474,
      matchingRule: "EXACT_ARTICLE_ASCENSION_ALIAS_AND_RARITY",
    });
    const mismatched = resolveJpBannerServantMentions(
      [
        {
          name: "フランソワ･プレラーティ(フランチェスカ･プレラーティ)",
          rarity: 5,
          rarityLabel: "SSR",
          context:
            "・★5(SSR)フランソワ･プレラーティ(フランチェスカ･プレラーティ)",
          evidenceHash: "0".repeat(64),
        },
      ],
      [prelate],
      {
        sourceUrl: url,
        blocks: [
          claim.replace(
            "「フランソワ･プレラーティ」で排出",
            "「別の姿」で排出",
          ),
        ],
      },
    );
    expect(mismatched[0]!.status).toBe("NOT_FOUND");
  });
});
