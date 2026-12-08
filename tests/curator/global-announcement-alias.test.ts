import { describe, it, expect } from "vitest";
import { verifiedAtlasAlias } from "~/server/services/global-announcement-alias";

const event = {
  id: "projected",
  sourceKey: "atlas:JP:event:80490:projection:NA",
  sourceRegion: "JP",
};
const snapshot = {
  sourceRecordId: 80490,
  identity: "ASSOCIATED",
  reasons: [],
  targetEventId: event.id,
  projectedSourceKey: event.sourceKey,
  globalName: "Faerie Sugoroku Insect Cage Game - To the Ideal One I Seek",
  eventType: "MAIN_EVENT",
  warIds: [123],
  jpEvidence: { record: { id: 80490, warIds: [123] } },
  evidence: {
    sourceKind: "GLOBAL_GAME_DATA",
    sourceRegion: "NA",
    sourceRecordId: "80490",
    url: "https://api.atlasacademy.io/nice/NA/event/80490",
  },
};
const candidate = {
  sourceKind: "GLOBAL_GAME_DATA",
  sourceRecordId: "80490",
  sourceUrl: snapshot.evidence.url,
  targetEventId: event.id,
  reasons: [],
  snapshot,
};
describe("verified Atlas announcement aliases", () => {
  it("accepts an explicit title-only proof without authorising Atlas dates", () => {
    const title = {
      ...snapshot,
      identity: "UNRESOLVED",
      reasons: ["MISSING_WAR_ASSOCIATION"],
      targetEventId: null,
      titleAlias: { scope: "TITLE_ONLY", targetEventId: event.id },
      sourceType: "eventQuest",
      warIds: [],
      embeddedIds: [],
      jpEvidence: {
        url: "https://api.atlasacademy.io/nice/JP/event/80490",
        record: { id: 80490, type: "eventQuest", warIds: [], embeddedIds: [] },
      },
    };
    const row = {
      ...candidate,
      targetEventId: null,
      reasons: title.reasons,
      snapshot: title,
    };
    const target = { ...event, type: "MAIN_EVENT" };
    expect(verifiedAtlasAlias(row, target)).toBe(snapshot.globalName);
    for (const invalid of [
      { ...title, titleAlias: undefined },
      { ...title, titleAlias: { scope: "TITLE_ONLY", targetEventId: "other" } },
      { ...title, reasons: [...title.reasons, "EVENT_TYPE_CONFLICT"] },
      { ...title, warIds: [123] },
      { ...title, embeddedIds: ["shop:123"] },
      { ...title, embeddedIds: undefined },
      {
        ...title,
        jpEvidence: {
          ...title.jpEvidence,
          url: "https://example.test/JP/event/80490",
        },
      },
      {
        ...title,
        jpEvidence: {
          ...title.jpEvidence,
          record: { ...title.jpEvidence.record, type: "fortuneCampaign" },
        },
      },
      {
        ...title,
        jpEvidence: {
          ...title.jpEvidence,
          record: { ...title.jpEvidence.record, warIds: [123] },
        },
      },
    ])
      expect(
        verifiedAtlasAlias({ ...row, snapshot: invalid }, target),
      ).toBeNull();
    expect(verifiedAtlasAlias(row, event)).toBeNull();
    expect(verifiedAtlasAlias(row, { ...target, type: "CAMPAIGN" })).toBeNull();
    expect(
      verifiedAtlasAlias({ ...row, targetEventId: event.id }, target),
    ).toBeNull();
  });
  it("accepts a campaign alias only with shared embedded IDs and source types", () => {
    const campaign = {
      ...snapshot,
      eventType: "CAMPAIGN",
      sourceType: "eventQuest",
      warIds: [],
      embeddedIds: ["shop:80002001"],
      jpEvidence: {
        record: {
          id: 80490,
          type: "eventQuest",
          warIds: [],
          embeddedIds: ["shop:80002001"],
        },
      },
    };
    expect(
      verifiedAtlasAlias(
        { ...candidate, snapshot: campaign },
        { ...event, type: "CAMPAIGN" },
      ),
    ).toBe(snapshot.globalName);
    for (const invalid of [
      { ...campaign, embeddedIds: [] },
      { ...campaign, embeddedIds: ["shop:999"] },
      { ...campaign, embeddedIds: ["shop:80002001", "shop:80002001"] },
      { ...campaign, sourceType: "fortuneCampaign" },
      { ...campaign, warIds: [123] },
    ])
      expect(
        verifiedAtlasAlias({ ...candidate, snapshot: invalid }, event),
      ).toBeNull();
    expect(
      verifiedAtlasAlias(
        { ...candidate, snapshot: campaign },
        { ...event, type: "MAIN_EVENT" },
      ),
    ).toBeNull();
  });
  it("links the NA English name through the shared ID", () =>
    expect(verifiedAtlasAlias(candidate, event)).toBe(snapshot.globalName));
  it("does not use a name-only database match", () =>
    expect(
      verifiedAtlasAlias(candidate, {
        ...event,
        sourceKey: "fandom:translated-title",
      }),
    ).toBeNull());
  it("rejects identity warnings", () =>
    expect(
      verifiedAtlasAlias(
        { ...candidate, reasons: ["WAR_ASSOCIATION_CONFLICT"] },
        event,
      ),
    ).toBeNull());
  it("rejects a different JP identity", () =>
    expect(
      verifiedAtlasAlias(
        {
          ...candidate,
          snapshot: {
            ...snapshot,
            jpEvidence: { record: { id: 999, warIds: [123] } },
          },
        },
        event,
      ),
    ).toBeNull());
  it("rejects conflicting war associations", () =>
    expect(
      verifiedAtlasAlias(
        { ...candidate, snapshot: { ...snapshot, warIds: [124] } },
        event,
      ),
    ).toBeNull());
  it("rejects duplicate war associations", () =>
    expect(
      verifiedAtlasAlias(
        { ...candidate, snapshot: { ...snapshot, warIds: [123, 123] } },
        event,
      ),
    ).toBeNull());
  it("rejects an unexpected source URL", () =>
    expect(
      verifiedAtlasAlias(
        { ...candidate, sourceUrl: "https://example.test/event/80490" },
        event,
      ),
    ).toBeNull());
  it("rejects an unassociated target", () =>
    expect(
      verifiedAtlasAlias({ ...candidate, targetEventId: null }, event),
    ).toBeNull());
});
