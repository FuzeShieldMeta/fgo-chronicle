import { describe, expect, it, vi } from "vitest";
import {
  inventoryJpBannerAnnouncements,
  parseJpBannerArticle,
} from "~/server/services/jp-banner-inventory";
import { previewJpBannerProjection } from "~/server/services/jp-banner-projection";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import {
  jpBannerIdentityTargetHash,
  previewJpBannerIdentityMap,
} from "~/server/services/jp-banner-identity";

const url = "https://news.fate-go.jp/2025/valentine2025_pu/";
const title = "バレンタイン2025ピックアップ召喚";
const envelope = `<p>「${title}」期間 2025年2月12日 18:00～3月5日 12:59</p>`;
// Reduced from the saved Valentine/CBC HTML. Titles and failure edits are scaffolding.
const members = (names: string[], role = "恒常サーヴァント") =>
  `<p><span class="tips">${role}</span></p>${names.map((name) => `<div class="heading_ttl"><div class="item_box"><div class="text_box"><span class="hd_text">${name}</span></div></div></div>`).join("")}`;
const section = (
  id: string,
  date = "2025年2月14日 18:00～3月5日 12:59",
  names = ["刑部姫", "ドブルイニャ･ニキチッチ"],
) =>
  `<div class="heading_ttl" id="${id}"><img src="/wp-content/uploads/heading.png" alt=""></div><div class="pu_day"><p class="pu_day_tx">${date}</p></div>${members(names)}<p><span class="tips">期間限定概念礼装</span></p><span class="hd_text">架空の概念礼装</span>`;
const html = (body: string, header = envelope) =>
  `<div class="article"><div class="wrap"><h2 class="title">${title}</h2>${header}${body}</div></div>`;
function inspect(body: string, header = envelope) {
  const article = parseJpBannerArticle(html(body, header), url);
  const projection = previewJpBannerProjection(
    article.schedule,
    article.kind,
    article.htmlPickupSections.sections,
  );
  return { article, sections: article.htmlPickupSections.sections, projection };
}

describe("read-only HTML pickup sections", () => {
  it("retains non-pickup scope issues even if linked clocks agree", () => {
    const { sections } = inspect(
      linkedIndex("イベント開催期間 2025年2月14日 18:00～3月5日 12:59", [
        "ttl1",
      ]) + section("ttl1"),
    );
    expect(sections[0]!.issues).toContain("NON_PICKUP_HTML_SECTION_PERIOD");
  });
  it("does not turn an untimed navigation group into a pickup window", () => {
    const index = linkedIndex("2025年2月14日(金)～2月20日(木)開始", ["ttl1"]);
    const known = inspect(index + section("ttl1"));
    expect(known.sections[0]!.period?.startsAt).toBe(
      "2025-02-14T09:00:00.000Z",
    );
    expect(known.sections[0]!.issues).toEqual([]);
    const unknown = inspect(index + undatedSection("ttl1", "対象"));
    expect(unknown.sections[0]!.issues).toContain("HTML_SECTION_DATE_MISSING");
  });
  const linkedIndex = (date: string, targets = ["ttlb1", "ttlb2"]) =>
    `<div class="period_bg"><p class="period_tx">${date}</p></div><div class="pu_im_list">${targets.map((id) => `<a href="#${id}"><img src="/wp-content/uploads/button.png"></a>`).join("")}</div>`;
  const undatedSection = (id: string, name: string) =>
    `<div class="heading_ttl" id="${id}"></div>${members([name])}`;
  it("uses explicit local pickup links to share a period without borrowing adjacent servant dates", () => {
    const { sections } = inspect(
      linkedIndex("2025年2月14日 18:00～3月5日 12:59") +
        undatedSection("ttlb1", "先の対象") +
        undatedSection("ttlb2", "次の対象"),
    );
    expect(sections.map((s) => s.period?.startsAt)).toEqual([
      "2025-02-14T09:00:00.000Z",
      "2025-02-14T09:00:00.000Z",
    ]);
    expect(
      sections.every((s) => s.issues.length === 0 && s.dateLinks?.length === 1),
    ).toBe(true);
    expect(sections[0]!.dateLinks![0]!.evidenceHash).not.toBe(
      sections[1]!.dateLinks![0]!.evidenceHash,
    );
  });
  it("holds conflicts between a linked period and the section's local period", () => {
    const { sections } = inspect(
      linkedIndex("2025年2月14日 18:00～3月5日 12:59", ["ttl1"]) +
        section("ttl1", "2025年2月15日 18:00～3月5日 12:59"),
    );
    expect(sections[0]!.issues).toContain("HTML_SECTION_DATE_LINK_CONFLICT");
    expect(sections[0]!.status).toBe("HELD");
  });
  it.each(["duplicate", "external", "intervening"])(
    "does not trust %s pickup index links",
    (mode) => {
      let index = linkedIndex(
        "2025年2月14日 18:00～3月5日 12:59",
        mode === "duplicate" ? ["ttlb1", "ttlb1"] : ["ttlb1"],
      );
      if (mode === "external")
        index = index.replace(
          'href="#ttlb1"',
          'href="https://example.com/#ttlb1"',
        );
      if (mode === "intervening")
        index = index.replace(
          '<div class="pu_im_list">',
          '<p>別の説明</p><div class="pu_im_list">',
        );
      const { sections } = inspect(index + undatedSection("ttlb1", "対象"));
      expect(sections[0]!.status).toBe("HELD");
      expect(sections[0]!.issues).toContain(
        mode === "duplicate"
          ? "DUPLICATE_HTML_SECTION_DATE_LINK"
          : "HTML_SECTION_DATE_MISSING",
      );
    },
  );
  const precedingSection = (id: string, date: string, name: string) =>
    `<div class="period_bg"><p class="period_tx">${date}</p></div><!-- spacer --><br><div class="heading_ttl" id="${id}"></div><p><span class="tips">期間限定サーヴァント</span></p><div class="heading_ttl" id="ttl"><span class="hd_text">${name}</span></div>`;

  it("binds adjacent preceding periods to their own pickup, including repeated member heading IDs", () => {
    const { sections } = inspect(
      precedingSection(
        "ttlb1",
        "2025年2月14日 18:00～2月20日 12:59",
        "先の対象",
      ) +
        precedingSection(
          "ttlb2",
          "2025年2月21日 18:00～3月5日 12:59",
          "次の対象",
        ),
    );
    expect(
      sections.map((s) => ({
        id: s.sectionId,
        startsAt: s.period?.startsAt,
        endsAt: s.period?.endsAt,
        names: s.names.map((n) => n.name),
        issues: s.issues,
      })),
    ).toEqual([
      {
        id: "ttlb1",
        startsAt: "2025-02-14T09:00:00.000Z",
        endsAt: "2025-02-20T03:59:00.000Z",
        names: ["先の対象"],
        issues: [],
      },
      {
        id: "ttlb2",
        startsAt: "2025-02-21T09:00:00.000Z",
        endsAt: "2025-03-05T03:59:00.000Z",
        names: ["次の対象"],
        issues: [],
      },
    ]);
  });

  it("does not borrow a preceding period across intervening content", () => {
    const source = precedingSection(
      "ttlb1",
      "2025年2月14日 18:00～3月5日 12:59",
      "対象",
    ).replace("<!-- spacer -->", "<p>別の説明</p>");
    const { sections } = inspect(source);
    expect(sections[0]!.period).toBeNull();
    expect(sections[0]!.issues).toContain("HTML_SECTION_DATE_MISSING");
  });

  it("holds conflicting inside and preceding dates instead of choosing one", () => {
    const source = precedingSection(
      "ttlb1",
      "2025年2月14日 18:00～3月5日 12:59",
      "対象",
    ).replace(
      '<p><span class="tips">',
      '<p class="pu_day_tx">2025年2月15日 18:00～3月5日 12:59</p><p><span class="tips">',
    );
    const { sections } = inspect(source);
    expect(sections[0]!.period).toBeNull();
    expect(sections[0]!.issues.length).toBeGreaterThan(0);
  });
  it("keeps shared names in one source window and projects siblings from the same reset pair", () => {
    const { article, sections, projection } = inspect(
      section("ttl1", "2025年2月12日 18:00～3月5日 12:59", ["小野小町"]) +
        section("ttl2"),
    );
    expect(sections).toHaveLength(2);
    expect(sections[1]!.names.map((member) => member.name)).toEqual([
      "刑部姫",
      "ドブルイニャ･ニキチッチ",
    ]);
    expect(sections[1]!.period).toMatchObject({
      startsAt: "2025-02-14T09:00:00.000Z",
      endsAt: "2025-03-05T03:59:00.000Z",
    });
    expect(
      projection.htmlSectionWindows.map((row) => [
        row.projectedStartsAt,
        row.projectedEndsAt,
      ]),
    ).toEqual([
      ["2027-02-12T04:00:00.000Z", "2027-03-05T03:59:00.000Z"],
      ["2027-02-14T04:00:00.000Z", "2027-03-05T03:59:00.000Z"],
    ]);
    expect(
      projection.htmlSectionWindows[1]!.startOffsetMs! -
        projection.htmlSectionWindows[0]!.startOffsetMs!,
    ).toBe(172800000);
    expect(
      sections[1]!.names.every(
        (member) =>
          member.rarity === null &&
          member.className === null &&
          member.identityStatus === "UNRESOLVED",
      ),
    ).toBe(true);
    expect(
      sections.every((row) => !row.rosterComplete && !row.publicationAllowed),
    ).toBe(true);
    expect(
      article.schedule.periods.some(
        (row) => row.evidenceHash === sections[1]!.evidenceHash,
      ),
    ).toBe(false);
    expect(projection.publicationAllowed).toBe(false);
  });
  it("retains disjoint appearances of an ambiguous name without merging or identifying variants", () => {
    const { sections } = inspect(
      section("ttl3", "2025年2月15日 18:00～2月17日 12:59", [
        "アルトリア･ペンドラゴン",
      ]) +
        section("ttl19", "2025年2月23日 18:00～2月25日 12:59", [
          "アルトリア･ペンドラゴン",
        ]),
    );
    expect(sections.map((row) => row.sectionId)).toEqual(["ttl3", "ttl19"]);
    expect(sections.map((row) => row.period!.startsAt)).toEqual([
      "2025-02-15T09:00:00.000Z",
      "2025-02-23T09:00:00.000Z",
    ]);
    expect(sections[0]!.names[0]).toMatchObject({
      name: "アルトリア･ペンドラゴン",
      className: null,
      rarity: null,
      identityStatus: "UNRESOLVED",
    });
  });
  it("preserves ordinary labelled windows alongside section-backed windows", () => {
    const { projection } = inspect(
      "<p>「別のピックアップ召喚」期間 2025年2月13日 18:00～3月5日 12:59</p>" +
        section("ttl1"),
    );
    expect(
      projection.windows.map((row) => [row.subject, row.projectedStartsAt]),
    ).toEqual([
      [title, "2027-02-12T04:00:00.000Z"],
      ["別のピックアップ召喚", "2027-02-13T04:00:00.000Z"],
    ]);
    expect(projection.htmlSectionWindows).toHaveLength(1);
    expect(projection.htmlSectionWindows[0]!).toMatchObject({
      sectionId: "ttl1",
      projectedStartsAt: "2027-02-14T04:00:00.000Z",
      identityStatus: "UNRESOLVED",
      publicationAllowed: false,
    });
    expect(projection.unprojectedPeriodCount).toBe(0);
  });
  it("keeps a missing first section held without shifting the next section's projection", () => {
    const { projection } = inspect(
      '<div class="heading_ttl" id="ttl1"></div>' +
        members(["先の対象"]) +
        section("ttl2"),
    );
    expect(
      projection.htmlSectionWindows.map((row) => [
        row.sectionId,
        row.projectedStartsAt,
      ]),
    ).toEqual([
      ["ttl1", null],
      ["ttl2", "2027-02-14T04:00:00.000Z"],
    ]);
    expect(projection.status).toBe("PARTIAL");
  });
  it("never assigns the envelope or a sibling date to a date-less CBC-style anchor", () => {
    const { sections, projection } = inspect(
      section("ttl1") +
        '<div class="heading_ttl" id="ttl16"></div>' +
        members(["対象名"]),
    );
    expect(sections[1]!.period).toBeNull();
    expect(sections[1]!.issues).toContain("HTML_SECTION_DATE_MISSING");
    expect(projection.htmlSectionWindows[1]).toMatchObject({
      status: "HELD",
      sourceStartsAt: null,
      projectedStartsAt: null,
    });
    expect(projection.status).toBe("PARTIAL");
    expect(projection.unprojectedHtmlSectionCount).toBe(1);
  });
  it.each([
    ["2025年2月30日 18:00～3月5日 12:59", "INVALID_DATE_OR_TIME"],
    ["2025年2月14日～3月5日 12:59", "TIME_MISSING"],
    ["2025年2月14日 18:00～2月13日 12:59", "REVERSED_PERIOD"],
    ["2025年2月14日 18:00:30～3月5日 12:59", "UNSUPPORTED_TIME_PRECISION"],
    ["2025年2月14日 18:00～3月5日 12:59 UTC", "UNSUPPORTED_TIMEZONE"],
    ["2025/2/14 18:00～2025/3/5 12:59", "HTML_SECTION_DATE_UNPARSED"],
    [
      "クエスト開放期間 2025年2月14日 18:00～3月5日 12:59",
      "NON_PICKUP_HTML_SECTION_PERIOD",
    ],
    [
      "2025年2月14日 18:00～3月5日 12:59、2025年2月15日 18:00～3月5日 12:59",
      "MULTIPLE_HTML_SECTION_RANGES",
    ],
  ])("holds malformed or unsupported section clocks: %s", (date, issue) => {
    const { sections, projection } = inspect(section("ttl1", date));
    expect(sections[0]!.issues).toContain(issue);
    expect(projection.htmlSectionWindows[0]).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
      projectedEndsAt: null,
    });
  });
  it("holds conflicting date blocks instead of choosing one", () => {
    const body = section("ttl1").replace(
      '</div><p><span class="tips">',
      '</div><p class="pu_day_tx">2025年2月15日 18:00～3月5日 12:59</p><p><span class="tips">',
    );
    const { sections } = inspect(body);
    expect(sections[0]!.issues).toContain("MULTIPLE_HTML_SECTION_DATES");
    expect(sections[0]!.period).toBeNull();
  });
  it("holds conditional clock examples rather than presenting an actual pickup period", () => {
    const { sections, projection } = inspect(
      section("ttl1", "例えば2025年2月14日 18:00～3月5日 12:59の場合"),
    );
    expect(sections[0]!.issues).toContain("CONDITIONAL_HTML_SECTION_DATE");
    expect(projection.htmlSectionWindows[0]!.projectedStartsAt).toBeNull();
  });
  it("preserves an explicit midnight rather than treating it as a missing clock", () => {
    const { sections, projection } = inspect(
      section("ttl1", "2025年2月14日 00:00～3月5日 00:00"),
    );
    expect(sections[0]!.period!.startsAt).toBe("2025-02-13T15:00:00.000Z");
    expect(projection.htmlSectionWindows[0]!.projectedStartsAt).toBe(
      "2027-02-14T04:00:00.000Z",
    );
  });
  it("keeps restricted notices and image-reference overflow held", () => {
    const restricted = parseJpBannerArticle(
      html(section("ttl1")).replace(title, `福袋 ${title}`),
      url,
    );
    expect(restricted.htmlPickupSections.sections[0]!.issues).toContain(
      "RESTRICTED_SUMMON_NOTICE",
    );
    const { article, projection } = inspect(
      section("ttl1") + '<img src="/wp-content/uploads/extra.png">'.repeat(101),
    );
    expect(article.reasons).toContain("IMAGE_REFERENCE_LIMIT");
    expect(projection.htmlSectionWindows[0]!.projectedStartsAt).not.toBeNull();
    expect(article.imageReferences.length).toBeLessThanOrEqual(100);
    expect(projection.htmlSectionWindows[0]!.publicationAllowed).toBe(false);
  });
  it("holds every duplicate anchor participant, including collisions with other elements", () => {
    const duplicate = inspect(section("ttl1") + section("ttl1"));
    expect(
      duplicate.sections.every((row) =>
        row.issues.includes("DUPLICATE_HTML_SECTION_ID"),
      ),
    ).toBe(true);
    expect(
      inspect(section("ttl1") + '<a id="ttl1"></a>').sections[0]!.issues,
    ).toContain("DUPLICATE_HTML_SECTION_ID");
  });
  it("stops at Craft Essence roles and ignores image alt text as names", () => {
    const { sections } = inspect(
      section("ttl1", undefined, []).replace('alt=""', 'alt="刑部姫"'),
    );
    expect(sections[0]!.names).toEqual([]);
    expect(sections[0]!.issues).toContain("HTML_SECTION_SERVANT_NAMES_MISSING");
  });
  it.each([
    "<h3>イベントボーナス</h3>",
    "<hr>",
    '<div class="heading_ttl" id="craft_essence"></div>',
    '<div id="unrelated_content"></div>',
  ])("stops at a non-pickup boundary: %s", (boundary) => {
    const body =
      '<div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2025年2月14日 18:00～3月5日 12:59</p>' +
      boundary +
      members(["別の対象"]);
    expect(inspect(body).sections[0]!.names).toEqual([]);
  });
  it("does not borrow names or dates from a different parent container", () => {
    const body =
      '<div><div class="heading_ttl" id="ttl1"></div></div><p class="pu_day_tx">2025年2月14日 18:00～3月5日 12:59</p>' +
      members(["別の対象"]);
    const { sections } = inspect(body);
    expect(sections[0]!.issues).toContain("HTML_SECTION_SCOPE_UNSUPPORTED");
    expect(sections[0]!.names).toEqual([]);
    expect(sections[0]!.period).toBeNull();
  });
  it("does not accept a name without a servant-role label", () => {
    const { sections } = inspect(
      section("ttl1").replace(
        'class="tips">恒常サーヴァント',
        'class="other">恒常サーヴァント',
      ),
    );
    expect(sections[0]!.names).toEqual([]);
    expect(sections[0]!.issues).toContain("HTML_SECTION_SERVANT_ROLE_MISSING");
  });
  it("retains source timestamps but holds an incomplete article and its projections", () => {
    const { article, sections, projection } = inspect(
      section("ttl1") + "<p>説明</p>".repeat(1025),
    );
    expect(article.reasons).toContain("ARTICLE_EVIDENCE_LIMIT");
    expect(sections[0]!.period!.startsAt).toBe("2025-02-14T09:00:00.000Z");
    expect(sections[0]!.issues).toContain("NOTICE_EVIDENCE_UNRESOLVED");
    expect(projection.htmlSectionWindows[0]).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
    });
    expect(projection.windows).toEqual([]);
    expect(projection.htmlSectionWindows[0]!.startOffsetMs).toBe(172800000);
  });
  it("requires an unambiguous notice anchor for reset projection", () => {
    const { sections, projection } = inspect(section("ttl1"), "");
    expect(sections[0]!.period!.startsAt).toBe("2025-02-14T09:00:00.000Z");
    expect(projection.htmlSectionWindows[0]!.issues).toContain(
      "NO_UNAMBIGUOUS_NOTICE_ANCHOR",
    );
    expect(projection.htmlSectionWindows[0]!.projectedStartsAt).toBeNull();
  });
  it("bounds section and name output without hiding the corresponding holds", () => {
    const many = inspect(
      Array.from({ length: 101 }, (_, index) =>
        section(`ttl${index + 1}`),
      ).join(""),
    );
    expect(many.article.htmlPickupSections.observedAnchors).toBe(101);
    expect(many.sections).toHaveLength(100);
    expect(
      many.sections.every((row) =>
        row.issues.includes("HTML_SECTION_COUNT_LIMIT"),
      ),
    ).toBe(true);
    const names = inspect(
      section(
        "ttl1",
        undefined,
        Array.from({ length: 21 }, (_, index) => `対象${index}`),
      ),
    ).sections[0]!;
    expect(names.names).toHaveLength(20);
    expect(names.issues).toContain("HTML_SECTION_NAME_LIMIT");
  });
  it("rejects oversized date text instead of validating a truncated prefix", () => {
    const { sections } = inspect(
      section("ttl1", "2025年2月14日 18:00～3月5日 12:59" + "文".repeat(4100)),
    );
    expect(sections[0]!.issues).toContain("HTML_SECTION_DATE_LIMIT");
    expect(sections[0]!.rawDates[0]!.length).toBe(4000);
    expect(sections[0]!.period).toBeNull();
  });
  it("keeps source revisions traceable and never treats section IDs as permanent banner IDs", () => {
    const before = inspect(section("ttl1")),
      after = inspect(section("ttl1", undefined, ["別の名前"]));
    expect(after.sections[0]!.evidenceHash).not.toBe(
      before.sections[0]!.evidenceHash,
    );
    expect(after.article.contentHash).not.toBe(before.article.contentHash);
    expect(
      inspect(section("ttl1") + section("ttl2")).sections.map(
        (row) => row.evidenceHash,
      )[0],
    ).not.toBe(
      inspect(section("ttl1") + section("ttl2")).sections[1]!.evidenceHash,
    );
  });
  it("carries sections through offline inventory but cannot bind them as accepted pickup identity evidence", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if ((input instanceof Request ? input.url : input.toString()) !== url)
        throw new Error("Live or uncached request forbidden");
      return new Response(html(section("ttl1")), {
        headers: { "content-type": "text/html" },
      });
    });
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [url], projectNa: true },
      { fetchFn },
    );
    const article = report.articles[0]!.inspection!;
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(article.naProjection!.htmlSectionWindows[0]!.projectedStartsAt).toBe(
      "2027-02-14T04:00:00.000Z",
    );
    const baseline = bannerDatasetSchema.parse({
      banners: [
        {
          name: "Test target",
          startDate: "2027-02-14",
          endDate: "2027-03-05",
          sourceSchedule: "JP",
          status: "PROJECTED",
          servants: [{ id: 1, name: "対象", class: "Saber", soloRateUp: true }],
        },
      ],
    });
    const mapping = previewJpBannerIdentityMap(report, baseline, {
      version: 1,
      mappings: [
        {
          sourceKey: "publisher:JP:pickup:html-section",
          sourceUrl: url,
          articleContentHash: article.contentHash,
          periodEvidenceHash:
            article.htmlPickupSections.sections[0]!.evidenceHash,
          targetSourceKey: bannerSourceKey(baseline.banners[0]!),
          targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
        },
      ],
    }).mappings[0]!;
    expect(mapping.status).toBe("HELD");
    expect(mapping.issues).toContain(
      "PICKUP_EVIDENCE_NOT_UNIQUE_OR_UNAVAILABLE",
    );
    expect(mapping.publicationAllowed).toBe(false);
  });
});
