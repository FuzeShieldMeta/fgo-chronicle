import { describe, expect, it } from "vitest";

import {
  classifyFandomScheduleEntry,
  compareFandomWithAtlas,
  parseFandomPastEventList,
  parseFandomUpcomingEvents,
  parsePastEventDates,
} from "../../scripts/lib/fandom-event-list.mjs";

describe("Fandom event-list discovery", () => {
  const jpList = `
{{PastEvent
|event=Trinity Metatronius Chapter Release
|image=Trinitymetatroniusbanner.png
|start=April 30
}}
{{PastEvent
|event=Ordeal Call 4 Pre-Release Campaign
|image=Ordeal call 4_cp 03.png
|start=March 30
|end=May 14
}}
{{PastEvent
|event=Grand Duel Saber Summoning Campaign
|start=May 9
|end=May 28
}}`;

  it("classifies a main-story preface as a quest release", () => {
    expect(
      classifyFandomScheduleEntry(
        "Cosmos in the Lostbelt - Final Chapter Preface",
      ),
    ).toEqual({ type: "QUEST_RELEASE", reason: null });
  });

  it("excludes new-player campaigns", () => {
    expect(
      classifyFandomScheduleEntry(
        "Trinity Metatronius Commemoration Start Dash Campaign",
      ),
    ).toEqual({ type: null, reason: "New-player-only campaign" });
  });

  it("discovers campaigns and chapter releases while explicitly excluding banners", () => {
    const entries = parseFandomPastEventList(jpList, 2025);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Trinity Metatronius Chapter Release",
          type: "QUEST_RELEASE",
          startsAt: "2025-04-30T00:00:00.000Z",
          endsAt: "2025-04-30T00:00:00.000Z",
        }),
        expect.objectContaining({
          name: "Ordeal Call 4 Pre-Release Campaign",
          type: "PRE_RELEASE_CAMPAIGN",
          startsAt: "2025-03-30T00:00:00.000Z",
          endsAt: "2025-05-14T00:00:00.000Z",
        }),
        expect.objectContaining({
          name: "Grand Duel Saber Summoning Campaign",
          type: null,
          exclusionReason: "Standalone summoning campaign",
        }),
      ]),
    );
  });

  it("handles date ranges stored in the start field and year rollover", () => {
    expect(parsePastEventDates("December 29 ~ January 3", "", 2024)).toEqual({
      startsAt: "2024-12-29T00:00:00.000Z",
      endsAt: "2025-01-03T00:00:00.000Z",
    });
  });

  it("parses Global month anchors but ignores commented examples", () => {
    const result = parseFandomUpcomingEvents(`
{{EtaEventNA
|event = Trinity Metatronius Chapter Release
|eta = April 2027
}}
<!-- {{EtaEventNA|event=Example|eta=Month 2027}} -->`);
    expect(result).toEqual([
      expect.objectContaining({
        name: "Trinity Metatronius Chapter Release",
        eta: "April 2027",
      }),
    ]);
  });

  it("marks exact Atlas matches and leaves omissions for review", () => {
    const entries = parseFandomPastEventList(jpList, 2025);
    const comparisons = compareFandomWithAtlas(entries, [
      {
        type: "eventQuest",
        name: "Trinity Metatronius Chapter Release",
        startedAt: 1,
        endedAt: 40_000_000,
      },
    ]);
    expect(comparisons.map(({ status }) => status)).toEqual([
      "MATCHED_ATLAS",
      "REVIEW_CANDIDATE",
      "EXCLUDED",
    ]);
  });

  it("classifies download campaigns for coverage review", () => {
    expect(classifyFandomScheduleEntry("31M Downloads Campaign")).toEqual({
      type: "CAMPAIGN",
      reason: null,
    });
  });

  it("treats an unfamiliar future playable activity as a main event", () => {
    expect(classifyFandomScheduleEntry("Moonlit Archive Trial")).toEqual({
      type: "MAIN_EVENT",
      reason: null,
    });
  });

  it("matches an unfamiliar future playable activity without a title exception", () => {
    const [comparison] = compareFandomWithAtlas(
      [
        {
          name: "Moonlit Archive Trial",
          pageTitle: "Moonlit Archive Trial",
          type: "MAIN_EVENT",
          startsAt: "2026-05-01T00:00:00.000Z",
          endsAt: "2026-05-21T00:00:00.000Z",
        },
      ],
      [
        {
          id: 990001,
          type: "eventQuest",
          name: "Moonlit Archive Trial",
          startedAt: Date.parse("2026-05-01T09:00:00.000Z") / 1_000,
          endedAt: Date.parse("2026-05-21T03:59:59.000Z") / 1_000,
        },
      ],
    );

    expect(comparison).toMatchObject({
      status: "MATCHED_ATLAS",
      matchMethod: "EXACT_NAME",
    });
  });

  it("does not mistake a pre-release campaign for its Atlas main event", () => {
    const [comparison] = compareFandomWithAtlas(
      [
        {
          name: "Wings of Lacrimation Pre-Release Campaign",
          pageTitle: "Wings of Lacrimation Pre-Release Campaign",
          type: "PRE_RELEASE_CAMPAIGN",
          startsAt: "2025-05-28T00:00:00.000Z",
        },
      ],
      [
        {
          id: 80540,
          type: "eventQuest",
          name: "Wings of Lacrimation",
          startedAt: Date.parse("2025-06-04T11:00:00.000Z") / 1000,
          endedAt: Date.parse("2025-06-25T03:59:59.000Z") / 1000,
        },
      ],
    );
    expect(comparison?.status).toBe("REVIEW_CANDIDATE");
  });

  it("does not treat an unrelated same-day quest release as coverage", () => {
    const [comparison] = compareFandomWithAtlas(
      [
        {
          name: "Ordeal Call III Permanent Release",
          pageTitle: "Ordeal Call III Permanent Release",
          type: "QUEST_RELEASE",
          startsAt: "2025-02-01T09:00:00.000Z",
        },
      ],
      [
        {
          id: 80518,
          type: "eventQuest",
          name: "Main Interlude BB Presents Celeb Summer Experience",
          startedAt: Date.parse("2025-02-01T09:00:00.000Z") / 1_000,
          endedAt: Date.parse("2029-12-31T15:00:00.000Z") / 1_000,
        },
      ],
    );

    expect(comparison?.status).toBe("REVIEW_CANDIDATE");
  });

  it("matches a translated finite event when its complete date range is unique", () => {
    const [comparison] = compareFandomWithAtlas(
      [
        {
          name: "Translated event name",
          pageTitle: "Translated event name",
          type: "MAIN_EVENT",
          startsAt: "2025-02-01T00:00:00.000Z",
          endsAt: "2025-02-14T00:00:00.000Z",
        },
      ],
      [
        {
          id: 1,
          type: "eventQuest",
          name: "未翻訳イベント",
          startedAt: Date.parse("2025-02-01T09:00:00.000Z") / 1_000,
          endedAt: Date.parse("2025-02-14T03:59:59.000Z") / 1_000,
        },
      ],
    );

    expect(comparison).toMatchObject({
      status: "MATCHED_ATLAS",
      matchMethod: "DATE_RANGE",
    });
  });

  it("matches a translated finite chapter when its complete interval is unique", () => {
    const [comparison] = compareFandomWithAtlas(
      [
        {
          name: "Moonlit Archive Chapter Release",
          pageTitle: "Moonlit Archive Chapter Release",
          type: "QUEST_RELEASE",
          startsAt: "2026-05-01T00:00:00.000Z",
          endsAt: "2026-06-30T00:00:00.000Z",
        },
      ],
      [
        {
          id: 990002,
          type: "eventQuest",
          name: "未翻訳の章",
          originalName: "未翻訳の章",
          startedAt: Date.parse("2026-05-01T09:00:00.000Z") / 1_000,
          endedAt: Date.parse("2026-06-30T03:59:59.000Z") / 1_000,
        },
      ],
    );

    expect(comparison).toMatchObject({
      status: "MATCHED_ATLAS",
      matchMethod: "DATE_RANGE",
    });
  });
});
