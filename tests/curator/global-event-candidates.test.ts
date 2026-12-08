import { describe, expect, it, vi } from "vitest";
import {
  buildGlobalEventReport,
  loadGlobalEventExport,
  reportGlobalEvents,
} from "../../scripts/lib/global-event-candidates.mjs";

// Event 80002 / war 9001 is present in both regional Atlas exports.
const jpEvent = {
  id: 80002,
  type: "eventQuest",
  name: "The Adventure of Singing Pumpkin Castle - Mad Party 2015",
  startedAt: 1445400000,
  endedAt: 1446652799,
  warIds: [9001],
};
const naEvent = {
  id: 80002,
  type: "eventQuest",
  name: "The Adventure of Singing Pumpkin Castle - Mad Party 2017",
  startedAt: 1508212800,
  endedAt: 1509508799,
  warIds: [9001],
};
const range = {
  from: new Date("2017-10-01"),
  through: new Date("2017-11-30"),
  databaseInspected: true,
};
const target = {
  id: "stable-event",
  sourceKey: "atlas:JP:event:80002:projection:NA",
  sourceRegion: "JP",
  curation: null,
};
async function sources(
  jp: Array<Record<string, unknown>> = [jpEvent],
  na: Array<Record<string, unknown>> = [naEvent],
) {
  return Promise.all([
    loadGlobalEventExport(
      "JP",
      { minimumRecords: 1 },
      { body: JSON.stringify(jp), now: () => new Date("2026-10-04") },
    ),
    loadGlobalEventExport(
      "NA",
      { minimumRecords: 1 },
      { body: JSON.stringify(na), now: () => new Date("2026-10-04") },
    ),
  ]);
}
describe("Global event source collection", () => {
  it("keeps empty-record title proofs separate from date and reward identity", async () => {
    const [jp, na] = await sources(
      [{ ...jpEvent, warIds: [] }],
      [{ ...naEvent, warIds: [] }],
    );
    const typedTarget = { ...target, type: "MAIN_EVENT" };
    expect(
      buildGlobalEventReport(jp, na, [typedTarget], range).candidates[0],
    ).toMatchObject({
      identity: "UNRESOLVED",
      reasons: ["MISSING_WAR_ASSOCIATION"],
      targetEventId: null,
      publicationAllowed: false,
      titleAlias: { scope: "TITLE_ONLY", targetEventId: target.id },
    });
    for (const targets of [
      [],
      [typedTarget, typedTarget],
      [{ ...typedTarget, type: "CAMPAIGN" }],
      [{ ...typedTarget, sourceRegion: "MANUAL" }],
    ]) {
      expect(
        buildGlobalEventReport(jp, na, targets, range).candidates[0]!
          .titleAlias,
      ).toBeNull();
    }
    expect(
      buildGlobalEventReport(jp, na, [typedTarget], {
        ...range,
        databaseInspected: false,
      }).candidates[0]!.titleAlias,
    ).toBeNull();
    const [associatedJp] = await sources();
    expect(
      buildGlobalEventReport(associatedJp, na, [typedTarget], range)
        .candidates[0]!.titleAlias,
    ).toBeNull();
    for (const field of [
      "campaignQuests",
      "questReleaseOverwrites",
      "warBoards",
      "missionGroups",
    ]) {
      for (const region of ["JP", "NA"]) {
        const [linkedJp, linkedNa] = await sources(
          [
            {
              ...jpEvent,
              warIds: [],
              ...(region === "JP" ? { [field]: [{ id: 123 }] } : {}),
            },
          ],
          [
            {
              ...naEvent,
              warIds: [],
              ...(region === "NA" ? { [field]: [{ id: 123 }] } : {}),
            },
          ],
        );
        expect(
          buildGlobalEventReport(linkedJp, linkedNa, [typedTarget], range)
            .candidates[0]!.titleAlias,
        ).toBeNull();
      }
    }
  });
  it("links renumbered campaigns through shared event and shop IDs without wars", async () => {
    const shop = [
      {
        id: 80002001,
        name: "Selector",
        purchaseType: "item",
        targetIds: [],
        setNum: 1,
        limitNum: 1,
        gifts: [],
      },
    ];
    const [jp, na] = await sources(
      [{ ...jpEvent, name: "30 Million Downloads Campaign", warIds: [], shop }],
      [{ ...naEvent, name: "25 Million Downloads Campaign", warIds: [], shop }],
    );
    const candidate = buildGlobalEventReport(jp, na, [target], range)
      .candidates[0]!;
    expect(candidate).toMatchObject({
      identity: "ASSOCIATED",
      reasons: [],
      targetEventId: target.id,
      eventType: "CAMPAIGN",
      embeddedIds: ["shop:80002001"],
      jpEvidence: { record: { embeddedIds: ["shop:80002001"] } },
    });
  });
  it("does not treat matching campaign rewards as a shared identity", async () => {
    const gift = [
      { groupId: 1, point: 1, gifts: [{ type: "item", objectId: 2, num: 30 }] },
    ];
    const [jp, na] = await sources(
      [
        {
          ...jpEvent,
          name: "30 Million Downloads Campaign",
          warIds: [],
          rewards: gift,
        },
      ],
      [
        {
          ...naEvent,
          name: "25 Million Downloads Campaign",
          warIds: [],
          rewards: gift,
        },
      ],
    );
    expect(
      buildGlobalEventReport(jp, na, [target], range).candidates[0],
    ).toMatchObject({
      identity: "UNRESOLVED",
      reasons: ["MISSING_WAR_ASSOCIATION"],
    });
  });
  it("retains source identities, exact unprojected dates and stable existing IDs", async () => {
    const [jp, na] = await sources();
    const report = buildGlobalEventReport(jp, na, [target], range);
    expect(report.summary).toMatchObject({ associated: 1, resolvedTargets: 1 });
    const candidate = report.candidates[0]!;
    expect(candidate).toMatchObject({
      identity: "ASSOCIATED",
      targetEventId: target.id,
      startsAt: new Date(naEvent.startedAt * 1000).toISOString(),
      endsAt: new Date(naEvent.endedAt * 1000).toISOString(),
      publicationAllowed: false,
      reasons: [],
    });
    expect(candidate.evidence).toMatchObject({
      sourceRegion: "NA",
      sourceRecordId: "80002",
      retrievedAt: "2026-10-04T00:00:00.000Z",
    });
    expect(candidate.evidence.contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(candidate.jpEvidence!.url).toContain("nice/JP/event/80002");
    expect(report.sources.map((source) => source.region)).toEqual(["JP", "NA"]);
  });
  it("does not match records by translated title", async () => {
    const [jp, na] = await sources(
      [jpEvent],
      [{ ...naEvent, id: 999999, name: jpEvent.name }],
    );
    const candidate = buildGlobalEventReport(jp, na, [target], range)
      .candidates[0]!;
    expect(candidate).toMatchObject({
      identity: "UNRESOLVED",
      targetEventId: null,
    });
    expect(candidate.reasons).toContain("NO_JP_IDENTITY");
  });
  it.each([
    [{ ...naEvent, type: "fortuneCampaign" }, "EVENT_TYPE_CONFLICT"],
    [{ ...naEvent, warIds: [] }, "MISSING_WAR_ASSOCIATION"],
    [{ ...naEvent, warIds: [9002] }, "WAR_ASSOCIATION_CONFLICT"],
    [{ ...naEvent, warIds: [9001, 9001] }, "DUPLICATE_WAR_ASSOCIATION"],
    [{ ...naEvent, type: "unsupported" }, "UNSUPPORTED_EVENT_TYPE"],
  ])(
    "reports unsafe identity evidence without resolving a target",
    async (event, reason) => {
      const [jp, na] = await sources([jpEvent], [event]);
      const candidate = buildGlobalEventReport(jp, na, [target], range)
        .candidates[0]!;
      expect(candidate).toMatchObject({
        targetEventId: null,
        publicationAllowed: false,
      });
      expect(candidate.reasons).toContain(reason);
    },
  );
  it("rejects duplicate IDs and invalid or truncated exports", async () => {
    for (const region of ["JP", "NA"] as const) {
      await expect(
        loadGlobalEventExport(
          region,
          { minimumRecords: 1 },
          { body: JSON.stringify([jpEvent, jpEvent]) },
        ),
      ).rejects.toThrow(/duplicate event id/i);
    }
    await expect(
      loadGlobalEventExport(
        "NA",
        { minimumRecords: 2 },
        { body: JSON.stringify([naEvent]) },
      ),
    ).rejects.toThrow(/safety minimum/);
    await expect(
      loadGlobalEventExport("NA", { minimumRecords: 1 }, { body: "invalid" }),
    ).rejects.toThrow(/invalid JSON/);
    await expect(
      loadGlobalEventExport(
        "NA",
        { minimumRecords: 1 },
        {
          body: JSON.stringify([
            { ...naEvent, endedAt: naEvent.startedAt - 1 },
          ]),
        },
      ),
    ).rejects.toThrow();
  });
  it("reports missing or conflicting database identities without creating records", async () => {
    const [jp, na] = await sources();
    for (const [targets, reason] of [
      [[], "NO_EXISTING_EVENT"],
      [[target, target], "AMBIGUOUS_EXISTING_EVENT"],
      [[{ ...target, sourceRegion: "MANUAL" }], "EXISTING_ORIGIN_CONFLICT"],
    ] as const) {
      expect(
        buildGlobalEventReport(jp, na, [...targets], range).candidates[0],
      ).toMatchObject({ targetEventId: null, reasons: [reason] });
    }
  });
  it("quarantines invalid date ranges visibly without accepting malformed or duplicate records", async () => {
    const invalid = { ...naEvent, id: 80003, endedAt: naEvent.startedAt - 1 };
    const exportData = await loadGlobalEventExport(
      "NA",
      { minimumRecords: 1 },
      { body: JSON.stringify([naEvent, invalid]) },
    );
    expect(exportData.events.map((event) => event.id)).toEqual([naEvent.id]);
    expect(exportData.sourceIssues).toMatchObject([
      {
        sourceRecordId: invalid.id,
        code: "INVALID_DATE_RANGE",
        publicationAllowed: false,
      },
    ]);
    const [jp] = await sources();
    const report = buildGlobalEventReport(jp, exportData, [target], range);
    expect(report.sources[1]!.recordCount).toBe(2);
    expect(report.summary.sourceIssues).toBe(1);
    await expect(
      loadGlobalEventExport(
        "NA",
        { minimumRecords: 1 },
        { body: JSON.stringify([naEvent, { ...invalid, id: naEvent.id }]) },
      ),
    ).rejects.toThrow(/Duplicate Atlas/);
    await expect(
      loadGlobalEventExport(
        "NA",
        { minimumRecords: 1 },
        { body: JSON.stringify([naEvent, { ...invalid, name: null }]) },
      ),
    ).rejects.toThrow();
  });
  it("requires conflict review for active snapshot corrections and omits private values", async () => {
    const [jp, na] = await sources();
    const result = buildGlobalEventReport(
      jp,
      na,
      [
        {
          ...target,
          curation: {
            active: true,
            revision: 4,
            actorId: "private",
            name: "manual",
          },
        },
      ],
      range,
    );
    expect(result.candidates[0]!.activeCorrection).toEqual({
      revision: 4,
      fieldsRequireConflictReview: true,
    });
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("filters by actual Global date intervals and validates the report window", async () => {
    const [jp, na] = await sources();
    expect(
      buildGlobalEventReport(jp, na, [target], {
        ...range,
        from: new Date("2018-01-01"),
        through: new Date("2018-02-01"),
      }).candidates,
    ).toEqual([]);
    expect(() =>
      buildGlobalEventReport(jp, na, [], {
        ...range,
        from: range.through,
        through: range.from,
      }),
    ).toThrow();
  });
  it("is stable across repeat collection except for retrieval metadata", async () => {
    const [jp, na] = await sources();
    const first = buildGlobalEventReport(jp, na, [target], range);
    const next = buildGlobalEventReport(
      jp,
      { ...na, retrievedAt: "2026-10-05T00:00:00.000Z" },
      [target],
      range,
    );
    expect(next.candidates[0]!.evidence.contentHash).toBe(
      first.candidates[0]!.evidence.contentHash,
    );
    expect(next.sources[1]!.contentHash).toBe(first.sources[1]!.contentHash);
  });
  it("keeps embedded rewards separate from undiscovered quest coverage", async () => {
    const withReward = {
      ...naEvent,
      rewards: [
        {
          id: 1,
          groupId: 1,
          point: 10,
          gifts: [{ id: 1, type: "item", objectId: 7999, num: 1 }],
        },
      ],
    };
    const [jp, na] = await sources([jpEvent], [withReward]);
    expect(
      buildGlobalEventReport(jp, na, [target], range).candidates[0],
    ).toMatchObject({
      embeddedRewardTotals: { HOLY_GRAIL: 1 },
      questRewardsInspected: false,
      publicationAllowed: false,
    });
  });
  it("only reads public schedule identity and correction revision columns from the database", async () => {
    const [jp, na] = await sources();
    const findMany = vi.fn(async (_args: unknown) => [target]);
    const forbidden = vi.fn(() => {
      throw new Error("Unexpected database access");
    });
    const database = {
      event: { findMany, create: forbidden, update: forbidden },
      plannerState: { findMany: forbidden },
      user: { findMany: forbidden },
    };
    const report = await reportGlobalEvents(database, range, {
      loadSource: async (region: string) => (region === "JP" ? jp : na),
    });
    expect(report.summary.resolvedTargets).toBe(1);
    expect(findMany).toHaveBeenCalledOnce();
    expect(findMany.mock.calls[0]![0]).toMatchObject({
      select: {
        id: true,
        sourceKey: true,
        sourceRegion: true,
        curation: { select: { active: true, revision: true } },
      },
    });
    expect(forbidden).not.toHaveBeenCalled();
  });
  it("can assess public exports without any database connection", async () => {
    const [jp, na] = await sources();
    const report = await reportGlobalEvents(null, range, {
      loadSource: async (region: string) => (region === "JP" ? jp : na),
    });
    expect(report.databaseInspected).toBe(false);
    expect(report.summary.associated).toBe(1);
    expect(report.summary.resolvedTargets).toBe(0);
  });
});
