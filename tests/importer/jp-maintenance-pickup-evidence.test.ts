import { expect, it } from "vitest";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import { previewJpBannerProjection } from "~/server/services/jp-banner-projection";
import { resolveJpBannerServantMentions } from "~/server/services/jp-banner-servants";
import { extractJpBannerSchedule } from "~/server/services/jp-banner-schedule";
import {
  jpBannerRosterSourceIssues,
  nonRosterPeriodReason,
} from "~/server/services/jp-banner-roster";

it("keeps comparison artwork separate from primary summon schedules", () => {
  const compare =
    "「★5(SSR)出雲阿国」は「出雲阿国ピックアップ召喚」でピックアップされるほかに、4月2日(水)18:00より開催する「復刻 出雲阿国ピックアップ召喚」でもピックアップされます。それぞれピックアップ対象が異なりますのでご注意ください。";
  const inspect = (context: string, alt = "") =>
    extractJpBannerSchedule({
      sourceUrl: "https://news.fate-go.jp/2025/comparison_pu/",
      title: null,
      blocks: [],
      summonContent: true,
      evidenceComplete: true,
      images: [
        {
          url: "https://news.fate-go.jp/wp-content/uploads/info_pulist_01.png",
          alt,
          context,
        },
      ],
    }).scheduleImageCandidates;
  expect(inspect(compare)).toEqual([]);
  expect(inspect(compare, "ピックアップ日程")).toHaveLength(1);
  expect(inspect(compare.replace("復刻 ", ""))).toHaveLength(1);
  expect(inspect("◆ ピックアップスケジュール ◆")).toHaveLength(1);
});

it("uses the simultaneous summon window when a sibling training campaign has separate dates", () => {
  const article = (intro: string, extra = "") =>
    parseJpBannerArticle(
      `<div class="article"><div class="wrap">
      <h2 class="title">セイバーピックアップ召喚</h2>
      <p>◆「セイバーピックアップ召喚」期間◆<br>2025年1月27日(月) 18:00～2月3日(月) 12:59まで</p>
      <p>セイバークラスのサーヴァントの中から1騎をピックアップする1種類の召喚を同時開催します。</p>
      <div class="pu_im_list"><a href="#ttl1">対象</a></div>
      <div class="heading_ttl" id="ttl1"></div>
      <div class="table_box"><table><tr><th>レアリティ</th><th>サーヴァント名</th></tr>
      <tr><td>★★★★★</td><td></td><td>アルテラ</td></tr></table></div>
      <div class="em01">${intro}</div>
      <p>◆ 開催期間(2週間) ◆<br>2025年1月27日(月) 18:00～2月10日(月) 12:59まで</p>
      ${extra}
    </div></div>`,
      "https://news.fate-go.jp/2025/weekly_test_pu/",
    );
  const training =
    "期間限定で、カルデアゲート内に曜日ごとに出現するセイバークラスの「修練場」を期間限定で全種開放いたします。";
  const sections = (value: ReturnType<typeof article>) =>
    value.htmlPickupSections.sections;
  expect(sections(article(training))[0]?.period?.endsAt).toBe(
    "2025-02-03T03:59:00.000Z",
  );
  expect(
    sections(article("同時に別のキャンペーンを開催します。"))[0]?.period,
  ).toBeNull();
  expect(
    sections(
      article(
        training,
        "<p>それぞれのピックアップ召喚は開催期間が異なります。</p>",
      ),
    )[0]?.period,
  ).toBeNull();
  expect(
    sections(
      article(
        training,
        "<div class='em01'>ピックアップの開催日程</div><p>◆ 開催期間(2週間) ◆<br>2025年1月27日(月) 18:00～2月10日(月) 12:59まで</p>",
      ),
    )[0]?.period,
  ).toBeNull();
  const previousSummons = (period: string) =>
    `<p>※${period}まで開催した『「セイバー」ピックアップ召喚』でおこなった召喚回数はリセットされ、今回の召喚には引き継がれません。</p>`;
  expect(
    sections(
      article(
        training,
        previousSummons("2025年1月13日(月) 18:00～1月20日(月) 12:59"),
      ),
    )[0]?.period?.endsAt,
  ).toBe("2025-02-03T03:59:00.000Z");
  expect(
    sections(
      article(
        training,
        previousSummons("2025年1月13日(月) 18:00～2月10日(月) 12:59"),
      ),
    )[0]?.period,
  ).toBeNull();
});

it("counts each named class in a simultaneous mixed-class roster", () => {
  const schedule = extractJpBannerSchedule({
    blocks: [
      "ライダークラス38騎、アサシンクラス33騎をピックアップする33種類の召喚を同時開催いたします！",
    ],
    sourceUrl: "https://news.fate-go.jp/2025/mixed_classes_pu/",
    title: null,
    images: [],
    summonContent: true,
    evidenceComplete: true,
  });
  expect(schedule.summonGroupEvidence[0]).toMatchObject({
    pickupCount: 33,
    declaredServantCount: 71,
    declaredClass: null,
    declaredClassCounts: [
      { className: "rider", count: 38 },
      { className: "assassin", count: 33 },
    ],
  });
});

it("uses one published window for separately selectable pickups with a full-period rate statement", () => {
  const confirmation =
    "本召喚は、召喚内容ごとに個別の召喚として開催される仕様となります。";
  const raisedRates =
    "ピックアップ期間中は、ピックアップ対象のサーヴァントの出現確率がアップします！";
  const inspect = (claims: string) =>
    parseJpBannerArticle(
      `<div class="article"><div class="wrap">
      <h2 class="title">セイバーピックアップ召喚</h2>
      <p>◆「セイバーピックアップ召喚」期間◆<br>2025年1月27日(月) 18:00～2月3日(月) 12:59まで</p>
      <p>セイバークラスのサーヴァントの中から1騎をピックアップする1種類の召喚を開催します。</p>
      ${claims}
      <div class="pu_im_list"><a href="#ttl1">対象</a></div>
      <div class="heading_ttl" id="ttl1"></div>
      <div class="table_box"><table><tr><th>レアリティ</th><th>サーヴァント名</th></tr>
      <tr><td>★★★★★</td><td></td><td>アルテラ</td></tr></table></div>
    </div></div>`,
      "https://news.fate-go.jp/2025/independent_qa_pu/",
    ).htmlPickupSections.sections[0];
  const claims = `<p>${confirmation}</p><p>${raisedRates}</p>`;
  expect(inspect(claims)?.period?.endsAt).toBe("2025-02-03T03:59:00.000Z");
  expect(inspect(`<p>${confirmation}</p>`)?.period).toBeNull();
  expect(
    inspect(
      `${claims}<p>それぞれのピックアップ召喚は開催期間が異なります。</p>`,
    )?.period,
  ).toBeNull();
});

it("uses class captions only when they cover the complete pickup index", () => {
  const section = (
    id: string,
    name: string,
  ) => `<div class="heading_ttl" id="${id}"></div>
    <div class="table_box"><table><tr><th>レアリティ</th><th>サーヴァント名</th></tr>
    <tr><td>★★★★★</td><td></td><td>${name}</td></tr></table></div>`;
  const html = `<div class="article"><div class="wrap">
    <h2 class="title">テストピックアップ召喚</h2>
    <p>◆「テストピックアップ召喚」期間◆<br>2025年1月27日(月) 18:00～2月3日(月) 12:59まで</p>
    <p>セイバークラス1騎、バーサーカークラス1騎をピックアップする2種類の召喚を同時開催します。</p>
    <a href="#ttl_cl1"><span class="text_class">セイバー</span></a>
    <a href="#ttl_cl2"><span class="text_class">バーサーカー</span></a>
    <p class="heading" id="ttl_cl1">セイバー</p><div class="pu_im_list"><a href="#ttl1">対象</a></div>
    ${section("ttl1", "紅閻魔")}
    <p class="heading" id="ttl_cl2">バーサーカー</p><div class="pu_im_list"><a href="#ttl2">対象</a></div>
    ${section("ttl2", "リリス")}
  </div></div>`;
  const classes = (body: string) =>
    parseJpBannerArticle(
      body,
      "https://news.fate-go.jp/2025/class_tabs_pu/",
    ).htmlPickupSections.sections.map((section) => section.pickupIndexClass);
  expect(classes(html)).toEqual(["saber", "berserker"]);
  expect(classes(html.replace('href="#ttl2"', 'href="#ttl1"'))).toEqual([
    undefined,
    undefined,
  ]);
});

it("binds overview rows to unique named pickup headings and retains rowspan members", () => {
  const html = `<div class="article"><div class="wrap">
    <h2 class="title">セイバーピックアップ召喚</h2>
    <p>◆「セイバーピックアップ召喚」期間◆<br>2025年1月27日(月) 18:00～2月3日(月) 12:59まで</p>
    <p>セイバークラス2騎をピックアップする1種類の召喚を同時開催します。</p>
    <table><tr><th>ピックアップ召喚</th><th>ピックアップサーヴァント</th></tr>
    <tr><td rowspan="2"><img src="/wp-content/uploads/pickup.png"></td>
    <td><div class="pu_gl_01">▼期間限定サーヴァント ★5(SSR)アルテラ</div></td></tr>
    <tr><td><div class="pu_gl_01">▼恒常サーヴァント ★3(R)ベディヴィエール</div></td></tr></table>
    <div class="heading_ttl" id="ttl1"><span class="hd_text">アルテラ</span></div>
  </div></div>`;
  const inspect = (body: string) =>
    parseJpBannerArticle(body, "https://news.fate-go.jp/2025/overview_pu/")
      .htmlPickupSections.sections;
  expect(inspect(html)[0]).toMatchObject({
    issues: [],
    names: [
      { name: "アルテラ", rarity: 5 },
      { name: "ベディヴィエール", rarity: 3 },
    ],
    period: { endsAt: "2025-02-03T03:59:00.000Z" },
  });
  expect(
    inspect(
      html.replace('class="hd_text">アルテラ', 'class="hd_text">別の名前'),
    )[0]?.names,
  ).toEqual([]);
  expect(inspect(html.replace('rowspan="2"', 'rowspan="1"'))[0]?.names).toEqual(
    [],
  );
});

it("separates an explicit maintenance interruption from pickup schedule changes", () => {
  const warning =
    "本召喚の開催期間中である 2024年12月23日(月) 13:00～18:00 までの期間、メンテナンスの実施を予定しております。 メンテナンス中はゲームのプレイおよび召喚をおこなえませんので、あらかじめご了承ください。 メンテナンスの詳細につきましては後日あらためてご報告させていただきます。";
  expect(nonRosterPeriodReason(warning)).toBe("MAINTENANCE_OVERLAP_NOTICE");
  expect(
    nonRosterPeriodReason(
      warning.replace(
        "メンテナンスの実施を予定しております",
        "ピックアップ召喚の期間を延長いたします",
      ),
    ),
  ).toBeNull();
  expect(
    nonRosterPeriodReason(
      warning + "召喚期間は2024年12月25日(水)までに変更されます。",
    ),
  ).toBeNull();
  const linked =
    "【9月18日(木) 18:00追記】本召喚の開催期間中である2025年9月20日(土) 1:00～5:00にメンテナンスの実施を予定しております。メンテナンスの詳細につきましては下記URLよりご確認ください。https://news.fate-go.jp/2025/0920gxfwf/";
  expect(nonRosterPeriodReason(linked)).toBe("MAINTENANCE_OVERLAP_NOTICE");
  expect(
    nonRosterPeriodReason(linked + "本召喚の開始日時を変更いたします。"),
  ).toBeNull();
  expect(
    nonRosterPeriodReason(linked.replace("news.fate-go.jp", "example.com")),
  ).toBeNull();
});

it("uses an explicit ascension note for a ranked compound name and retains catalogue conflicts", () => {
  const mention = {
    name: "救世主トネリコ(雨の魔女トネリコ)",
    rarity: 5,
    evidenceHash: "listed",
    context: "ranked roster",
  };
  const catalogue = [
    {
      collectionNo: 387,
      name: "雨の魔女トネリコ",
      originalName: "雨の魔女トネリコ",
      rarity: 5,
      className: "caster",
    },
  ];
  const source = {
    sourceUrl: "https://news.fate-go.jp/2025/event_pu/",
    blocks: [
      "※「★5(SSR)救世主トネリコ(雨の魔女トネリコ)」は、「★5(SSR)雨の魔女トネリコ」を霊基再臨第2段階にすることで名称が「★5(SSR)救世主トネリコ」に変化します。",
    ],
  };
  expect(
    resolveJpBannerServantMentions([mention], catalogue, source)[0],
  ).toMatchObject({
    servantId: 387,
    status: "MATCHED",
    matchingRule: "EXACT_ARTICLE_ASCENSION_ALIAS_AND_RARITY",
  });
  expect(resolveJpBannerServantMentions([mention], catalogue)[0]?.status).toBe(
    "NOT_FOUND",
  );
  expect(
    resolveJpBannerServantMentions([mention], catalogue, {
      ...source,
      blocks: source.blocks.map((claim) => claim.replace("は、", "は")),
    })[0]?.servantId,
  ).toBe(387);
  const conflicting = [
    ...catalogue,
    {
      ...catalogue[0]!,
      collectionNo: 388,
      name: "救世主トネリコ",
      originalName: "救世主トネリコ",
    },
  ];
  expect(
    resolveJpBannerServantMentions([mention], conflicting, source)[0]
      ?.servantId,
  ).toBeNull();
});

it("admits a dated Craft Essence release note and holds appended pickup changes", () => {
  const note =
    "◆ 概念礼装に関するご注意 ◆ ※下記の概念礼装の出現確率はアップしておりません。また、2025年8月17日(日) 13:00より、ストーリー召喚に追加されます。 ・★5(SSR)神秘の解体";
  expect(nonRosterPeriodReason(note)).toBe("CRAFT_ESSENCE_NOTES");
  expect(
    nonRosterPeriodReason(note + "※召喚期間を8月21日まで延長します。"),
  ).toBeNull();
  expect(nonRosterPeriodReason(note + "※本召喚を延長します。")).toBeNull();
  expect(
    nonRosterPeriodReason(note + "サーヴァントは8月17日より登場します。"),
  ).toBeNull();
});

it("accepts a pickup extension only when the sole printed window confirms it", () => {
  const extension =
    "【7月5日(土) 18:00追記･画像更新】本召喚の期間を「2025年7月23日(水) 12:59」まで延長いたしました。";
  const fromHtml = (end: string, note = extension) =>
    parseJpBannerArticle(
      `<html><head><title>インドラピックアップ召喚</title></head><body>
      <div class="article"><p>◆「インドラピックアップ召喚」期間◆<br>2025年7月2日(水) 20:00～${end}</p><p>${note}</p></div>
      </body></html>`,
      "https://news.fate-go.jp/2025/event_pu/",
    );
  const confirmed = fromHtml("7月23日(水) 12:59");
  expect(nonRosterPeriodReason(extension, confirmed)).toBe(
    "CORROBORATED_PICKUP_EXTENSION",
  );
  expect(
    nonRosterPeriodReason(extension, fromHtml("7月22日(火) 12:59")),
  ).toBeNull();
  expect(
    nonRosterPeriodReason(
      extension + "本召喚の開始日時も変更します。",
      confirmed,
    ),
  ).toBeNull();
  expect(jpBannerRosterSourceIssues(fromHtml("7月22日(火) 12:59"))).toContain(
    "UNPARSED_PERIOD_EVIDENCE",
  );
});

it("retains exact numbered class windows and carryover without assigning class-wide dates to servants", () => {
  const heading = "◆ セイバークラスのピックアップ召喚の開催期間 ◆";
  const first = "1回目:2025年12月12日(金) 0:00～23:59まで";
  const second = "2回目:2025年12月16日(火) 0:00～12月17日(水) 23:59まで";
  const carry =
    "本召喚は『サーヴァントピックアップ召喚』ピックアップスケジュールに記載された日程で召喚内容が切り替わりますが、開催期間内において複数回おこなわれる同名ピックアップ召喚は召喚回数がリセットされずに引き継がれます。";
  const inspect = (schedule: string, claim: string = carry) =>
    parseJpBannerArticle(
      `<div class="article"><div class="wrap">
        <h2 class="title">セイバーピックアップ召喚</h2>
        <p>${heading}<br>${schedule}</p><p>${claim}</p>
        <div class="pu_im_list"><a href="#ttl1">対象</a></div>
        <div class="heading_ttl" id="ttl1"></div>
        <div class="table_box"><table><tr><th>レアリティ</th><th>サーヴァント名</th></tr>
          <tr><td>★★★★★</td><td></td><td>アルテラ</td></tr></table></div>
      </div></div>`,
      "https://news.fate-go.jp/2025/rotation_pu/",
    );
  const article = inspect(`${first}<br>${second}`);
  expect(article.schedule.recurringSchedule).toMatchObject({
    scope: "CLASS_ROTATION",
    counterRule: "CARRIES_OVER_BETWEEN_WINDOWS",
    windows: [
      {
        startsAt: "2025-12-11T15:00:00.000Z",
        endsAt: "2025-12-12T14:59:00.000Z",
      },
      {
        startsAt: "2025-12-15T15:00:00.000Z",
        endsAt: "2025-12-17T14:59:00.000Z",
      },
    ],
  });
  expect(article.htmlPickupSections.sections[0]).toMatchObject({
    period: null,
    issues: ["CLASS_ROTATION_PICKUP_DATES_UNBOUND"],
    publicationAllowed: false,
  });
  const preview = previewJpBannerProjection(
    article.schedule,
    article.kind,
    article.htmlPickupSections.sections,
  );
  expect(preview.recurringSchedule?.windows).toHaveLength(2);
  const [firstWindow, nextWindow] = preview.recurringSchedule!.windows;
  expect(firstWindow?.projectedEndsAt).toBeTruthy();
  expect(nextWindow?.projectedStartsAt).toBeTruthy();
  expect(firstWindow!.projectedEndsAt! < nextWindow!.projectedStartsAt!).toBe(
    true,
  );
  expect(preview.htmlSectionWindows[0]?.status).toBe("HELD");
  expect(
    inspect(`${first}<br>${second}`, "").schedule.recurringSchedule,
  ).toBeUndefined();
  expect(
    inspect(`${first}<br>${second.replace("2回目", "3回目")}`).schedule
      .recurringSchedule,
  ).toBeUndefined();
  expect(
    inspect(`${first}<br>${second.replace("12月16日", "12月12日")}`).schedule
      .recurringSchedule,
  ).toBeUndefined();
});

it("ties shared-roster recurrence and counter carryover to the same named summon", () => {
  const subject = "「冠位戴冠戦:Extra」ピックアップ召喚";
  const carry = `※『${subject}』は期間を分けて2回実施となり、今回は2回目となります。※召喚内容は同一です。※開催1回目の召喚でおこなった召喚回数はリセットされず、開催2回目の召喚に引き継がれます。`;
  const inspect = (claim: string) =>
    extractJpBannerSchedule({
      blocks: [
        `◆ 『${subject}』期間 ◆ 開催1回目:2025年8月5日(火) 18:00～8月13日(水) 12:59まで 開催2回目:2025年8月26日(火) 18:00～9月3日(水) 12:59まで`,
        claim,
      ],
      sourceUrl: "https://news.fate-go.jp/2025/repeat_pu/",
      title: subject,
      images: [],
      summonContent: true,
      evidenceComplete: true,
    });
  expect(inspect(carry).recurringSchedule).toMatchObject({
    scope: "SIMULTANEOUS_PICKUPS",
    windows: [
      { startsAt: "2025-08-05T09:00:00.000Z" },
      { startsAt: "2025-08-26T09:00:00.000Z" },
    ],
  });
  expect(
    inspect(carry.replace("Extra", "Lancer")).recurringSchedule,
  ).toBeUndefined();
  expect(
    inspect(carry.replace("リセットされず", "リセットされ")).recurringSchedule,
  ).toBeUndefined();
});
