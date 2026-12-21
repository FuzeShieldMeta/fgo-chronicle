import { describe, expect, it } from "vitest";

import {
  artworkUrlAfterFailure,
  eventArtworkUrl,
  railArtworkUrl,
} from "~/app/timeline/_lib/timeline-rail-artwork";

describe("railArtworkUrl", () => {
  const family = {
    artworkUrl: "https://static.atlasacademy.io/JP/Banner/event_war_80481.png",
  };
  const availableSpace = { availableWidth: 300, minimumWidth: 260 };

  it("uses family artwork for an event rail", () => {
    expect(railArtworkUrl({ category: "EVENT", family }, availableSpace)).toBe(
      family.artworkUrl,
    );
  });

  it("accepts mirrored Supabase Storage event banner URLs", () => {
    const mirroredUrl = `https://exampleproject.supabase.co/storage/v1/object/public/servant-thumbnails/banners/${"a".repeat(64)}.webp`;
    expect(eventArtworkUrl({ artworkUrl: mirroredUrl })).toBe(mirroredUrl);
    expect(
      railArtworkUrl(
        { category: "EVENT", family: { artworkUrl: mirroredUrl } },
        availableSpace,
      ),
    ).toBe(mirroredUrl);
  });

  it("rejects non-banner Supabase Storage paths", () => {
    const faceUrl = `https://exampleproject.supabase.co/storage/v1/object/public/servant-thumbnails/faces/100/${"a".repeat(64)}.webp`;
    expect(eventArtworkUrl({ artworkUrl: faceUrl })).toBeNull();
  });

  it("does not duplicate family artwork on income or summoning rails", () => {
    expect(
      railArtworkUrl({ category: "INCOME_SOURCE", family }, availableSpace),
    ).toBeNull();
    expect(
      railArtworkUrl(
        { category: "SUMMONING_CAMPAIGN", family },
        availableSpace,
      ),
    ).toBeNull();
  });

  it("handles an event without family artwork", () => {
    expect(
      railArtworkUrl({ category: "EVENT", family: null }, availableSpace),
    ).toBeNull();
  });

  it("rejects a legacy Atlas notice banner", () => {
    expect(
      eventArtworkUrl({
        artworkUrl:
          "https://static.atlasacademy.io/JP/NoticeBanner/notice_80481.png",
      }),
    ).toBeNull();
  });

  it("rejects any Atlas artwork outside an event Banner path", () => {
    expect(
      eventArtworkUrl({
        artworkUrl:
          "https://static.atlasacademy.io/JP/SomeOtherArtwork/event_80481.png",
      }),
    ).toBeNull();
  });

  it("rejects artwork hosts that Next Image does not allow", () => {
    expect(
      eventArtworkUrl({
        artworkUrl: "https://example.com/JP/Banner/event_war_80481.png",
      }),
    ).toBeNull();
  });

  it("rejects Atlas artwork URLs with query parameters", () => {
    expect(
      eventArtworkUrl({
        artworkUrl:
          "https://static.atlasacademy.io/JP/Banner/event_war_80481.png?variant=1",
      }),
    ).toBeNull();
  });

  it("treats a failed artwork URL as missing", () => {
    expect(
      artworkUrlAfterFailure(family.artworkUrl, family.artworkUrl),
    ).toBeNull();
    expect(artworkUrlAfterFailure(family.artworkUrl, null)).toBe(
      family.artworkUrl,
    );
  });

  it("treats empty artwork values as missing", () => {
    expect(eventArtworkUrl({ artworkUrl: "  " })).toBeNull();
  });

  it("prioritises the event name when its rail is too short", () => {
    expect(
      railArtworkUrl(
        { category: "EVENT", family },
        { availableWidth: 259, minimumWidth: 260 },
      ),
    ).toBeNull();
  });
});
