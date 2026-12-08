import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({
      curator: {
        events: { invalidate: vi.fn() },
        history: { invalidate: vi.fn() },
      },
    }),
    curator: {
      save: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      review: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      history: { useQuery: () => ({ data: [], isPending: false }) },
    },
  },
}));
import { CuratorEditor } from "~/app/curator/_components/curator-dashboard";
vi.mock("~/app/curator/_components/curator-review-actions", () => ({
  CuratorReviewActions: () => null,
}));
const event = {
  id: "event",
  sourceKey: "imported:event",
  name: "Imported event",
  sourceUrl: "https://example.test/source",
  startsAt: new Date("2027-01-01T04:00:00.000Z"),
  endsAt: new Date("2027-01-10T04:00:00.000Z"),
  startsAtPrecision: "EXACT",
  endsAtPrecision: "EXACT",
  status: "PROJECTED",
  curation: null,
  updatedAt: new Date("2026-01-01"),
  rewardSources: [],
};
describe("curator editor markup", () => {
  it("starts new corrections without owning untouched fields", () => {
    const html = renderToStaticMarkup(
      <CuratorEditor
        event={event as never}
        onSaved={async () => undefined}
        onDirtyChange={() => undefined}
      />,
    );
    expect(html).toContain("Keep curator values");
    expect(html).toContain(
      "Clear a checkbox to use the latest source value when you save.",
    );
    expect(html.match(/name="fieldOwnership"/g)).toHaveLength(5);
    expect(html.match(/name="fieldOwnership"[^>]*checked/g)).toBeNull();
  });
  it("shows only the explicitly owned fields as retained in an existing correction", () => {
    const curation = {
      active: true,
      revision: 1,
      ownedFields: ["name"],
      name: "Curator title",
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      hidden: true,
      shiftRewardDates: true,
      updatedAt: event.updatedAt,
    };
    const html = renderToStaticMarkup(
      <CuratorEditor
        event={{ ...event, curation } as never}
        onSaved={async () => undefined}
        onDirtyChange={() => undefined}
      />,
    );
    expect(html.match(/name="fieldOwnership"[^>]*checked/g)).toHaveLength(1);
    expect(html).toContain('value="Curator title"');
    expect(html).not.toMatch(/name="hidden"[^>]*checked/);
  });
  it("labels UTC fields and requires a reason for corrections", () => {
    const html = renderToStaticMarkup(
      <CuratorEditor
        event={event as never}
        onSaved={async () => undefined}
        onDirtyChange={() => undefined}
      />,
    );
    expect(html).toContain("Start (UTC)");
    expect(html).toContain("End (UTC)");
    expect(html).toMatch(
      /<input(?=[^>]*name="reason")(?=[^>]*required="")(?=[^>]*minLength="3")[^>]*>/,
    );
    expect(html).toContain('value="2027-01-01T04:00:00.000"');
    expect(html).toContain("Hide this event and its rewards");
    expect(html).toContain("Move non-overridden reward dates");
    expect(html).not.toContain("Grant access");
  });
  it("shows reward controls and the original amount beside the correction", () => {
    const reward = {
      id: "reward",
      rewardSourceId: "source",
      itemType: "SAINT_QUARTZ",
      amount: 10,
      expectedAt: new Date("2027-01-02"),
      nature: "DETERMINISTIC",
      eligibility: null,
      defaultIncluded: true,
      reviewedAt: null,
      curation: {
        active: true,
        revision: 2,
        itemType: "SUMMON_TICKET",
        amount: 7,
        expectedAt: null,
        nature: "CONDITIONAL",
        eligibility: "Clear quest",
        defaultIncluded: false,
        updatedAt: new Date("2026-01-01"),
      },
    };
    const html = renderToStaticMarkup(
      <CuratorEditor
        event={event as never}
        reward={reward as never}
        onSaved={async () => undefined}
        onDirtyChange={() => undefined}
      />,
    );
    expect(html).toContain('name="amount"');
    expect(html).toContain('value="7"');
    expect(html).toContain("<dd>10</dd>");
    expect(html).toContain("Reward date and time (UTC)");
    expect(html).toContain("Use imported values");
    expect(html).toContain(
      "Story requirements and player inclusion choices remain unchanged",
    );
  });
});
