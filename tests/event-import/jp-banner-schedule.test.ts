import { describe, expect, it } from "vitest";
import { extractJpBannerSchedule } from "~/server/services/jp-banner-schedule";

const input = (blocks: string[], title = "春のピックアップ召喚") => ({
  sourceUrl: "https://news.fate-go.jp/2025/example_pu/",
  title,
  blocks,
  images: [] as { url: string; alt: string; context: string }[],
  summonContent: true,
  evidenceComplete: true,
});

describe("JP source schedule candidates", () => {
  it("accepts midnight without treating it as missing", () => {
    const result = extractJpBannerSchedule(
      input(["召喚期間 2025年4月2日 00:00～4月3日 00:00 JST"]),
    );
    expect(result.periods[0]).toMatchObject({
      startsAt: "2025-04-01T15:00:00.000Z",
      endsAt: "2025-04-02T15:00:00.000Z",
      issues: [],
      timezoneBasis: "EXPLICIT_JST",
    });
  });
  it.each([
    "2025年4月2日 18:00～4月23日 12:591",
    "2025年4月2日 18:00～4月23日 12:59:123",
    "2025年4月2日 18:00～4月23日 12:999",
    "12025年4月2日 18:00～4月23日 12:59",
  ])("does not accept a valid prefix of malformed input: %s", (period) => {
    const result = extractJpBannerSchedule(input([`召喚期間 ${period}`]));
    expect(
      result.periods.some(
        (candidate) => candidate.startsAt !== null && !candidate.issues.length,
      ),
    ).toBe(false);
    expect(
      result.periods.length + result.unparsedPeriods.length,
    ).toBeGreaterThan(0);
  });
  it("retains a labelled envelope and original JP time without projecting NA", () => {
    const result = extractJpBannerSchedule(
      input([
        "◆「春のピックアップ召喚」期間◆ 2025年4月2日(水) 18:00～4月23日(水) 12:59まで",
      ]),
    );
    expect(result.periods[0]).toMatchObject({
      scope: "ARTICLE_ENVELOPE",
      subject: "春のピックアップ召喚",
      startsAt: "2025-04-02T09:00:00.000Z",
      endsAt: "2025-04-23T03:59:00.000Z",
      timezone: "JST",
      endYearBasis: "SAME_YEAR",
      issues: [],
    });
    expect(result.publicationAllowed).toBe(false);
    expect(result).not.toHaveProperty("projectedStartsAt");
  });
  it("keeps separately labelled overlapping pickups distinct", () => {
    const result = extractJpBannerSchedule(
      input([
        "「黄金のライダー」ピックアップ召喚期間 2025年4月2日 18:00～4月23日 12:59",
        "「銀のキャスター」ピックアップ召喚期間 2025年4月9日 18:00～4月23日 12:59",
      ]),
    );
    expect(result.periods.map((period) => period.scope)).toEqual([
      "LABELLED_SUMMON",
      "LABELLED_SUMMON",
    ]);
    expect(result.periods.map((period) => period.subject)).toEqual([
      "黄金のライダー",
      "銀のキャスター",
    ]);
    expect(result.periods[0]!.endsAt).toBe(result.periods[1]!.endsAt);
  });
  it("does not borrow a summon heading for a later unrelated period", () => {
    const result = extractJpBannerSchedule(
      input([
        "召喚期間",
        "交換期間 2025年4月2日 18:00～4月23日 12:59",
        "2025年5月1日 18:00～5月8日 12:59",
      ]),
    );
    expect(result.periods.map((period) => period.scope)).toEqual([
      "OTHER_PERIOD",
      "UNLABELLED",
    ]);
    expect(result.periods[1]!.issues).toContain("SUBJECT_LABEL_MISSING");
  });
  it("handles nested quotes and full-width characters while preserving original context", () => {
    const block =
      "◆『「冠位試験」 黄金のライダーピックアップ召喚』期間◆ ２０２５年４月２日（水）１８：００～４月２３日（水）１２：５９";
    const result = extractJpBannerSchedule(
      input([block], "『「冠位試験」 黄金のライダーピックアップ召喚』"),
    );
    expect(result.periods[0]).toMatchObject({
      subject: "「冠位試験」 黄金のライダーピックアップ召喚",
      context: block,
      startsAt: "2025-04-02T09:00:00.000Z",
    });
  });
  it("handles explicit years, New Year rollover and leap days", () => {
    const result = extractJpBannerSchedule(
      input([
        "召喚期間 2025年12月31日 23:00～1月1日 03:59",
        "召喚期間 2024年2月29日 18:00～2024年3月1日 12:59",
      ]),
    );
    expect(result.periods[0]).toMatchObject({
      endsAt: "2025-12-31T18:59:00.000Z",
      endYearBasis: "ROLLOVER",
    });
    expect(result.periods[1]).toMatchObject({
      startsAt: "2024-02-29T09:00:00.000Z",
      endYearBasis: "EXPLICIT",
    });
  });
  it.each([
    "2025年2月30日 18:00～3月2日 12:59",
    "2025年4月2日 24:00～4月3日 12:59",
    "2025年4月2日 18:00～4月1日 12:59",
    "2025年4月2日 18:00～2024年4月23日 12:59",
  ])("holds invalid dates or reversed periods: %s", (period) => {
    const result = extractJpBannerSchedule(input([`召喚期間 ${period}`]));
    expect(result.periods[0]!.issues.length).toBeGreaterThan(0);
    expect(result.periods[0]!.startsAt).toBeNull();
    expect(result.periods[0]!.endsAt).toBeNull();
  });
  it.each([
    "召喚期間 2025年4月2日～4月23日",
    "召喚期間 2025年4月2日 18:00～4月23日 12:59 UTC",
    "召喚期間 2025年4月2日 18:00:30～4月23日 12:59",
  ])(
    "does not invent clocks or discard explicit timezone/seconds: %s",
    (block) => {
      const result = extractJpBannerSchedule(input([block]));
      expect(result.periods[0]!.startsAt).toBeNull();
      expect(result.periods[0]!.issues.length).toBeGreaterThan(0);
    },
  );
  it("reports unsupported date syntax and never derives a start year from the URL", () => {
    const result = extractJpBannerSchedule(
      input([
        "召喚期間 4月2日 18:00～4月23日 12:59",
        "召喚期間 2025/04/02 18:00～2025/04/23 12:59",
      ]),
    );
    expect(result.periods).toHaveLength(0);
    expect(result.unparsedPeriods).toHaveLength(2);
  });
  it("retains conflicting same-subject and multi-range evidence for review", () => {
    const result = extractJpBannerSchedule(
      input([
        "召喚期間 2025年4月2日 18:00～4月23日 12:59",
        "召喚期間 2025年4月2日 18:00～4月24日 12:59",
      ]),
    );
    expect(
      result.periods.every((period) =>
        period.issues.includes("CONFLICTING_SUBJECT_PERIODS"),
      ),
    ).toBe(true);
    const mixed = extractJpBannerSchedule(
      input([
        "召喚期間 2025年4月2日 18:00～4月3日 12:59、2025年4月9日 18:00～4月10日 12:59",
      ]),
    );
    expect(
      mixed.periods.every((period) =>
        period.issues.includes("MULTIPLE_RANGES_UNDER_LABEL"),
      ),
    ).toBe(true);
  });
  it("does not promote an image schedule or aggregate period into individual banner windows", () => {
    const source = input([
      "召喚期間 2025年4月2日 18:00～4月23日 12:59",
      "3種類の召喚を開催！それぞれの開催期間は異なります。",
    ]);
    source.images.push({
      url: "https://news.fate-go.jp/wp-content/uploads/calendar.png",
      alt: "",
      context: "召喚スケジュール",
    });
    const result = extractJpBannerSchedule(source);
    expect(result.periods).toHaveLength(1);
    expect(result.pendingEvidence).toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
    expect(result.scheduleImageCandidates).toHaveLength(1);
  });
  it("retains explicit pickup servant mentions but not Craft Essences, bonus or strengthening names", () => {
    const result = extractJpBannerSchedule(
      input([
        "期間限定サーヴァント「★5(SSR)黄金のライダー」をピックアップ！",
        "期間限定概念礼装「★5(SSR)黄金の礼装」をピックアップ！",
        "ボーナスサーヴァント「★5(SSR)別のライダー」",
        "サーヴァント「★5(SSR)古いキャスター」の強化クエストを追加！",
      ]),
    );
    expect(result.servantMentions.map((servant) => servant.name)).toEqual([
      "黄金のライダー",
    ]);
    expect(result.servantMentions[0]).toMatchObject({ rarity: 5 });
    expect(result.servantMentions[0]).not.toHaveProperty("servantId");
  });
  it("deduplicates repeated evidence, without using evidence hashes as banner identities", () => {
    const block = "召喚期間 2025年4月2日 18:00～4月23日 12:59";
    const result = extractJpBannerSchedule(input([block, block]));
    expect(result.periods).toHaveLength(1);
    expect(result.periods[0]!.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.periods[0]).not.toHaveProperty("bannerId");
  });
});
