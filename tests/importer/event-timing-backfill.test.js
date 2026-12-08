import { describe, it, expect } from "vitest";
import { backfillFixture as fixture } from "./fixtures/event-timing.js";
import {
  planEventTimingBackfill,
  EVENT_TIMING_BACKFILL_LIMITS,
} from "../../scripts/lib/event-timing-backfill.mjs";
/** @template T @param {T[]} rows @returns {T} */
function first(rows) {
  const row = rows[0];
  if (row === undefined) throw new Error("Expected a review row");
  return row;
}

/** @param {Record<string, any>} f */
const plan = (f) =>
  planEventTimingBackfill(f.snapshot, f.pipeline, f.selection);
describe("bounded event timing backfill review", () => {
  it("plans literal source-derived dates for a frozen record without granting writes or changing input", () => {
    const f = fixture(),
      before = JSON.stringify(f),
      p = plan(f);
    expect(p).toMatchObject({
      publicationAllowed: false,
      eventChanges: 1,
      rewardChanges: 1,
    });
    expect(first(p.rows)).toMatchObject({
      id: "event",
      frozen: true,
      status: "REVIEWABLE",
      after: {
        startsAt: "2026-10-01T04:00:00.000Z",
        projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
        sourceStartsAtPrecision: "EXACT",
      },
    });
    expect(first(first(p.rows).rewardChanges)).toMatchObject({
      id: "reward",
      after: {
        expectedAt: "2026-10-08T03:59:00.000Z",
        dateBasis: "START_RELATIVE",
      },
    });
    expect(JSON.stringify(f)).toBe(before);
  });
  it.each(["globalBaseline", "dateOverlay", "curation"])(
    "holds parent-owned timing: %s",
    (field) => {
      const f = fixture();
      f.snapshot.events[0][field] =
        field === "curation"
          ? { active: true, ownedFields: ["startsAt"] }
          : { present: true };
      expect(plan(f)).toMatchObject({ eventChanges: 0, rewardChanges: 0 });
      expect(first(plan(f).rows).issues).toContain("PROTECTED_EVENT_TIMING");
    },
  );
  it.each(["globalBaseline", "dateOverlay", "curation", "reviewedAt"])(
    "holds reward-owned dates: %s",
    (field) => {
      const f = fixture();
      f.snapshot.events[0].rewardSources[0].rewards[0][field] =
        field === "curation"
          ? { active: true, ownedFields: ["expectedAt"] }
          : field === "reviewedAt"
            ? "2026-10-01T00:00:00.000Z"
            : { present: true };
      expect(plan(f).rewardChanges).toBe(0);
    },
  );
  it("keeps curator inclusion choices while allowing an unowned date review", () => {
    const f = fixture();
    f.snapshot.events[0].rewardSources[0].rewards[0].curation = {
      active: true,
      ownedFields: ["defaultIncluded"],
      defaultIncluded: false,
    };
    expect(plan(f).rewardChanges).toBe(1);
  });
  it.each(["amount", "defaultIncluded", "eligibility"])(
    "holds non-timing content differences: %s",
    (field) => {
      const f = fixture();
      f.pipeline.fandomPublication.dataset.rewardSources[0].rewards[0][field] =
        field === "amount"
          ? 4
          : field === "defaultIncluded"
            ? false
            : "Different requirement";
      const reviewed = plan(f);
      expect(reviewed.rewardChanges).toBe(0);
      expect(first(reviewed.rows).heldRewards).toEqual([
        expect.objectContaining({ reason: "REWARD_CONTENT_CHANGED" }),
      ]);
    },
  );
  it.each(["ABSOLUTE", "UNKNOWN"])(
    "retains independently unresolved candidate dates: %s",
    (basis) => {
      const f = fixture();
      f.pipeline.fandomPublication.dataset.rewardSources[0].rewards[0].dateBasis =
        basis;
      expect(plan(f).rewardChanges).toBe(0);
    },
  );
  it("holds a changed reward-source context", () => {
    const f = fixture();
    f.pipeline.fandomPublication.dataset.rewardSources[0].type = "LOGIN_BONUS";
    expect(first(first(plan(f).rows).heldRewards).reason).toBe(
      "REWARD_SOURCE_CONTEXT_CHANGED",
    );
  });
  it("rejects a fabricated event-end reward deadline", () => {
    const f = fixture();
    f.pipeline.fandomPublication.dataset.rewardSources[0].rewards[0].dateBasis =
      "EVENT_END";
    expect(first(first(plan(f).rows).heldRewards).reason).toBe(
      "REWARD_DATE_PROJECTION_MISMATCH",
    );
  });
  it("enforces the independent reward change cap", () => {
    const f = fixture(),
      old = f.snapshot.events[0].rewardSources[0].rewards[0],
      next = f.pipeline.fandomPublication.dataset.rewardSources[0].rewards[0];
    f.snapshot.events[0].rewardSources[0].rewards = Array.from(
      { length: 251 },
      (_, i) => ({
        ...old,
        id: `reward-${i}`,
        sourceKey: `${old.sourceKey}:${i}`,
      }),
    );
    f.pipeline.fandomPublication.dataset.rewardSources[0].rewards = Array.from(
      { length: 251 },
      (_, i) => ({ ...next, sourceKey: `${next.sourceKey}:${i}` }),
    );
    expect(() => plan(f)).toThrow(/reward change limit/);
  });
  it.each(["reviews", "bannerTimingAnchors"])(
    "holds an event with reviewed dependants: %s",
    (field) => {
      const f = fixture();
      f.snapshot.events[0][field] = [
        { id: "review", familyId: "family", revision: 1 },
      ];
      expect(plan(f).eventChanges).toBe(0);
    },
  );
  it("holds reviewed reward dates", () => {
    const f = fixture();
    f.snapshot.events[0].rewardSources[0].rewards[0].reviews = [
      { id: "review" },
    ];
    expect(plan(f).rewardChanges).toBe(0);
  });
  it("does not delete an unmatched reward", () => {
    const f = fixture();
    f.pipeline.fandomPublication.dataset.rewardSources = [];
    expect(first(plan(f).rows).heldRewards).toEqual([
      {
        id: "reward",
        sourceKey: f.snapshot.events[0].rewardSources[0].rewards[0].sourceKey,
        reason: "UNMATCHED_RETAINED",
      },
    ]);
  });
  it("rejects incomplete or diagnostic pipeline preparation", () => {
    for (const changed of [
      { inputCoverageComplete: false },
      { diagnostic: true },
      { missingPageTitles: ["missing"] },
    ]) {
      const f = fixture();
      Object.assign(f.pipeline.preparationStatus, changed);
      expect(() => plan(f)).toThrow(/Complete strict/);
    }
  });
  it("holds changed source periods instead of treating source edits as retiming", () => {
    const f = fixture();
    f.snapshot.events[0].sourceEndsAt = "2024-10-16T03:59:00.000Z";
    expect(first(plan(f).rows).issues).toContain(
      "SOURCE_INTERVAL_OR_TYPE_CHANGED",
    );
  });
  it("detects fabricated projected dates", () => {
    const f = fixture();
    f.pipeline.fandomPublication.dataset.events[0].startsAt =
      "2026-10-01T05:00:00.000Z";
    expect(first(plan(f).rows).issues).toContain(
      "CANDIDATE_PROJECTION_MISMATCH",
    );
  });
  it("pins unrelated concurrent reward edits and changed source evidence in the review fingerprint", () => {
    const f = fixture(),
      p = plan(f);
    f.snapshot.events[0].rewardSources[0].rewards[0].eligibility = "Changed";
    expect(plan(f).reviewFingerprint).not.toBe(p.reviewFingerprint);
    const g = fixture();
    g.pipeline.fandomPublication.dataset.sources[0].contentHash =
      "sha256:" + "b".repeat(64);
    expect(plan(g).sourceFingerprint).not.toBe(p.sourceFingerprint);
  });
  it("rejects duplicate, absent and oversized selections", () => {
    const f = fixture();
    for (const ids of [
      ["event", "event"],
      ["missing"],
      Array.from({ length: EVENT_TIMING_BACKFILL_LIMITS.events + 1 }, (_, i) =>
        String(i),
      ),
    ]) {
      f.selection.eventIds = ids;
      expect(() => plan(f)).toThrow();
    }
  });
  it("produces no changes after the reviewed dates/bases are already stored", () => {
    const f = fixture(),
      p = plan(f);
    Object.assign(f.snapshot.events[0], first(p.rows).after);
    Object.assign(
      f.snapshot.events[0].rewardSources[0].rewards[0],
      first(first(p.rows).rewardChanges).after,
    );
    expect(plan(f)).toMatchObject({ eventChanges: 0, rewardChanges: 0 });
  });
});
