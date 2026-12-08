import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import {
  inventoryJpBannerAnnouncements,
  isJpBannerPickupUrl,
  jpBannerArticleUrl,
} from "~/server/services/jp-banner-inventory";
import { bannerIdentityAcceptanceSchema } from "~/server/services/banner-source-identity";
import {
  parseJpBannerServantCatalogue,
  resolveJpBannerServantMentions,
  JP_BANNER_SERVANT_SOURCE,
} from "~/server/services/jp-banner-servants";
import { auditJpBannerEvidence } from "~/server/services/jp-banner-audit";
import { compareJpBannerEvidence } from "~/server/services/jp-banner-comparison";
const url = "https://news.fate-go.jp/2025/qa_audit_pu/";
const baseline = {
  banners: [
    {
      name: "Synthetic",
      startDate: "2027-12-24",
      endDate: "2027-12-31",
      status: "PROJECTED",
      sourceSchedule: "JP",
      servants: [
        { id: 990001, name: "Synthetic", class: "Saber", soloRateUp: false },
      ],
    },
  ],
};
const horizon = { from: "2026-10-29", through: "2028-10-29" };
async function report() {
  return inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : input.toString();
        if (address === JP_BANNER_SERVANT_SOURCE)
          return Response.json([
            {
              collectionNo: 990001,
              name: "架空",
              originalName: "架空",
              rarity: 5,
              className: "saber",
            },
          ]);
        if (address !== url) throw new Error("Uncached request");
        return new Response(
          '<div class="article"><h2 class="title">架空ピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年12月25日 00:00～12月31日 23:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>',
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
}
describe("shared JP pickup URL policy", () => {
  const binding = {
    sourceKey: "publisher:JP:pickup:qa-url",
    articleContentHash: "a".repeat(64),
    periodEvidenceHash: "b".repeat(64),
    targetSourceKey: "legacy",
    targetContentHash: "c".repeat(64),
    bannerId: "existing",
    expectedDatabaseFingerprint: "d".repeat(64),
  };
  it.each([
    url,
    "https://news.fate-go.jp/2026/03/cbc2026_boys_pu/",
    "https://news.fate-go.jp/2026/10/grand_substitute_pu/",
    "https://news.fate-go.jp/2025/10th_anniversary_cp/index.html",
    "https://news.fate-go.jp/2026/10/example/index.html",
  ])(
    "accepts canonical dated notice %s across inspection and acceptance",
    (sourceUrl) => {
      expect(jpBannerArticleUrl(sourceUrl)).toBe(sourceUrl);
      expect(isJpBannerPickupUrl(sourceUrl)).toBe(true);
      expect(
        bannerIdentityAcceptanceSchema.safeParse({
          version: 1,
          reason: "Reviewed canonical JP notice",
          bindings: [{ ...binding, sourceUrl }],
        }).success,
      ).toBe(true);
    },
  );
  it.each([
    "https://news.fate-go.jp/2026/example/index.html/",
    "https://news.fate-go.jp/2026/example/index.htm",
    "https://news.fate-go.jp/2026/example/INDEX.html",
    "https://news.fate-go.jp/2026/00/example/",
    "https://news.fate-go.jp/2026/13/example/",
    "https://news.fate-go.jp/2026/3/example/",
    "https://news.fate-go.jp/info/example/",
    "https://news.fate-go.jp.evil.test/2026/03/example/",
    "https://evil.test/2026/03/example/",
    "https://user@news.fate-go.jp/2026/03/example/",
    url + "?",
    url + "#",
    url + "?token=x",
    url + "#section",
    "HTTPS://news.fate-go.jp/2025/qa_audit_pu/",
    "https://news.fate-go.jp:443/2025/qa_audit_pu/",
    "https://news.fate-go.jp/2025/%2F/",
    `https://news.fate-go.jp/2025/${"x".repeat(235)}/`,
  ])("rejects noncanonical/unsupported ownership URL %s", (sourceUrl) => {
    expect(isJpBannerPickupUrl(sourceUrl)).toBe(false);
    expect(
      bannerIdentityAcceptanceSchema.safeParse({
        version: 1,
        reason: "Reviewed URL boundary",
        bindings: [{ ...binding, sourceUrl }],
      }).success,
    ).toBe(false);
  });
  it("retains generic info links for inspection without allowing them to own a pickup", () => {
    expect(jpBannerArticleUrl("https://news.fate-go.jp/info/example/")).toBe(
      "https://news.fate-go.jp/info/example/",
    );
  });
  it("keeps the forward migration rather than changing the original registry history", async () => {
    const sql = await readFile(
      "prisma/migrations/20261029120000_allow_monthly_banner_source_urls/migration.sql",
      "utf8",
    );
    expect(sql).toContain('DROP CONSTRAINT "BannerSourceIdentity_url_check"');
    expect(sql).toContain("(0[1-9]|1[0-2])");
  });
});
describe("recognised Extra-class identity qualifiers", () => {
  it.each([
    ["ルーラー", "ruler"],
    ["アヴェンジャー", "avenger"],
    ["ムーンキャンサー", "moonCancer"],
    ["アルターエゴ", "alterEgo"],
    ["フォーリナー", "foreigner"],
    ["プリテンダー", "pretender"],
    ["シールダー", "shielder"],
    ["ビースト", "beast"],
  ])(
    "resolves %s using class and rarity, not the first same-name servant",
    (label, className) => {
      const catalogue = parseJpBannerServantCatalogue([
        {
          collectionNo: 990002,
          name: "架空",
          originalName: "架空",
          rarity: 5,
          className: "saber",
        },
        {
          collectionNo: 990001,
          name: "架空",
          originalName: "架空",
          rarity: 5,
          className,
        },
      ]);
      expect(
        resolveJpBannerServantMentions(
          [
            {
              name: `架空(${label})`,
              rarity: 5,
              context: "explicit pickup",
              evidenceHash: "a",
            },
          ],
          catalogue,
        )[0],
      ).toMatchObject({
        status: "MATCHED",
        servantId: 990001,
        classHint: { className },
        pickupMembershipConfirmed: false,
      });
    },
  );
  it("keeps unsupported variants, same-class ambiguity and rarity mismatches held", () => {
    const catalogue = parseJpBannerServantCatalogue([
      {
        collectionNo: 990001,
        name: "架空",
        originalName: "架空",
        rarity: 5,
        className: "ruler",
      },
      {
        collectionNo: 990002,
        name: "架空",
        originalName: "架空",
        rarity: 5,
        className: "ruler",
      },
    ]);
    const base = { rarity: 5, context: "pickup", evidenceHash: "a" };
    expect(
      resolveJpBannerServantMentions(
        [{ ...base, name: "架空(アズライール)" }],
        catalogue,
      )[0],
    ).toMatchObject({ status: "NOT_FOUND", servantId: null });
    expect(
      resolveJpBannerServantMentions(
        [{ ...base, name: "架空(ルーラー)" }],
        catalogue,
      )[0],
    ).toMatchObject({ status: "AMBIGUOUS", servantId: null });
    expect(
      resolveJpBannerServantMentions(
        [{ ...base, name: "架空(ルーラー)", rarity: 4 }],
        catalogue,
      )[0],
    ).toMatchObject({ status: "RARITY_MISMATCH", servantId: null });
  });
});
describe("whole-period audit", () => {
  it("compares date labels without inventing midnight UTC instants for the sheet", async () => {
    const audit = auditJpBannerEvidence([await report()], baseline, horizon);
    expect(audit.sheetReview[0]!.relation).toBe(
      "OBSERVED_IDS_AGREE_CALENDAR_LABELS_DIFFER",
    );
    expect(audit.candidatePairs[0]).toMatchObject({
      startDayDelta: 1,
      endDayDelta: 1,
      utcStartDayDelta: 1,
      instantDifference: null,
      identityConfirmed: false,
    });
    expect(audit.calendarComparison).toMatchObject({
      sheetTimeZone: null,
      timezoneMeaning: "UNKNOWN_DATE_ONLY_SHEET_ZONE",
    });
    expect(audit).toMatchObject({
      replacementReady: false,
      publicationAllowed: false,
      databaseWrites: 0,
    });
  });
  it("uses an explicit sheet-zone assumption across DST without changing projected instants", async () => {
    const audit = auditJpBannerEvidence([await report()], baseline, {
      ...horizon,
      sheetTimeZone: "America/Los_Angeles",
    });
    expect(audit.candidatePairs[0]).toMatchObject({
      startDayDelta: 0,
      utcStartDayDelta: 1,
      instantDifference: null,
    });
    expect(audit.sourceReview[0]!.projectedStartsAt).toBe(
      "2027-12-25T04:00:00.000Z",
    );
    expect(audit.sheetReview[0]!.relation).toBe(
      "OBSERVED_IDS_AND_CALENDAR_LABELS_AGREE",
    );
  });
  it("accounts for unmatched JP rows, NA rows and source windows in both directions", async () => {
    const other = {
      ...baseline.banners[0]!,
      name: "Absent",
      servants: [{ ...baseline.banners[0]!.servants[0]!, id: 990004 }],
    };
    const na = {
      ...other,
      name: "Global",
      sourceSchedule: "NA",
      status: "CONFIRMED_EN",
    };
    const audit = auditJpBannerEvidence(
      [await report()],
      { banners: [...baseline.banners, other, na] },
      horizon,
    );
    expect(audit.summary).toMatchObject({
      jpSheetBanners: 2,
      naSheetBanners: 1,
      candidatePairs: 1,
    });
    expect(
      audit.sheetReview.find((row) => row.name === "Absent")!.relation,
    ).toBe("NO_NEARBY_COMPARABLE_EVIDENCE");
    expect(audit.naSheetBanners).toHaveLength(1);
    expect(audit.sourceReview[0]!.candidatePairKeys).toEqual(["pair:1"]);
  });
  it("retains all candidates beyond the old per-window and global output limits", async () => {
    const r = await report();
    const first = r.articles[0]!.inspection!.pickupEvidence!.windows[0]!;
    r.articles[0]!.inspection!.pickupEvidence!.windows = Array.from(
      { length: 30 },
      () => ({ ...first }),
    );
    const banners = Array.from({ length: 12 }, (_, i) => ({
      ...baseline.banners[0]!,
      name: `Possible ${i}`,
    }));
    expect(compareJpBannerEvidence(r, { banners }).retainedMatches).toBe(200);
    const audit = auditJpBannerEvidence([r], { banners }, horizon);
    expect(audit.summary).toMatchObject({
      sourceWindows: 30,
      candidatePairs: 360,
      omittedPairs: 0,
    });
    expect(audit.candidatePairs).toHaveLength(360);
    expect(
      audit.sheetReview.every((row) => row.candidatePairKeys.length === 30),
    ).toBe(true);
  });
  it("marks unavailable and uninspected sources as incomplete", async () => {
    const r = await report();
    expect(
      auditJpBannerEvidence([r], baseline, horizon, [
        {
          url: "https://news.fate-go.jp/2025/example/index.html",
          reason: "UNSUPPORTED_CACHED_NOTICE_URL",
        },
      ]).status,
    ).toBe("INCOMPLETE");
    r.articles[0]!.inspection = null;
    r.articles[0]!.inspectionStatus = "NOT_INSPECTED";
    expect(auditJpBannerEvidence([r], baseline, horizon)).toMatchObject({
      status: "INCOMPLETE",
      processingComplete: false,
    });
  });
  it("reports source-window exhaustion instead of returning a complete-looking result", async () => {
    const r = await report();
    const first = r.articles[0]!.inspection!.pickupEvidence!.windows[0]!;
    r.articles[0]!.inspection!.pickupEvidence!.windows = Array.from(
      { length: 5001 },
      () => ({ ...first }),
    );
    const audit = auditJpBannerEvidence([r], baseline, horizon);
    expect(audit).toMatchObject({
      status: "INCOMPLETE",
      processingComplete: false,
      summary: { sourceWindows: 5000, omittedWindows: 1 },
    });
  });
  it("preserves held windows and never matches from missing pickup membership", async () => {
    const r = await report();
    r.articles[0]!.inspection!.pickupEvidence!.windows[0]!.associations = [];
    const audit = auditJpBannerEvidence([r], baseline, horizon);
    expect(audit.sourceReview[0]).toMatchObject({
      held: true,
      issues: ["NO_VERIFIED_PICKUP_MEMBERSHIP"],
      candidatePairKeys: [],
    });
    expect(audit.candidatePairs).toEqual([]);
  });
  it("rejects duplicate sources and invalid horizon/zone input", async () => {
    const r = await report();
    expect(() => auditJpBannerEvidence([r, r], baseline, horizon)).toThrow(
      "Duplicate article",
    );
    expect(() =>
      auditJpBannerEvidence([r], baseline, {
        ...horizon,
        sheetTimeZone: "Invalid/Timezone",
      }),
    ).toThrow();
    expect(() =>
      auditJpBannerEvidence([r], baseline, {
        from: "2028-01-01",
        through: "2027-01-01",
      }),
    ).toThrow();
  });
  it("does not mutate cached reports or baseline and exposes exact instant differences separately", async () => {
    const r = await report();
    const before = JSON.stringify(r);
    const exact = {
      name: "Exact",
      sourceKey: "publisher:JP:qa:exact",
      sourceUrl: url,
      startsAt: "2027-12-25T01:00:00Z",
      endsAt: "2027-12-31T23:59:00Z",
      timePrecision: "EXACT",
      sourceSchedule: "JP",
      status: "PROJECTED",
      servants: baseline.banners[0]!.servants,
    };
    expect(
      auditJpBannerEvidence([r], { banners: [exact] }, horizon)
        .candidatePairs[0]!.instantDifference,
    ).toEqual({ startMs: 10800000, endMs: 14400000 });
    expect(JSON.stringify(r)).toBe(before);
  });
});
