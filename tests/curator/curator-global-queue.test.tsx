import { renderToStaticMarkup } from "react-dom/server";
vi.mock("~/app/curator/_components/curator-global-preview", () => ({
  CuratorGlobalPreview: () => null,
}));
import { describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ error: false }));
vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({
      curator: { globalCandidates: { invalidate: vi.fn() } },
    }),
    curator: {
      collectAnnouncements: {
        useMutation: () => ({ isPending: false, mutate: vi.fn() }),
      },
      collectGlobalCandidates: {
        useMutation: () => ({ isPending: false, mutate: vi.fn() }),
      },
      globalCandidates: {
        useQuery: () => ({
          isPending: false,
          isFetching: false,
          error: state.error,
          refetch: vi.fn(),
          data: {
            total: 2,
            hasNext: false,
            entries: [
              {
                id: "matched",
                name: "Matched source",
                sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80002",
                retrievedAt: new Date("2026-10-04"),
                startsAt: new Date("2026-10-01"),
                endsAt: new Date("2026-10-15"),
                targetEventId: "stable-event",
                reasons: [],
                snapshot: { publicationAllowed: false },
              },
              {
                id: "unresolved",
                name: "Missing match",
                sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80003",
                retrievedAt: new Date("2026-10-04"),
                startsAt: null,
                endsAt: null,
                targetEventId: null,
                reasons: ["NO_JP_IDENTITY"],
                snapshot: { publicationAllowed: false },
              },
            ],
          },
        }),
      },
    },
  },
}));
import { CuratorGlobalQueue } from "~/app/curator/_components/curator-global-queue";
describe("Global queue markup", () => {
  it("labels collection and filters and separates matched from unresolved records", () => {
    state.error = false;
    const html = renderToStaticMarkup(
      <CuratorGlobalQueue onSelectEvent={() => undefined} />,
    );
    for (const label of [
      "From (UTC)",
      "Through (UTC)",
      "Candidate filter",
      "Candidate order",
      "Global source queue pages",
    ])
      expect(html).toContain(label);
    expect(html).toContain("Matched to an existing event. Not published.");
    expect(html).toContain("Unresolved. Not published.");
    expect(html.match(/Open matched event/g)).toHaveLength(1);
    expect(html).toContain("no jp identity");
    expect(html).not.toContain("Publish Global values");
    expect(html).toContain("Collect publisher announcements");
    expect(html).toContain("Publisher announcements");
    expect(html).toContain("Source type");
  });
  it("provides an accessible fetch error and retry", () => {
    state.error = true;
    const html = renderToStaticMarkup(
      <CuratorGlobalQueue onSelectEvent={() => undefined} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Retry");
    state.error = false;
  });
});
