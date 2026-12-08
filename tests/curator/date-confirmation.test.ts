import { describe, expect, it } from "vitest";
import {
  dateEvidenceSchema,
  describeDateConfirmation,
} from "~/server/services/date-confirmation";

const start = new Date("2026-10-01T04:00:00Z");
const end = new Date("2026-10-15T03:59:59Z");
const event = {
  startsAt: start,
  endsAt: end,
  startsAtPrecision: "EXACT" as const,
  endsAtPrecision: "EXACT" as const,
};
const evidence = {
  id: "e1",
  sourceKind: "GLOBAL_GAME_DATA",
  sourceRegion: "NA",
  sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80002",
  sourceRecordId: "80002",
  retrievedAt: new Date("2026-10-04"),
  contentHash: `sha256:${"a".repeat(64)}`,
  confirmedStartsAt: start,
  confirmedStartPrecision: "EXACT" as const,
  confirmedEndsAt: end,
  confirmedEndPrecision: "EXACT" as const,
  createdAt: new Date("2026-10-04"),
};

describe("date confirmation boundaries", () => {
  it("requires confirmation for every non-null boundary", () => {
    expect(describeDateConfirmation(event, [])).toEqual({
      startsAt: "PROJECTED",
      endsAt: "PROJECTED",
      status: "PROJECTED",
    });
    expect(describeDateConfirmation(event, [evidence])).toEqual({
      startsAt: "OFFICIAL",
      endsAt: "OFFICIAL",
      status: "OFFICIAL",
    });
    expect(
      describeDateConfirmation(event, [
        { ...evidence, confirmedEndsAt: null, confirmedEndPrecision: null },
      ]),
    ).toEqual({
      startsAt: "OFFICIAL",
      endsAt: "PROJECTED",
      status: "PROJECTED",
    });
    expect(
      describeDateConfirmation(
        { ...event, endsAt: null, endsAtPrecision: null },
        [evidence],
      ),
    ).toEqual({ startsAt: "OFFICIAL", endsAt: null, status: "OFFICIAL" });
  });
  it("classifies date corrections, but not name-only edits, as curated", () => {
    expect(
      describeDateConfirmation(
        { ...event, curation: { active: true, ownedFields: ["name"] } },
        [evidence],
      ).status,
    ).toBe("OFFICIAL");
    expect(
      describeDateConfirmation(
        { ...event, curation: { active: true, ownedFields: ["startsAt"] } },
        [evidence],
      ),
    ).toEqual({ startsAt: "CURATED", endsAt: "OFFICIAL", status: "CURATED" });
    expect(
      describeDateConfirmation({ ...event, curation: { active: true } }, [
        evidence,
      ]).status,
    ).toBe("CURATED");
    expect(
      describeDateConfirmation({ ...event, curation: { active: false } }, [
        evidence,
      ]).status,
    ).toBe("OFFICIAL");
    expect(
      describeDateConfirmation(
        {
          ...event,
          endsAt: null,
          endsAtPrecision: null,
          curation: { active: true, ownedFields: ["endsAt"] },
        },
        [evidence],
      ).status,
    ).toBe("CURATED");
  });
  it("uses the latest evidence for each boundary rather than a matching historical date", () => {
    const revision = {
      ...evidence,
      id: "e2",
      createdAt: new Date("2026-10-05"),
      confirmedStartsAt: new Date("2026-10-02"),
      confirmedEndsAt: null,
      confirmedEndPrecision: null,
    };
    expect(describeDateConfirmation(event, [evidence, revision])).toEqual({
      startsAt: "PROJECTED",
      endsAt: "OFFICIAL",
      status: "PROJECTED",
    });
    expect(
      describeDateConfirmation(
        { ...event, startsAt: revision.confirmedStartsAt },
        [revision, evidence],
      ).status,
    ).toBe("OFFICIAL");
  });
  it("requires qualifying Global evidence and matching precision", () => {
    for (const invalid of [
      { sourceKind: "WIKI_ESTIMATE" },
      { sourceRegion: "JP" },
      { confirmedStartPrecision: "DATE_ONLY" as const },
    ]) {
      expect(
        describeDateConfirmation(event, [{ ...evidence, ...invalid }]).startsAt,
      ).toBe("PROJECTED");
    }
    expect(
      describeDateConfirmation(event, [
        { ...evidence, sourceKind: "PUBLISHER_ANNOUNCEMENT" },
      ]).status,
    ).toBe("OFFICIAL");
  });
  it("validates boundaries, precision, fingerprints and source metadata", () => {
    const { id: _id, createdAt: _createdAt, ...valid } = evidence;
    void _id;
    void _createdAt;
    expect(dateEvidenceSchema.safeParse(valid).success).toBe(true);
    for (const invalid of [
      {
        confirmedStartsAt: null,
        confirmedEndsAt: null,
        confirmedStartPrecision: null,
        confirmedEndPrecision: null,
      },
      { confirmedStartPrecision: null },
      { confirmedStartsAt: null },
      { confirmedEndsAt: new Date("2026-09-01") },
      { contentHash: "invalid" },
      { sourceRegion: "JP" },
      { sourceKind: "WIKI_ESTIMATE" },
      { sourceUrl: "http://api.atlasacademy.io" },
      { sourceUrl: "https://user:pass@api.atlasacademy.io" },
      { sourceUrl: "not a URL" },
      { sourceRecordId: "" },
      { retrievedAt: new Date("invalid") },
    ])
      expect(
        dateEvidenceSchema.safeParse({ ...valid, ...invalid }).success,
      ).toBe(false);
  });
});
