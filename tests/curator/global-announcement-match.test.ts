import { describe, expect, it } from "vitest";
import {
  assessAnnouncementArticle,
  matchAnnouncementEvent,
  normaliseAnnouncementName,
  type AnnouncementMatchEvent,
} from "~/server/services/global-announcement-match";
import { announcementCandidateRows } from "~/server/services/global-announcement-collection";
import type { AnnouncementPeriod } from "~/server/services/global-announcement-parser";
import { MILLISECONDS_PER_DAY } from "~/shared/global-reconciliation-config";

const period: AnnouncementPeriod = {
  sourceRecordId: "/2026/test/:period:0",
  kind: "EVENT",
  context: "Event Period",
  rawPeriod: "",
  startsAt: "2026-10-05T00:00:00.000Z",
  endsAt: "2026-10-20T00:00:00.000Z",
  startTimezone: "UTC",
  endTimezone: "UTC",
  issues: [],
  publicationAllowed: false,
};
const name = "Crystal Tower Festival";
function event(
  days: number,
  id = "event",
  title = name,
): AnnouncementMatchEvent {
  const date = new Date(
    new Date(period.startsAt!).getTime() + days * MILLISECONDS_PER_DAY,
  );
  return {
    id,
    type: "MAIN_EVENT",
    names: [title],
    startsAt: date,
    projectedStartsAt: date,
  };
}
describe("announcement event matching", () => {
  it("uses the explicit subject instead of an article title or prerequisite", () => {
    const release = {
      ...period,
      kind: "QUEST" as const,
      subjectName: "Golden Mountain Chapter IV",
      context: "Requires Crystal Tower Chapter III",
    };
    const targets = [
      event(0, "three", "Crystal Tower Chapter III"),
      event(0, "four", "Golden Mountain Chapter IV"),
    ];
    expect(
      matchAnnouncementEvent(release, "Crystal Tower Chapter III", targets)
        .targetEventId,
    ).toBe("four");
    expect(
      matchAnnouncementEvent(
        release,
        "Crystal Tower Chapter III",
        targets.slice(0, 1),
      ).targetEventId,
    ).toBeNull();
  });
  it("normalises million notation without renumbering the campaign", () => {
    const campaign = {
      ...event(0, "downloads", "25 Million Downloads Campaign"),
      type: "CAMPAIGN" as const,
    };
    expect(
      matchAnnouncementEvent(
        { ...period, kind: "CAMPAIGN" },
        "25M Downloads Campaign",
        [campaign],
      ).targetEventId,
    ).toBe("downloads");
    expect(
      matchAnnouncementEvent(
        { ...period, kind: "CAMPAIGN" },
        "30M Downloads Campaign",
        [campaign],
      ).targetEventId,
    ).toBeNull();
  });
  it("does not use an article-wide title for a campaign subsection", () => {
    const section = {
      ...period,
      kind: "CAMPAIGN" as const,
      articleNameAllowed: false,
    };
    expect(
      matchAnnouncementEvent(section, name, [{ ...event(0), type: "CAMPAIGN" }])
        .targetEventId,
    ).toBeNull();
    expect(
      matchAnnouncementEvent(
        { ...section, context: name + " Campaign Period" },
        "Other article",
        [{ ...event(0), type: "CAMPAIGN" }],
      ).targetEventId,
    ).toBe("event");
  });
  it.each(["CAMPAIGN", "PRE_RELEASE_CAMPAIGN"] as const)(
    "matches a campaign period to %s",
    (type) => {
      expect(
        matchAnnouncementEvent({ ...period, kind: "CAMPAIGN" }, name, [
          { ...event(0), type },
        ]).targetEventId,
      ).toBe("event");
      expect(
        matchAnnouncementEvent({ ...period, kind: "CAMPAIGN" }, name, [
          event(0),
        ]).targetEventId,
      ).toBeNull();
    },
  );
  it.each(["QUEST_RELEASE", "MAIN_EVENT"] as const)(
    "matches quest availability to %s",
    (type) => {
      expect(
        matchAnnouncementEvent({ ...period, kind: "QUEST" }, name, [
          { ...event(0), type },
        ]).targetEventId,
      ).toBe("event");
      expect(
        matchAnnouncementEvent({ ...period, kind: "QUEST" }, name, [
          { ...event(0), type: "CAMPAIGN" },
        ]).targetEventId,
      ).toBeNull();
    },
  );
  it("accepts an explicit quest release without inventing an end", () => {
    const release = {
      ...period,
      kind: "QUEST" as const,
      endsAt: null,
      endTimezone: null,
    };
    expect(
      matchAnnouncementEvent(release, name, [
        { ...event(0), type: "QUEST_RELEASE" },
      ]).targetEventId,
    ).toBe("event");
    expect(
      matchAnnouncementEvent({ ...release, kind: "EVENT" }, name, [event(0)])
        .targetEventId,
    ).toBeNull();
  });
  it.each([
    [0, 30],
    [30, 30],
    [31, 60],
    [60, 60],
    [61, 90],
    [90, 90],
    [-31, 60],
    [-90, 90],
  ])("matches offset %s at window %s", (days, windowDays) => {
    expect(matchAnnouncementEvent(period, name, [event(days)])).toMatchObject({
      targetEventId: "event",
      windowDays,
      reason: "UNIQUE_EVENT_MATCH",
      publicationAllowed: false,
    });
  });
  it("does not match outside the last window", () => {
    expect(matchAnnouncementEvent(period, name, [event(91)])).toMatchObject({
      targetEventId: null,
      reason: "NO_EVENT_MATCH",
    });
  });
  it("matches a verified Atlas title beyond 90 days without widening name-only matching", () => {
    const verified = { ...event(168), verifiedAtlasName: name };
    expect(matchAnnouncementEvent(period, name, [verified])).toMatchObject({
      targetEventId: "event",
      windowDays: null,
      reason: "UNIQUE_EVENT_MATCH",
    });
    expect(
      matchAnnouncementEvent(period, "Unrelated Article", [verified])
        .targetEventId,
    ).toBeNull();
    expect(
      matchAnnouncementEvent(period, name, [
        { ...verified, verifiedAtlasName: "Other Event Title" },
      ]).targetEventId,
    ).toBeNull();
  });
  it("does not resolve ambiguous verified identities by their projected dates", () => {
    expect(
      matchAnnouncementEvent(period, name, [
        { ...event(0, "near"), verifiedAtlasName: name },
        { ...event(168, "far"), verifiedAtlasName: name },
      ]),
    ).toMatchObject({ targetEventId: null, reason: "AMBIGUOUS_EVENT_MATCH" });
  });
  it("keeps type, rerun and section checks for verified titles", () => {
    const verified = { ...event(168), verifiedAtlasName: name };
    for (const input of [
      { ...period, kind: "CAMPAIGN" as const },
      { ...period, subjectName: "Other Event Title" },
      { ...period, articleNameAllowed: false },
      { ...period, startTimezone: null },
    ])
      expect(
        matchAnnouncementEvent(input, name, [verified]).targetEventId,
      ).toBeNull();
    expect(
      matchAnnouncementEvent(period, "Revival: " + name, [verified])
        .targetEventId,
    ).toBeNull();
  });
  it("does not expand after ambiguity", () => {
    expect(
      matchAnnouncementEvent(period, name, [
        event(1, "one"),
        event(2, "two"),
        event(70, "three"),
      ]),
    ).toMatchObject({
      targetEventId: null,
      windowDays: 30,
      candidateIds: ["one", "two"],
      reason: "AMBIGUOUS_EVENT_MATCH",
    });
  });
  it("expands when nearby unrelated records do not pass identity checks", () => {
    expect(
      matchAnnouncementEvent(period, name, [
        event(1, "other", "Golden Mountain Celebration"),
        event(80),
      ]),
    ).toMatchObject({ targetEventId: "event", windowDays: 90 });
  });
  it("checks projection dates when a curator moved the effective date", () => {
    const candidate = { ...event(300), projectedStartsAt: event(10).startsAt };
    expect(
      matchAnnouncementEvent(period, name, [candidate]).targetEventId,
    ).toBe("event");
  });
  it("requires names and compatible types, not just nearby dates", () => {
    expect(
      matchAnnouncementEvent(period, "Unrelated News", [event(0)])
        .targetEventId,
    ).toBeNull();
    expect(
      matchAnnouncementEvent(period, name, [
        { ...event(0), type: "EVENT_SHOP" },
      ]).targetEventId,
    ).toBeNull();
  });
  it.each(["SHOP", "SUMMON", "MAINTENANCE", "OTHER"] as const)(
    "never uses a %s period as an event anchor",
    (kind) => {
      expect(
        matchAnnouncementEvent({ ...period, kind }, name, [event(0)]).reason,
      ).toBe("UNSUPPORTED_EVENT_PERIOD");
    },
  );
  it("rejects parser issues, missing zones and reversed dates", () => {
    for (const input of [
      { ...period, issues: ["UNSUPPORTED_TIMEZONE"] },
      { ...period, startTimezone: null },
      { ...period, endsAt: "2026-01-01T00:00:00.000Z" },
    ])
      expect(
        matchAnnouncementEvent(input, name, [event(0)]).targetEventId,
      ).toBeNull();
  });
  it("normalises punctuation and case without removing numbers", () => {
    expect(normaliseAnnouncementName("Crystal: Tower — Festival 2")).toBe(
      "crystal tower festival 2",
    );
    expect(
      matchAnnouncementEvent(period, "Now Open! CRYSTAL: TOWER—FESTIVAL!", [
        event(0),
      ]).targetEventId,
    ).toBe("event");
  });
  it("does not confuse a base title with a rerun or numbered installment", () => {
    for (const title of [
      "Rerun: " + name,
      name + " 2",
      name + " II",
      name + " Part 2",
      name + " Chapter III",
      name + " 2nd",
    ])
      expect(
        matchAnnouncementEvent(period, title, [event(0)]).targetEventId,
      ).toBeNull();
  });
  it("matches an explicit rerun only to its rerun record", () => {
    expect(
      matchAnnouncementEvent(period, "Rerun: " + name, [
        event(0, "original"),
        event(1, "rerun", "Rerun: " + name),
      ]),
    ).toMatchObject({ targetEventId: "rerun" });
  });
  it("does not accept partial words or generic short labels", () => {
    expect(
      matchAnnouncementEvent(period, name + "s", [event(0)]).targetEventId,
    ).toBeNull();
    expect(
      matchAnnouncementEvent(period, "Event Period", [
        event(0, "generic", "Event"),
      ]).targetEventId,
    ).toBeNull();
  });
  it("blocks conflicting event periods for the same target", () => {
    const results = assessAnnouncementArticle(
      {
        name,
        periods: [period, { ...period, endsAt: "2026-10-25T00:00:00.000Z" }],
      },
      [event(0)],
    );
    expect(
      results.every(
        (result) =>
          result.reason === "CONFLICTING_EVENT_PERIODS" &&
          result.targetEventId === null,
      ),
    ).toBe(true);
  });
  it("stores matching privately without enabling publication or assigning a public target", () => {
    const rows = announcementCandidateRows(
      {
        articles: [
          {
            sourceKind: "PUBLISHER_ANNOUNCEMENT",
            sourceUrl: "https://webview.fate-go.us/2026/test/",
            sourceRecordId: "/2026/test/",
            name,
            retrievedAt: "2026-10-01T00:00:00.000Z",
            contentHash: "sha256:" + "a".repeat(64),
            periods: [period],
            issues: [],
            unsupportedDateContexts: [],
            publicationAllowed: false,
          },
        ],
        coverageLimited: false,
        publicationAllowed: false,
      },
      [event(80)],
    );
    expect(rows[0]!.targetEventId).toBeNull();
    expect(rows[0]!.reasons).toContain("ANNOUNCEMENT_REQUIRES_REVIEW");
    expect(rows[0]!.snapshot).toMatchObject({
      matching: {
        targetEventId: "event",
        windowDays: 90,
        publicationAllowed: false,
      },
    });
  });
});
