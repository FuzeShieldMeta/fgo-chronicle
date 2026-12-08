import { describe, expect, it, vi } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";

const sourceUrl = "https://news.fate-go.jp/2024/new_chapter_id_pu3/";
const catalogueUrl = "https://api.atlasacademy.io/export/JP/basic_servant.json";
const period =
  "<p>◆「イド 平景清ピックアップ召喚」期間◆ 2024年3月25日(月) 18:00～4月3日(水) 17:59まで</p>";
// Reduced structure checked against the official Id notice on 29 October 2026.
// There is deliberately no introductory prose to recover the second servant.
const limited =
  "<p><span>【ピックアップ対象】</span><br><span>▼期間限定サーヴァント</span><br><span>・★5(SSR)平景清</span></p>";
const permanent =
  "<p><span>▼恒常サーヴァント</span><br><span>・★4(SR)マリー･アントワネット(ライダー)</span></p>";
const essences = "<p>▼先行登場恒常概念礼装<br>・★5(SSR)不死ならざる者</p>";
const section = (body: string) =>
  `<div class="attention_gold"><div class="em01">${body}</div></div>`;
const servants = [
  { collectionNo: 303, name: "平景清", rarity: 5, className: "avenger" },
  {
    collectionNo: 29,
    name: "マリー・アントワネット",
    rarity: 4,
    className: "rider",
  },
  { collectionNo: 383, name: "ドゥルガー", rarity: 5, className: "archer" },
  { collectionNo: 325, name: "ゼノビア", rarity: 4, className: "archer" },
  { collectionNo: 395, name: "杉谷善住坊", rarity: 3, className: "archer" },
];

async function inspect(
  body: string,
  title = "イド 平景清ピックアップ召喚",
  schedule = period,
) {
  const fetchFn = vi.fn<typeof fetch>(async (input) => {
    const address = input instanceof Request ? input.url : String(input);
    if (address === catalogueUrl)
      return Response.json(
        servants.map((servant) => ({ ...servant, originalName: servant.name })),
      );
    if (address !== sourceUrl) throw new Error("Unexpected source request");
    return new Response(
      `<div class="article"><h2 class="title">${title}</h2>${schedule}${body}</div>`,
      { headers: { "content-type": "text/html" } },
    );
  });
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [sourceUrl], resolveServants: true },
    { fetchFn },
  );
  return { report, article: report.articles[0]!.inspection!, fetchFn };
}
function linkedIds(article: Awaited<ReturnType<typeof inspect>>["article"]) {
  return article.pickupEvidence!.windows[0]!.associations.map(
    (member) => member.servantId,
  );
}

describe("pickup roster paragraph sections through inventory and catalogue matching", () => {
  it("recovers both Id servants from adjacent sections without prose or Craft Essence membership", async () => {
    const { article, fetchFn } = await inspect(
      section(`${limited}\n<!-- source formatting -->\n${permanent}`) +
        section(essences),
    );
    expect(linkedIds(article)).toEqual([303, 29]);
    expect(article.schedule.pickupRosterLists).toHaveLength(1);
    const roster = article.schedule.pickupRosterLists[0]!;
    expect(roster).toMatchObject({
      subset: "MIXED",
      issues: [],
      members: [
        { name: "平景清", rarity: 5 },
        { name: "マリー・アントワネット(ライダー)", rarity: 4 },
      ],
    });
    expect(roster.context).not.toContain("概念礼装");
    expect(article.evidenceBlocks).toContain(
      "▼恒常サーヴァント ・★4(SR)マリー･アントワネット(ライダー)",
    );
    expect(article.pickupEvidence!.windows[0]).toMatchObject({
      rosterComplete: false,
      publicationAllowed: false,
    });
    expect(article.publicationAllowed).toBe(false);
    for (const member of article.pickupEvidence!.windows[0]!.associations) {
      expect(member.rosterListEvidenceHashes).toEqual([roster.evidenceHash]);
    }
    expect(
      article
        .pickupEvidence!.windows[0]!.associations.flatMap(
          (member) => member.mentionEvidenceHashes,
        )
        .sort(),
    ).toEqual(roster.members.map((member) => member.evidenceHash).sort());
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "new permanent continuation",
      permanent.replace("恒常サーヴァント", "先行登場恒常サーヴァント"),
    ],
    [
      "new story continuation",
      permanent.replace(
        "恒常サーヴァント",
        "先行登場ストーリー召喚サーヴァント",
      ),
    ],
    [
      "unmarked story continuation",
      permanent.replace("▼恒常", "ストーリー召喚"),
    ],
  ])("retains both servants with a %s heading", async (_, continuation) => {
    const { article } = await inspect(
      section(limited + continuation + essences),
    );
    expect(linkedIds(article)).toEqual([303, 29]);
    expect(article.schedule.pickupRosterLists[0]!.issues).toEqual([]);
    expect(article.schedule.pickupRosterLists[0]!.context).not.toContain(
      "概念礼装",
    );
    const evidence = article.schedule.pickupRosterLists[0]!;
    expect(
      article.pickupEvidence!.windows[0]!.associations.every((member) =>
        member.rosterListEvidenceHashes.includes(evidence.evidenceHash),
      ),
    ).toBe(true);
  });

  it("recognizes an early-release first heading and retains its full same-container list", async () => {
    const first = limited.replace("▼期間限定", "▼先行登場ストーリー召喚");
    const { article } = await inspect(section(first + permanent));
    expect(linkedIds(article)).toEqual([303, 29]);
    expect(article.schedule.pickupRosterLists[0]!.subset).toBe("MIXED");
  });

  it("supports an unmarked category in a single-block list without rewriting its provenance", async () => {
    const body =
      "【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)平景清 ストーリー召喚サーヴァント ・★4(SR)マリー・アントワネット(ライダー)";
    const { article } = await inspect(`<p>${body}</p>`);
    expect(linkedIds(article)).toEqual([303, 29]);
    expect(article.schedule.pickupRosterLists[0]!.context).toBe(body);
  });

  it.each([
    "<p>▼先行登場恒常概念礼装 ・★4(SR)マリー・アントワネット(ライダー)</p>",
    "<p>サーヴァント ・★4(SR)マリー・アントワネット(ライダー)</p>",
    "<p>先行登場サーヴァント ・★4(SR)マリー・アントワネット(ライダー)</p>",
    "<p>▼先行登場サーヴァント ・★4(SR)マリー・アントワネット(ライダー)</p>",
    "<p>恒常サーヴァントについて ・★4(SR)マリー・アントワネット(ライダー)</p>",
    "<p>▼対象外サーヴァント ・★4(SR)マリー・アントワネット(ライダー)</p>",
  ])(
    "does not interpret an unsupported role or prose as a continuation: %s",
    async (continuation) => {
      const { article } = await inspect(
        section(limited + continuation + permanent),
      );
      expect(linkedIds(article)).toEqual([303]);
      expect(article.schedule.pickupRosterLists[0]!.members).toHaveLength(1);
    },
  );

  it("preserves a single-block multi-category Durga roster", async () => {
    const { article } = await inspect(
      "<p>【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)ドゥルガー ▼恒常サーヴァント ・★4(SR)ゼノビア ・★3(R)杉谷善住坊</p>",
      "幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚",
      "<p>「幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚」期間 2024年11月30日 18:00～12月7日 12:59</p>",
    );
    expect(linkedIds(article)).toEqual([383, 325, 395]);
    expect(article.schedule.pickupRosterLists).toHaveLength(1);
    expect(article.schedule.pickupRosterLists[0]!.issues).toEqual([]);
  });

  it.each([
    ["different parent", section(limited) + section(permanent)],
    ["nested parent", section(limited + `<div>${permanent}</div>`)],
    [
      "prose boundary",
      section(limited + "<p>その他の情報はこちら。</p>" + permanent),
    ],
    [
      "heading boundary",
      section(limited + "<h3>イベントボーナス</h3>" + permanent),
    ],
    [
      "non-whitespace text boundary",
      section(limited + "イベントボーナス" + permanent),
    ],
    ["Craft Essence boundary", section(limited + essences + permanent)],
    [
      "image paragraph",
      section(
        limited +
          '<p><img src="/wp-content/uploads/portrait.png" alt=""></p>' +
          permanent,
      ),
    ],
    ["empty paragraph", section(limited + "<p></p>" + permanent)],
    ["line break element", section(limited + "<br>" + permanent)],
    [
      "second pickup heading",
      section(limited + "<p>【ピックアップ対象】</p>" + permanent),
    ],
  ])("does not attach a servant across a %s", async (_, body) => {
    const { article } = await inspect(body);
    expect(linkedIds(article)).toEqual([303]);
    expect(
      article.schedule.pickupRosterLists[0]!.members.map(
        (member) => member.name,
      ),
    ).toEqual(["平景清"]);
  });

  it("does not promote an event-bonus list to pickup evidence", async () => {
    const { article } = await inspect(
      section(
        limited.replace("【ピックアップ対象】", "【イベントボーナス対象】") +
          permanent,
      ),
    );
    expect(article.schedule.pickupRosterLists).toEqual([]);
    expect(article.pickupEvidence).toBeNull();
  });

  it.each([
    [permanent.replace("★4(SR)", "★4(SSR)"), "ROSTER_RARITY_LABEL_MISMATCH"],
    [
      permanent.replace(
        "★4(SR)マリー･アントワネット(ライダー)",
        "★5(SSR)平景清",
      ),
      "DUPLICATE_PICKUP_ROSTER_ITEM",
    ],
    [
      permanent.replace("・★4(SR)マリー･アントワネット(ライダー)", ""),
      "EMPTY_PICKUP_ROSTER_LIST",
    ],
  ])(
    "keeps a malformed continuation unresolved: %s",
    async (continuation, issue) => {
      const { article } = await inspect(section(limited + continuation));
      expect(article.schedule.pickupRosterLists[0]!.issues).toContain(issue);
      expect(article.schedule.pendingEvidence).toContain(
        "PICKUP_ROSTER_LIST_UNRESOLVED",
      );
      expect(article.pickupEvidence).toBeNull();
    },
  );

  it("does not spread the combined roster over a multi-pickup campaign", async () => {
    const { article } = await inspect(
      section(limited + permanent) + "<p>2種類の召喚を開催します！</p>",
    );
    expect(article.schedule.pickupRosterLists[0]!.members).toHaveLength(2);
    expect(linkedIds(article)).toEqual([303]);
    expect(article.schedule.pendingEvidence).toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
  });

  it("retains the evidence-limit hold when combined sections exceed the existing block budget", async () => {
    const long = permanent.replace(
      "マリー･アントワネット(ライダー)",
      "あ".repeat(2400),
    );
    const first = limited.replace("平景清", "い".repeat(2400));
    const { article } = await inspect(section(first + long));
    expect(article.reasons).toContain("ARTICLE_EVIDENCE_LIMIT");
    expect(article.kind).toBe("UNRESOLVED");
    expect(article.schedule.pendingEvidence).toContain(
      "INCOMPLETE_ARTICLE_EVIDENCE",
    );
    expect(article.pickupEvidence).toBeNull();
  });

  it("refreshes list provenance when a continuation is revised", async () => {
    const before = (await inspect(section(limited + permanent))).article;
    const after = (
      await inspect(
        section(limited + permanent.replace("恒常", "ストーリー召喚")),
      )
    ).article;
    expect(linkedIds(after)).toEqual([303, 29]);
    const previousHash = before.schedule.pickupRosterLists[0]!.evidenceHash;
    expect(after.schedule.pickupRosterLists[0]!.evidenceHash).not.toBe(
      previousHash,
    );
    expect(
      after.pickupEvidence!.windows[0]!.associations.every(
        (member) => !member.rosterListEvidenceHashes.includes(previousHash),
      ),
    ).toBe(true);
  });
});
