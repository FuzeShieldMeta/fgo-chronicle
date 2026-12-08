import { describe, expect, it } from "vitest";
import {
  applyReviewResult,
  type ReviewResult,
} from "~/app/curator/_lib/review-result";

const snapshot = (kind: "EVENT" | "REWARD", id: string) => ({
  targetKind: kind,
  targetId: id,
  sourceHash: "a".repeat(64),
  effectiveHash: "b".repeat(64),
});
const state = (kind: "EVENT" | "REWARD", id: string) => ({
  status: "UNREVIEWED" as const,
  sourceChanged: false,
  reviewedAt: null,
  snapshot: snapshot(kind, id),
});
function fixture() {
  return {
    id: "event",
    name: "Unsaved family-independent content",
    review: state("EVENT", "event"),
    rewardSources: [
      {
        id: "source",
        rewards: [
          { id: "reward", amount: 7, review: state("REWARD", "reward") },
          { id: "other", review: state("REWARD", "other") },
        ],
      },
    ],
  } as never as Parameters<typeof applyReviewResult>[0];
}
function result(kind: "EVENT" | "REWARD" = "EVENT"): ReviewResult {
  return {
    eventId: "event",
    reviewedCount: 1,
    reviews: [
      {
        ...state(kind, kind === "EVENT" ? "event" : "reward"),
        status: "REVIEWED",
        reviewedAt: new Date("2026-10-04"),
      },
    ],
  };
}
describe("confirmed review cache updates", () => {
  it("updates only confirmed records without mutating content or the input", () => {
    const event = fixture();
    const next = applyReviewResult(event, result("REWARD"));
    expect(next.review.status).toBe("UNREVIEWED");
    expect(next.rewardSources[0]!.rewards[0]!.review.status).toBe("REVIEWED");
    expect(next.rewardSources[0]!.rewards[0]!.amount).toBe(7);
    expect(next.rewardSources[0]!.rewards[1]!.review.status).toBe("UNREVIEWED");
    expect(event.rewardSources[0]!.rewards[0]!.review.status).toBe(
      "UNREVIEWED",
    );
  });
  it("does not apply another event's result", () => {
    const event = fixture();
    expect(
      applyReviewResult(event, { ...result(), eventId: "different" }),
    ).toBe(event);
  });
  it.each(["sourceHash", "effectiveHash"] as const)(
    "does not review newer cached %s content",
    (field) => {
      const event = fixture();
      event.review.snapshot[field] = "c".repeat(64);
      expect(applyReviewResult(event, result()).review).toBe(event.review);
    },
  );
  it("does not replace a newer review timestamp", () => {
    const event = applyReviewResult(fixture(), result());
    event.review.reviewedAt = new Date("2026-10-05");
    expect(applyReviewResult(event, result()).review).toBe(event.review);
  });
});
