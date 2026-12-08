import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ error: false, pending: false }));
vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({}),
    curator: {
      publishGlobalEvent: {
        useMutation: () => ({
          isPending: state.pending,
          mutate: vi.fn(),
          error: null,
        }),
      },
      previewGlobalEvent: {
        useQuery: () => ({
          isPending: false,
          isFetching: false,
          refetch: vi.fn(),
          error: state.error ? { message: "Collect the source again." } : null,
          data: {
            ready: true,
            published: false,
            fingerprint: "a".repeat(64),
            problems: [],
            hidden: true,
            confirmation: {
              status: "CURATED",
              startsAt: "CURATED",
              endsAt: "OFFICIAL",
            },
            fields: [
              {
                field: "name",
                current: "Curator name",
                source: "Global name",
                next: "Curator name",
                owned: true,
                keepCorrection: true,
              },
            ],
            resourceDelta: { SAINT_QUARTZ: 2 },
            coverageWarning: "Quest rewards were not inspected.",
            rewards: [
              {
                id: "stable-reward",
                matched: true,
                warning: null,
                current: {
                  itemType: "SAINT_QUARTZ",
                  amount: 1,
                  expectedAt: null,
                },
                next: { amount: 3, expectedAt: new Date("2027-01-01") },
                fields: [],
              },
            ],
            unmatchedGlobalRewards: ["unmatched:reward"],
          },
        }),
      },
    },
  },
}));
import { CuratorGlobalPreview } from "~/app/curator/_components/curator-global-preview";
describe("Global preview markup", () => {
  it("shows comparisons and requires a reason for the separate publication action", () => {
    const html = renderToStaticMarkup(
      <CuratorGlobalPreview candidateId="candidate" />,
    );
    expect(html).toContain("Previewing does not save changes.");
    expect(html).toContain("Current");
    expect(html).toContain("Global source");
    expect(html).toContain("Proposed");
    expect(html).toContain(
      "Use Global source value instead of the curator correction",
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("This event stays hidden.");
    expect(html).toContain("Reward ID stays stable-reward");
    expect(html).not.toContain("Save changes");
    expect(html).toContain("Publish Global values");
    expect(html).toContain("Publication reason");
    expect(html).toContain('minLength="3"');
    expect(html).toContain('maxLength="1000"');
    expect(html).toContain('required=""');
    expect(html).toContain('type="submit" disabled=""');
  });
  it("provides a labelled retry for unsupported source data", () => {
    state.error = true;
    const html = renderToStaticMarkup(
      <CuratorGlobalPreview candidateId="candidate" />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Retry preview");
    state.error = false;
  });
  it("disables field choices and exposes busy feedback during publication", () => {
    state.pending = true;
    const html = renderToStaticMarkup(
      <CuratorGlobalPreview candidateId="candidate" />,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('type="checkbox" disabled=""');
    expect(html).toContain("Publishing…");
    state.pending = false;
  });
});
