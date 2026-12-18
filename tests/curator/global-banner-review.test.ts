import { describe, it, expect } from "vitest";
import {
  isGlobalUtilityArticleUrl,
  parsePublisherAnnouncement,
  publisherArticleUrl,
} from "~/server/services/global-announcement-parser";
import { globalBannerReviewSchema } from "~/server/services/global-banner-publication";
import { GLOBAL_ANNOUNCEMENT_LIMITS } from "~/shared/global-reconciliation-config";
const sourceUrl = "https://webview.fate-go.us/2026/1107_100million_pu/";
const binding = {
  sourceKey: "publisher:NA:pickup:review-unit",
  sectionEvidenceHash: "a".repeat(64),
  rosterEvidenceHash: "b".repeat(64),
  completeRoster: true,
  standardRates: true,
};
const review = {
  version: 1,
  sourceUrl,
  expectedArticleContentHash: "c".repeat(64),
  eventId: "event",
  campaignCandidateId: "candidate",
  acknowledgeUnparsedContexts: true,
  bindings: [binding],
};
const pickup =
  "<div><p>Pickup Summon Period: 2026-11-07 04:00 - 11-20 19:59 PST (GMT -8)</p><p>Pickup Servants:</p><table><tr><th>Class</th><th>Rarity</th><th>Servant</th></tr><tr><td>Caster</td><td>★★★★★</td><td>Merlin</td></tr></table></div>";
describe("Global banner review source boundaries", () => {
  it("retains only canonical article links inside the pickup article", () => {
    const html = `<a href="/2026/outside/">Outside</a><div class="article">${pickup}<a href="/2026/campaign/">Campaign</a><a href="https://evil.test/2026/campaign/">External</a><a href="#pickup">Position</a><a href="/2026/campaign/?">Empty query</a><a href="/2026/campaign/#">Empty fragment</a></div>`;
    expect(
      parsePublisherAnnouncement(html, sourceUrl, new Date())
        .relatedArticleUrls,
    ).toEqual(["https://webview.fate-go.us/2026/campaign/"]);
  });
  it("holds an over-budget outbound link set instead of claiming complete family evidence", () => {
    const links = Array.from(
      { length: GLOBAL_ANNOUNCEMENT_LIMITS.maxRelatedArticles + 1 },
      (_, i) => `<a href="/2026/campaign_${i}/">Link</a>`,
    ).join("");
    const result = parsePublisherAnnouncement(
      `<div class="article">${pickup}${links}</div>`,
      sourceUrl,
      new Date(),
    );
    expect(result.issues).toContain("RELATED_ARTICLE_LIMIT_EXCEEDED");
    expect(result.relatedArticleUrls).toHaveLength(
      GLOBAL_ANNOUNCEMENT_LIMITS.maxRelatedArticles,
    );
  });
  it.each([
    sourceUrl + "?",
    sourceUrl + "#",
    sourceUrl.replace(".us/", ".us:443/"),
    sourceUrl.replace("webview.fate-go.us", "news.fate-go.jp"),
    sourceUrl.replace(".us/", ".us.evil.test/"),
  ])("rejects a noncanonical Global source URL: %s", (value) => {
    expect(
      globalBannerReviewSchema.safeParse({ ...review, sourceUrl: value })
        .success,
    ).toBe(false);
  });
  it.each([sourceUrl + "?", sourceUrl + "#"])(
    "rejects empty URL delimiters in the shared parser: %s",
    (value) => {
      expect(() => publisherArticleUrl(value)).toThrow();
    },
  );
  it("rejects duplicate identity keys and duplicate section selection", () => {
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [binding, binding],
      }).success,
    ).toBe(false);
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [
          binding,
          { ...binding, sourceKey: "publisher:NA:pickup:other" },
        ],
      }).success,
    ).toBe(false);
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [
          binding,
          { ...binding, sectionEvidenceHash: "d".repeat(64) },
        ],
      }).success,
    ).toBe(false);
  });
  it("distinguishes utility links from campaign/event links", () => {
    expect(
      isGlobalUtilityArticleUrl(
        "https://webview.fate-go.us/2022/0522_servant_coin/",
      ),
    ).toBe(true);
    expect(
      isGlobalUtilityArticleUrl(
        "https://webview.fate-go.us/2026/1117_maintenance/",
      ),
    ).toBe(true);
    expect(
      isGlobalUtilityArticleUrl(
        "https://webview.fate-go.us/2026/1119_thanksgiving2026/",
      ),
    ).toBe(false);
    expect(
      isGlobalUtilityArticleUrl(
        "https://webview.fate-go.us/2026/1105_crafters/",
      ),
    ).toBe(false);
  });
  it("validates reviewed image-schedule pickups strictly", () => {
    const validImagePickup = {
      sourceKey: "publisher:NA:pickup:thanksgiving-2026-ibuki",
      scheduleImageUrl:
        "https://webview.fate-go.us/wp-content/uploads/2026/11/1119_thanksgiving2026_pu/info_02_xr7l8.png",
      startsAt: "2026-11-20T08:00:00.000Z",
      endsAt: "2026-11-27T03:59:00.000Z",
      servantIds: [355, 269],
      completeRoster: true,
      standardRates: true,
    };
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        eventId: null,
        campaignCandidateId: null,
        bindings: [],
        reviewedPickups: [validImagePickup],
      }).success,
    ).toBe(true);
    // Rejects reversed window
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [],
        reviewedPickups: [
          { ...validImagePickup, endsAt: validImagePickup.startsAt },
        ],
      }).success,
    ).toBe(false);
    // Rejects duplicate servant IDs
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [],
        reviewedPickups: [{ ...validImagePickup, servantIds: [355, 355] }],
      }).success,
    ).toBe(false);
    // Rejects duplicate sourceKey across bindings and reviewedPickups
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        bindings: [binding],
        reviewedPickups: [
          { ...validImagePickup, sourceKey: binding.sourceKey },
        ],
      }).success,
    ).toBe(false);
    // Rejects empty bindings + no reviewedPickups
    expect(
      globalBannerReviewSchema.safeParse({ ...review, bindings: [] }).success,
    ).toBe(false);
    // Allows eventId with campaignCandidateId: null (directly promoted OFFICIAL event)
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        campaignCandidateId: null,
      }).success,
    ).toBe(true);
    // Rejects campaignCandidateId without eventId
    expect(
      globalBannerReviewSchema.safeParse({
        ...review,
        eventId: null,
        campaignCandidateId: "candidate",
      }).success,
    ).toBe(false);
  });
});
