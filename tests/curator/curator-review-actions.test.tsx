import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CuratorReviewActions } from "~/app/curator/_components/curator-review-actions";
const mutationOptions = vi.hoisted(() => ({
  current: null as null | { onSuccess: (result: unknown) => void },
}));

vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({
      curator: {
        events: { invalidate: vi.fn() },
        history: { invalidate: vi.fn() },
      },
    }),
    curator: {
      review: {
        useMutation: (options: typeof mutationOptions.current) => {
          mutationOptions.current = options;
          return { isPending: false, mutate: vi.fn() };
        },
      },
    },
  },
}));
const review = {
  status: "UNREVIEWED",
  sourceChanged: false,
  reviewedAt: null,
  snapshot: {
    targetKind: "EVENT",
    targetId: "event",
    sourceHash: "a".repeat(64),
    effectiveHash: "b".repeat(64),
  },
};
const event = { id: "event", review, rewardSources: [] };
describe("review action markup", () => {
  it("reports confirmed success without waiting for refetches", () => {
    const onReviewed = vi.fn();
    renderToStaticMarkup(
      <CuratorReviewActions
        event={event as never}
        dirty={false}
        onReviewed={onReviewed}
      />,
    );
    const result = { eventId: "event", reviewedCount: 1, reviews: [] };
    expect(mutationOptions.current!.onSuccess(result)).toBeUndefined();
    expect(onReviewed).toHaveBeenCalledWith(result, "Reviewed 1 record.");
  });
  it("states the review-all scope and keeps separate event and reward controls", () => {
    const html = renderToStaticMarkup(
      <CuratorReviewActions
        event={event as never}
        dirty={false}
        onReviewed={async () => undefined}
      />,
    );
    expect(html).toContain("Mark reviewed");
    expect(html).toContain(
      "Review all covers this event and its current rewards.",
    );
    const reward = { review, reviewedAt: new Date("2026-01-01") };
    const rewardHtml = renderToStaticMarkup(
      <CuratorReviewActions
        event={event as never}
        reward={reward as never}
        dirty={false}
        onReviewed={async () => undefined}
      />,
    );
    expect(rewardHtml).toContain("Older review date");
    expect(rewardHtml).not.toContain("Review all");
  });
  it("prevents reviewing an unsaved draft", () => {
    const html = renderToStaticMarkup(
      <CuratorReviewActions
        event={event as never}
        dirty
        onReviewed={async () => undefined}
      />,
    );
    expect(html).toContain("Save or discard your edits before reviewing.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Mark reviewed/);
  });
});
