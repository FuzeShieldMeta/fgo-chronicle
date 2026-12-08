import { describe, expect, it } from "vitest";
import {
  buildGlobalEventReport,
  loadGlobalEventExport,
} from "../../scripts/lib/global-event-candidates.mjs";
import {
  globalCandidateRows,
  collectGlobalCandidatesSchema,
  globalCandidateQueueSchema,
} from "~/server/services/global-candidate-queue";
import {
  GLOBAL_SOURCE_LIMITS,
  MILLISECONDS_PER_DAY,
} from "~/shared/global-reconciliation-config";

const record = {
  id: 80002,
  type: "eventQuest",
  name: "Regional record",
  startedAt: 1508212800,
  endedAt: 1509508799,
  warIds: [9001],
};
async function report(
  retrievedAt: string,
  change = {},
  targets = [
    {
      id: "stable-event",
      sourceKey: "atlas:JP:event:80002:projection:NA",
      sourceRegion: "JP",
    },
  ],
) {
  const jp = await loadGlobalEventExport(
    "JP",
    { minimumRecords: 1 },
    { body: JSON.stringify([record]), now: () => new Date(retrievedAt) },
  );
  const na = await loadGlobalEventExport(
    "NA",
    { minimumRecords: 1 },
    {
      body: JSON.stringify([{ ...record, ...change }]),
      now: () => new Date(retrievedAt),
    },
  );
  return buildGlobalEventReport(jp, na, targets, {
    from: new Date("2017-10-01"),
    through: new Date("2017-11-30"),
    databaseInspected: true,
  });
}
describe("Global queue assessments", () => {
  it("does not create a new assessment for retrieval-time changes", async () => {
    const first = globalCandidateRows(await report("2026-10-04"))[0]!;
    const next = globalCandidateRows(await report("2026-10-05"))[0]!;
    expect(next.contentHash).toBe(first.contentHash);
    expect(next.assessmentHash).toBe(first.assessmentHash);
    expect(next.retrievedAt).not.toEqual(first.retrievedAt);
  });
  it("retains revisions and unresolved identity without creating public entries", async () => {
    const first = globalCandidateRows(await report("2026-10-04"))[0]!;
    const changed = globalCandidateRows(
      await report("2026-10-04", { name: "Revised name" }),
    )[0]!;
    const unresolved = globalCandidateRows(
      await report("2026-10-04", {}, []),
    )[0]!;
    expect(changed.contentHash).not.toBe(first.contentHash);
    expect(unresolved.targetEventId).toBeNull();
    expect(unresolved.reasons).toContain("NO_EXISTING_EVENT");
    expect(unresolved.assessmentHash).not.toBe(first.assessmentHash);
    expect(first.snapshot).toMatchObject({
      publicationAllowed: false,
      jpEvidence: { record },
    });
  });
  it("bounds collection ranges and rejects unknown request fields", () => {
    const from = new Date("2026-10-01");
    expect(
      collectGlobalCandidatesSchema.safeParse({
        from,
        through: new Date(
          from.getTime() +
            GLOBAL_SOURCE_LIMITS.maxRangeDays * MILLISECONDS_PER_DAY -
            1,
        ),
      }).success,
    ).toBe(true);
    for (const invalid of [
      { from, through: new Date(from.getTime() - 1) },
      {
        from,
        through: new Date(
          from.getTime() +
            GLOBAL_SOURCE_LIMITS.maxRangeDays * MILLISECONDS_PER_DAY,
        ),
      },
      { from, through: from, sourceUrl: "https://evil.example" },
    ])
      expect(collectGlobalCandidatesSchema.safeParse(invalid).success).toBe(
        false,
      );
  });
  it("bounds pagination and keeps query choices explicit", () => {
    expect(globalCandidateQueueSchema.parse({})).toEqual({
      page: 0,
      view: "ALL",
      sort: "NEWEST",
      source: "ALL",
    });
    for (const invalid of [
      { page: -1 },
      { page: GLOBAL_SOURCE_LIMITS.maxPage + 1 },
      { page: 1.5 },
      { view: "PUBLIC" },
      { sort: "SQL" },
    ])
      expect(globalCandidateQueueSchema.safeParse(invalid).success).toBe(false);
  });
});
