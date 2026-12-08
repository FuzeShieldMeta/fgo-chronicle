import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  validateJpBannerImageDrafts,
  jpBannerImageDraftSchema,
} from "~/server/services/jp-banner-image-drafts";
const url = "https://news.fate-go.jp/2025/example_pu/",
  imageUrl = "https://news.fate-go.jp/wp-content/uploads/schedule.png";
// Tiny synthetic image: tests validate claimed-label consistency, not actual image recognition.
const bytes = await sharp({
  create: { width: 10, height: 10, channels: 3, background: "black" },
})
  .png()
  .toBuffer();
async function setup(period = "2025年4月2日 18:00～4月23日 12:59") {
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], inspectImages: 1, projectNa: true },
    {
      fetchFn: async (input) => {
        const source = input instanceof Request ? input.url : input.toString();
        return source === imageUrl
          ? new Response(new Uint8Array(bytes), {
              headers: { "content-type": "image/png" },
            })
          : new Response(
              `<div class="article"><h2 class="title">記念ピックアップ召喚</h2><p>「記念ピックアップ召喚」期間 ${period}</p><p>召喚スケジュール</p><p><img src="${imageUrl}"></p></div>`,
              { headers: { "content-type": "text/html" } },
            );
      },
    },
  );
  const inspection = report.articles[0]!.inspection!;
  const row = {
    rowId: "amber",
    label: "Amber draft row",
    startsAtJst: "2025-04-02T18:00",
    endsAtJst: "2025-04-23T12:59",
    startEvidence: { text: "18:00開始", x: 0, y: 0, width: 2, height: 2 },
    endEvidence: { text: "12:59終了", x: 2, y: 2, width: 2, height: 2 },
  };
  const draft = {
    version: 1,
    method: "MANUAL",
    images: [
      {
        articleUrl: url,
        articleContentHash: inspection.contentHash,
        imageUrl,
        imageContentHash:
          inspection.imageEvidence!.images[0]!.evidence!.contentHash,
        width: 10,
        height: 10,
        rows: [row],
      },
    ],
  };
  return { report, draft, row };
}
describe("manual image draft consistency", () => {
  it("projects consistent draft rows without claiming interpretation, identity, completeness or approval", async () => {
    const { report, draft } = await setup();
    const result = validateJpBannerImageDrafts(report, draft);
    expect(result).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      consistentRows: 1,
      heldRows: 0,
      humanReviewRequired: true,
      publicationAllowed: false,
    });
    expect(result.images[0]!.rows[0]).toMatchObject({
      draftStartsAt: "2025-04-02T09:00:00.000Z",
      draftEndsAt: "2025-04-23T03:59:00.000Z",
      humanReviewRequired: true,
      identityConfirmed: false,
      rosterComplete: false,
      publicationAllowed: false,
      projectionBasis: "NOTICE_ENVELOPE_RESET_ESTIMATE",
      projection: {
        projectedStartsAt: "2027-04-02T04:00:00.000Z",
        projectedEndsAt: "2027-04-23T03:59:00.000Z",
      },
    });
    expect(report.articles[0]!.inspection!.schedule.pendingEvidence).toContain(
      "IMAGE_SCHEDULE_UNINTERPRETED",
    );
  });
  it("preserves staggered starts and a common anchor across leap-day offsets", async () => {
    const { report, draft, row } = await setup(
      "2024年2月28日 18:00～3月5日 12:59",
    );
    draft.images[0]!.rows = [
      {
        ...row,
        startsAtJst: "2024-02-28T18:00",
        endsAtJst: "2024-03-05T12:59",
      },
      {
        ...row,
        rowId: "violet",
        startsAtJst: "2024-03-01T18:00",
        endsAtJst: "2024-03-05T12:59",
      },
    ];
    const rows = validateJpBannerImageDrafts(report, draft).images[0]!.rows;
    expect(rows.map((r) => r.projection!.projectedStartsAt)).toEqual([
      "2026-02-28T04:00:00.000Z",
      "2026-03-02T04:00:00.000Z",
    ]);
  });
  it("keeps a source-consistent draft held when its clock has no standard launch anchor", async () => {
    const { report, draft } = await setup("2025年4月1日 18:00～4月23日 12:59");
    draft.images[0]!.rows[0]!.startsAtJst = "2025-04-02T09:00";
    draft.images[0]!.rows[0]!.startEvidence.text = "09:00開始";
    const result = validateJpBannerImageDrafts(report, draft);
    expect(result).toMatchObject({
      status: "HELD",
      consistentRows: 0,
      heldRows: 1,
    });
    expect(result.images[0]!.rows[0]!.issues).toContain(
      "NONSTANDARD_JP_START_REQUIRES_REVIEW",
    );
    expect(result.images[0]!.rows[0]!.projection).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
    });
  });
  it.each(["articleContentHash", "imageContentHash"] as const)(
    "holds changed source bytes (%s)",
    async (field) => {
      const { report, draft } = await setup();
      draft.images[0]![field] = "a".repeat(64);
      const row = validateJpBannerImageDrafts(report, draft).images[0]!
        .rows[0]!;
      expect(row.status).toBe("HELD");
      expect(row.projection).toBeNull();
      expect(row.issues).toContain(
        field === "articleContentHash"
          ? "ARTICLE_CONTENT_CHANGED"
          : "IMAGE_CONTENT_CHANGED",
      );
    },
  );
  it("never fetches URLs supplied by a draft", async () => {
    const { report, draft } = await setup();
    draft.images[0]!.articleUrl = "https://example.test/private";
    draft.images[0]!.imageUrl = "https://example.test/private.png";
    const result = validateJpBannerImageDrafts(report, draft);
    expect(result.images[0]!.rows[0]!.issues).toContain(
      "ARTICLE_NOT_INSPECTED",
    );
    expect(result.consistentRows).toBe(0);
  });
  it("requires current image reads and a usable notice anchor", async () => {
    const { report, draft } = await setup();
    const inspection = report.articles[0]!.inspection!;
    inspection.imageEvidence = null;
    inspection.naProjection = null;
    expect(
      validateJpBannerImageDrafts(report, draft).images[0]!.rows[0]!.issues,
    ).toEqual(
      expect.arrayContaining([
        "IMAGE_NOT_INSPECTED",
        "PROJECTION_ANCHOR_UNAVAILABLE",
      ]),
    );
  });
  it.each(["RESTRICTED_SUMMON_CONTENT", "UNRESOLVED", "NOT_RELEVANT"] as const)(
    "holds %s sources even if a previous projection exists",
    async (kind) => {
      const { report, draft } = await setup();
      report.articles[0]!.inspection!.kind = kind;
      const row = validateJpBannerImageDrafts(report, draft).images[0]!
        .rows[0]!;
      expect(row.issues).toContain("ARTICLE_NOT_ELIGIBLE");
      expect(row.projection).toBeNull();
    },
  );
  it("rechecks conflicting envelope evidence rather than trusting a previous anchor", async () => {
    const { report, draft } = await setup();
    const schedule = report.articles[0]!.inspection!.schedule;
    schedule.periods.push({
      ...schedule.periods[0]!,
      endsAt: "2025-04-20T03:59:00.000Z",
    });
    expect(
      validateJpBannerImageDrafts(report, draft).images[0]!.rows[0]!.issues,
    ).toContain("SOURCE_ENVELOPE_UNRESOLVED");
  });
  it("holds wrong dimensions, reversed/out-of-envelope intervals and off-image evidence", async () => {
    const { report, draft, row } = await setup();
    draft.images[0]!.width = 9;
    draft.images[0]!.rows = [
      {
        ...row,
        startsAtJst: "2025-04-01T18:00",
        endEvidence: { ...row.endEvidence, x: 9 },
      },
      {
        ...row,
        rowId: "reversed",
        startsAtJst: "2025-04-23T18:00",
        endsAtJst: "2025-04-02T12:59",
      },
    ];
    const result = validateJpBannerImageDrafts(report, draft);
    expect(result.heldRows).toBe(2);
    expect(result.images[0]!.rows[0]!.issues).toEqual(
      expect.arrayContaining([
        "IMAGE_DIMENSIONS_CHANGED",
        "DRAFT_OUTSIDE_SOURCE_ENVELOPE",
        "EVIDENCE_OUTSIDE_IMAGE",
      ]),
    );
    expect(result.images[0]!.rows[1]!.issues).toContain(
      "REVERSED_DRAFT_WINDOW",
    );
  });
  it.each(["09:00開始", "時刻不明", "18:00 PDT", "18:00と19:00", "18:00:00"])(
    "holds inconsistent or ambiguous claimed labels %s",
    async (text) => {
      const { report, draft } = await setup();
      draft.images[0]!.rows[0]!.startEvidence.text = text;
      expect(validateJpBannerImageDrafts(report, draft).heldRows).toBe(1);
    },
  );
  it("rejects invalid calendar minutes and approval-shaped extras", async () => {
    const { draft } = await setup();
    expect(() =>
      jpBannerImageDraftSchema.parse({ ...draft, approved: true }),
    ).toThrow();
    draft.images[0]!.rows[0]!.startsAtJst = "2025-02-30T18:00";
    expect(() => jpBannerImageDraftSchema.parse(draft)).toThrow();
  });
  it("rejects duplicate row and source identifiers", async () => {
    const { draft, row } = await setup();
    draft.images[0]!.rows.push(row);
    expect(() => jpBannerImageDraftSchema.parse(draft)).toThrow();
    draft.images = [draft.images[0]!, draft.images[0]!];
    expect(() => jpBannerImageDraftSchema.parse(draft)).toThrow();
  });
  it("does not modify the inspector report or source draft", async () => {
    const { report, draft } = await setup();
    const before = JSON.stringify([report, draft]);
    validateJpBannerImageDrafts(report, draft);
    expect(JSON.stringify([report, draft])).toBe(before);
  });
});
