import { describe, expect, it } from "vitest";
import { extractJpBannerSchedule } from "~/server/services/jp-banner-schedule";
import {
  associateJpBannerPickupEvidence,
  parseJpBannerServantCatalogue,
  resolveJpBannerServantMentions,
} from "~/server/services/jp-banner-servants";

const row = (
  collectionNo = 483,
  name = "タマモアリア",
  className = "rider",
) => ({ collectionNo, name, originalName: name, rarity: 5, className });
const mention = (name = "タマモアリア", evidenceHash = "mention-1") => ({
  name,
  evidenceHash,
  rarity: 5,
  context: `サーヴァント「★5(SSR)${name}」をピックアップ！`,
});
const identities = (names = [mention()], rows = [row()]) =>
  resolveJpBannerServantMentions(names, parseJpBannerServantCatalogue(rows));
const schedule = (blocks: string[], evidenceComplete = true) =>
  extractJpBannerSchedule({
    sourceUrl: "https://news.fate-go.jp/2026/test_pu/",
    title: "春の召喚",
    blocks,
    images: [],
    summonContent: true,
    evidenceComplete,
  });
const period = (
  name = "タマモアリア",
  start = "2026年10月23日 18:00",
  end = "11月11日 12:59",
) => `「${name}ピックアップ召喚」期間 ${start}～${end}`;

describe("partial named-pickup window associations", () => {
  const sharedStatement =
    "期間限定サーヴァント「★5(SSR)タマモアリア」「★5(SSR)別のサーヴァント」をピックアップ！";
  const sharedCatalogue = parseJpBannerServantCatalogue([
    row(),
    row(999, "別のサーヴァント"),
  ]);
  function sharedResult(blocks: string[]) {
    const source = schedule(blocks);
    return associateJpBannerPickupEvidence(
      source,
      resolveJpBannerServantMentions(source.servantMentions, sharedCatalogue),
      "SUMMON_CONTENT",
    );
  }
  it("links co-featured servants from one explicit pickup statement with evidence, not inferred completeness", () => {
    const result = sharedResult([
      period("復刻 コラボレーションイベント タマモアリア"),
      sharedStatement,
    ]);
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([483, 999]);
    expect(result.windows[0]!.associations[1]!.basis).toBe(
      "EXPLICIT_SHARED_PICKUP_STATEMENT",
    );
    expect(result.windows[0]).toMatchObject({
      rosterComplete: false,
      publicationAllowed: false,
    });
  });
  it("does not borrow another paragraph's bonus servant", () => {
    const result = sharedResult([
      period(),
      "期間限定サーヴァント「★5(SSR)タマモアリア」をピックアップ！",
      "ボーナスサーヴァント「★5(SSR)別のサーヴァント」を紹介します。",
    ]);
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([483]);
  });
  it.each([
    "期間限定サーヴァント「★5(SSR)タマモアリア」「★5(SSR)別のサーヴァント」などをピックアップ！",
    "ボーナスサーヴァント「★5(SSR)別のサーヴァント」と異なり、期間限定サーヴァント「★5(SSR)タマモアリア」をピックアップ！",
    "別の召喚では期間限定サーヴァント「★5(SSR)タマモアリア」「★5(SSR)別のサーヴァント」をピックアップ！",
    "サーヴァント「★5(SSR)別のサーヴァント」を除く、サーヴァント「★5(SSR)タマモアリア」をピックアップ！",
  ])(
    "does not promote incomplete, mixed-role or cross-banner prose into co-featured membership %#",
    (statement) => {
      const result = sharedResult([period(), statement]);
      expect(
        result.windows[0]!.associations.map(
          (association) => association.servantId,
        ),
      ).toEqual([483]);
    },
  );
  it("does not spread shared prose across multiple pickup windows", () => {
    const result = sharedResult([
      period(),
      period("別のサーヴァント", "2026年10月24日 18:00"),
      sharedStatement,
    ]);
    expect(
      result.windows.map((window) =>
        window.associations.map((association) => association.servantId),
      ),
    ).toEqual([[483], [999]]);
  });
  it("retains unknown co-featured names as unresolved without dropping the named primary", () => {
    const source = schedule([period(), sharedStatement]);
    const names = resolveJpBannerServantMentions(
      source.servantMentions,
      parseJpBannerServantCatalogue([row()]),
    );
    const result = associateJpBannerPickupEvidence(
      source,
      names,
      "SUMMON_CONTENT",
    );
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([483]);
    expect(result.unassociatedMentionHashes).toHaveLength(1);
  });
  it("does not select a shortened label over another exact full-name identity", () => {
    const source = schedule([
      period("記念イベント タマモアリア"),
      "サーヴァント「★5(SSR)記念イベント タマモアリア」「★5(SSR)タマモアリア」をピックアップ！",
    ]);
    const names = resolveJpBannerServantMentions(
      source.servantMentions,
      parseJpBannerServantCatalogue([
        row(),
        row(999, "記念イベント タマモアリア"),
      ]),
    );
    const result = associateJpBannerPickupEvidence(
      source,
      names,
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]!.associations).toEqual([]);
    expect(result.windows[0]!.issues).toContain(
      "PICKUP_SUBJECT_IDENTITY_UNRESOLVED",
    );
  });
  it("links an explicitly named period, retaining evidence without claiming a complete roster", () => {
    const source = schedule([
      "◆『「冠位名代戦」 タマモアリアピックアップ召喚』期間◆ 2026年10月23日 18:00～11月11日 12:59",
    ]);
    const result = associateJpBannerPickupEvidence(
      source,
      identities(),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]).toMatchObject({
      periodEvidenceHash: source.periods[0]!.evidenceHash,
      startsAt: "2026-10-23T09:00:00.000Z",
      associations: [{ servantId: 483, mentionEvidenceHashes: ["mention-1"] }],
      issues: [],
      rosterComplete: false,
      publicationAllowed: false,
    });
    expect(result.unassociatedMentionHashes).toEqual([]);
    expect(result.publicationAllowed).toBe(false);
  });
  it("keeps different named pickups and their overlapping windows separate", () => {
    const source = schedule([
      period(),
      period("別のサーヴァント", "2026年10月24日 18:00"),
    ]);
    const names = identities(
      [mention(), mention("別のサーヴァント", "mention-2")],
      [row(), row(999, "別のサーヴァント")],
    );
    const result = associateJpBannerPickupEvidence(
      source,
      names,
      "SUMMON_CONTENT",
    );
    expect(
      result.windows.map((window) =>
        window.associations.map((association) => association.servantId),
      ),
    ).toEqual([[483], [999]]);
    expect(result.windows[0]!.startsAt).not.toBe(result.windows[1]!.startsAt);
  });
  it("accepts a quoted servant name with the pickup-period label outside the quotes", () => {
    const source = schedule([
      "◆「タマモアリア」ピックアップ召喚期間◆ 2026年10月23日 18:00～11月11日 12:59",
    ]);
    expect(
      associateJpBannerPickupEvidence(source, identities(), "SUMMON_CONTENT")
        .windows[0]!.associations[0]!.servantId,
    ).toBe(483);
  });
  it("does not assign an overall campaign period to every mentioned servant", () => {
    const source = schedule([
      "召喚期間 2026年10月23日 18:00～11月11日 12:59",
      "3種類の召喚を開催します。",
    ]);
    const result = associateJpBannerPickupEvidence(
      source,
      identities(
        [mention(), mention("別のサーヴァント", "mention-2")],
        [row(), row(999, "別のサーヴァント")],
      ),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]!.associations).toEqual([]);
    expect(result.windows[0]!.issues).toContain(
      "INDIVIDUAL_PICKUP_LABEL_UNRESOLVED",
    );
    expect(result.unassociatedMentionHashes).toHaveLength(2);
  });
  it.each([
    "★5(SSR)タマモアリア",
    "春のお祭り ★5(SSR)タマモアリア",
    "春のお祭り ★5(SSR) タマモアリア",
    "春のお祭り ★ 5 (SSR) タマモアリア",
  ])("recognizes an explicit matching rarity in a named pickup: %s", (name) => {
    const result = associateJpBannerPickupEvidence(
      schedule([period(name)]),
      identities(),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]!.issues).toEqual([]);
    expect(result.windows[0]!.associations).toMatchObject([
      {
        servantId: 483,
        basis: "EXACT_NAMED_PICKUP_PERIOD_AND_CATALOGUE_IDENTITY",
      },
    ]);
    expect(result.publicationAllowed).toBe(false);
  });
  it.each([
    "春のお祭り ★4(SR)タマモアリア",
    "春のお祭り ★4(SR) タマモアリア",
    "春のお祭り ★5(SR)タマモアリア",
    "春のお祭り ★5(UNKNOWN) タマモアリア",
    "春のお祭り ★5() タマモアリア",
    "春のお祭り ★新規 タマモアリア",
    "春のお祭り ★ 新規 タマモアリア",
    "春のお祭り ★新規 (SSR) タマモアリア",
  ])(
    "does not ignore a conflicting or unsupported rarity marker: %s",
    (name) => {
      const result = associateJpBannerPickupEvidence(
        schedule([period(name)]),
        identities(),
        "SUMMON_CONTENT",
      );
      expect(result.windows[0]!.associations).toEqual([]);
    },
  );
  it("recognizes a rarity-qualified quoted name when the pickup wording is outside the quotes", () => {
    const source = schedule([
      "◆「★5(SSR)タマモアリア」ピックアップ召喚期間◆ 2026年10月23日 18:00～11月11日 12:59",
    ]);
    expect(
      associateJpBannerPickupEvidence(
        source,
        identities(),
        "SUMMON_CONTENT",
      ).windows[0]!.associations.map((m) => m.servantId),
    ).toEqual([483]);
  });
  it("does not match substrings or arbitrarily remove variant suffixes", () => {
    for (const name of [
      "タマモ",
      "タマモアリア(水着)",
      "タマモアリア＆別のサーヴァント",
    ]) {
      const result = associateJpBannerPickupEvidence(
        schedule([period(name)]),
        identities(),
        "SUMMON_CONTENT",
      );
      expect(result.windows[0]!.associations).toEqual([]);
    }
  });
  it("leaves an explicitly named subject unresolved when no servant-name evidence exists", () => {
    const result = associateJpBannerPickupEvidence(
      schedule([period()]),
      [],
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]!.issues).toContain(
      "PICKUP_SUBJECT_WITHOUT_NAME_EVIDENCE",
    );
    expect(result.windows[0]!.associations).toEqual([]);
  });
  it.each(["RESTRICTED_SUMMON_CONTENT", "UNRESOLVED", "NOT_RELEVANT"] as const)(
    "holds %s notices",
    (kind) => {
      const result = associateJpBannerPickupEvidence(
        schedule([period()]),
        identities(),
        kind,
      );
      expect(result.windows[0]!.associations).toEqual([]);
      expect(result.unassociatedMentionHashes).toEqual(["mention-1"]);
    },
  );
  it("holds invalid or conflicting periods and incomplete article evidence", () => {
    for (const source of [
      schedule([period()], false),
      schedule([period("タマモアリア", "2026年10月23日", "11月11日")]),
      schedule([period(), period("タマモアリア", "2026年10月24日 18:00")]),
    ]) {
      const result = associateJpBannerPickupEvidence(
        source,
        identities(),
        "SUMMON_CONTENT",
      );
      expect(
        result.windows.every(
          (window) =>
            window.associations.length === 0 && window.issues.length > 0,
        ),
      ).toBe(true);
    }
  });
  it("does not use shop/event periods as pickup windows", () => {
    const source = schedule([
      "イベント期間 2026年10月23日 18:00～11月11日 12:59",
    ]);
    expect(
      associateJpBannerPickupEvidence(source, identities(), "SUMMON_CONTENT")
        .windows,
    ).toEqual([]);
  });
  it("does not bind an ambiguous name or a rarity mismatch", () => {
    const ambiguous = identities([mention()], [row(), row(999)]);
    const mismatch = resolveJpBannerServantMentions(
      [{ ...mention(), rarity: 4 }],
      parseJpBannerServantCatalogue([row()]),
    );
    for (const names of [ambiguous, mismatch]) {
      const result = associateJpBannerPickupEvidence(
        schedule([period()]),
        names,
        "SUMMON_CONTENT",
      );
      expect(result.windows[0]!.issues).toContain(
        "PICKUP_SUBJECT_IDENTITY_UNRESOLVED",
      );
      expect(result.windows[0]!.associations).toEqual([]);
    }
  });
  it("requires a unique class-qualified identity when a label omits class", () => {
    const names = identities(
      [
        mention("同名(セイバー)", "saber"),
        mention("同名(アーチャー)", "archer"),
      ],
      [row(1, "同名", "saber"), row(2, "同名", "archer")],
    );
    expect(
      associateJpBannerPickupEvidence(
        schedule([period("同名")]),
        names,
        "SUMMON_CONTENT",
      ).windows[0]!.associations,
    ).toEqual([]);
    expect(
      associateJpBannerPickupEvidence(
        schedule([period("同名(セイバー)")]),
        names,
        "SUMMON_CONTENT",
      ).windows[0]!.associations[0]!.servantId,
    ).toBe(1);
  });
});
