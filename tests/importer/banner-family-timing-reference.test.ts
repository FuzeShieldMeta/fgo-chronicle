import { describe, expect, it } from "vitest";
import {
  bannerAnchorSourceFactsHash,
  bannerWindowFromEventStart,
} from "~/server/services/banner-family-timing-reference";
const source = {
  sourceStartsAt: new Date("2024-12-24T09:00:00Z"),
  sourceEndsAt: new Date("2024-12-30T14:59:00Z"),
};
const anchor = {
  jpResetDay: new Date("2024-12-25T00:00:00Z"),
  naResetDay: new Date("2026-12-25T00:00:00Z"),
  referenceStartsAt: new Date("2026-12-25T04:00:00Z"),
};
const sourceAnchor = new Date("2024-12-25T09:00:00Z");
const target = new Date("2027-01-05T04:00:00Z");
describe("reviewed family source reference", () => {
  it("preserves an early pickup and its independent duration across a year boundary", () => {
    const next = bannerWindowFromEventStart(
      source,
      anchor,
      sourceAnchor,
      target,
    )!;
    expect(next.startsAt.toISOString()).toBe("2027-01-04T04:00:00.000Z");
    expect(next.endsAt!.toISOString()).toBe("2027-01-11T03:59:00.000Z");
  });
  it("keeps open-ended availability open-ended", () => {
    expect(
      bannerWindowFromEventStart(
        { ...source, sourceEndsAt: null },
        anchor,
        sourceAnchor,
        target,
      )!.endsAt,
    ).toBeNull();
  });
  it("holds reversed, invalid and unsupported source clocks", () => {
    expect(
      bannerWindowFromEventStart(
        { ...source, sourceEndsAt: new Date("2024-12-23T04:00:00Z") },
        anchor,
        sourceAnchor,
        target,
      ),
    ).toBeNull();
    expect(
      bannerWindowFromEventStart(
        { ...source, sourceStartsAt: new Date(NaN) },
        anchor,
        sourceAnchor,
        target,
      ),
    ).toBeNull();
    expect(
      bannerWindowFromEventStart(
        { ...source, sourceStartsAt: new Date("2024-12-24T09:00:01Z") },
        anchor,
        sourceAnchor,
        target,
      ),
    ).toBeNull();
    expect(
      bannerWindowFromEventStart(source, anchor, sourceAnchor, new Date(NaN)),
    ).toBeNull();
  });
  it("checks source identity without coupling to mutable Global dates or export changes", () => {
    const event = {
      id: "event",
      familyId: "family",
      sourceKey: "atlas:JP:1",
      type: "MAIN_EVENT",
      sourceRegion: "JP",
      sourceUrl: "https://example.org/event",
      sourceStartsAt: sourceAnchor,
      sourceStartsAtPrecision: "EXACT",
      startsAt: target,
      sourceContentHash: "export-v1",
    };
    const hash = bannerAnchorSourceFactsHash(event);
    const movedEvent = {
      ...event,
      startsAt: new Date("2027-01-06T04:00:00Z"),
      sourceContentHash: "export-v2",
    };
    expect(bannerAnchorSourceFactsHash(movedEvent)).toBe(hash);
    for (const change of [
      { type: "CAMPAIGN" },
      { familyId: "other" },
      { sourceKey: "other" },
      { sourceUrl: "https://example.org/other" },
      { sourceStartsAt: new Date("2024-12-26T09:00:00Z") },
      { sourceStartsAtPrecision: "DATE_ONLY" },
    ])
      expect(bannerAnchorSourceFactsHash({ ...event, ...change })).not.toBe(
        hash,
      );
  });
});

it.each([18, 20])(
  "maps a standard %i:00 sibling to reset under a late-launch parent",
  (hour) => {
    const next = bannerWindowFromEventStart(
      {
        sourceStartsAt: new Date(
          `2024-12-26T${String(hour - 9).padStart(2, "0")}:00:00Z`,
        ),
        sourceEndsAt: new Date("2024-12-30T03:59:00Z"),
      },
      anchor,
      new Date("2024-12-25T11:00:00Z"),
      target,
    )!;
    expect(next.startsAt.toISOString()).toBe("2027-01-06T04:00:00.000Z");
    expect(next.endsAt!.toISOString()).toBe("2027-01-10T03:59:00.000Z");
  },
);
