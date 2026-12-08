import { describe, it, expect } from "vitest";
import {
  matchesBannerFamily,
  bannerFamilyStem,
  containsBannerTitle,
} from "~/server/services/banner-family-association";
import { matchesSummonBanner } from "~/server/services/official-banner-dates";

describe("generic banner source identity", () => {
  it("matches translated source titles while preserving rerun and year identity", () => {
    const revival = {
      sourceKey: "atlas:JP:event:80534:projection:NA",
      names: ["復刻:昭和キ神計画"],
      startsAt: new Date("2027-04-02T09:00Z"),
      endsAt: new Date("2027-04-23T03:59Z"),
      effectiveStartsAt: new Date("2026-10-16T09:00Z"),
      effectiveEndsAt: new Date("2026-11-06T03:59Z"),
    };
    expect(
      matchesBannerFamily(
        {
          name: "GUDAGUDA Close Call 2023 Rerun",
          startsAt: new Date("2027-04-02"),
        },
        revival,
      ),
    ).toBe(true);
    expect(
      matchesBannerFamily(
        {
          name: "GUDAGUDA Close Call Rerun Banner 2 (EN)",
          startsAt: new Date("2026-10-18"),
        },
        revival,
      ),
    ).toBe(true);
    expect(
      matchesBannerFamily(
        { name: "GUDAGUDA Close Call 2023", startsAt: new Date("2027-04-02") },
        revival,
      ),
    ).toBe(false);
    expect(
      matchesBannerFamily(
        {
          name: "GUDAGUDA Close Call 2023 Rerun",
          startsAt: new Date("2027-04-02"),
        },
        {
          ...revival,
          sourceKey: "other",
          names: ["GUDAGUDA Close Call 2023 Rerun"],
        },
      ),
    ).toBe(false);
  });
  it("accepts a main title after an introductory phrase without claiming a sequel", () => {
    expect(
      containsBannerTitle(
        "Mystery House Crafters",
        "Break Through! Mystery House Crafters — The Star Miner",
      ),
    ).toBe(true);
    expect(
      containsBannerTitle(
        "Mystery House Crafters",
        "Mystery House Crafters II",
      ),
    ).toBe(false);
    expect(
      containsBannerTitle(
        "GUDAGUDA Close Call Rerun",
        "[Summon] Revival: GUDAGUDA Close Call Pickup Summon",
      ),
    ).toBe(true);
  });
  it("does not send a main banner to its pre-release campaign", () => {
    expect(
      matchesBannerFamily(
        { name: "Golden Island Banner 1", startsAt: new Date("2026-10-16") },
        {
          names: ["Golden Island Pre-Release Campaign"],
          startsAt: new Date("2026-10-01"),
          endsAt: new Date("2026-11-01"),
        },
      ),
    ).toBe(false);
  });
  it("uses linked family aliases for official titles but still requires a featured servant", () => {
    const banner = {
      name: "GUDAGUDA Close Call 2023 Rerun",
      startsAt: new Date("2026-10-16"),
      projectedStartsAt: new Date("2027-04-02"),
      featuredNames: ["Takasugi Shinsaku"],
      familyNames: ["Revival: GUDAGUDA Ryouma's Narrow Escape!"],
    };
    const period = {
      articleName:
        "[Summon] Revival: GUDAGUDA Ryouma's Narrow Escape! Takasugi Shinsaku Pickup Summon",
      context: "Summon Period",
      startsAt: "2026-10-16T09:00:00Z",
    };
    expect(matchesSummonBanner(period, banner)).toBe(true);
    expect(
      matchesSummonBanner(period, {
        ...banner,
        featuredNames: ["Other Servant"],
      }),
    ).toBe(false);
    expect(
      matchesSummonBanner(
        { ...period, articleName: period.articleName.replace("Revival: ", "") },
        banner,
      ),
    ).toBe(false);
  });
  it("matches the exact aggregate campaign title without borrowing pool servant mentions", () => {
    const banner = {
      name: "Crystal Tower Clear Support Campaign",
      startsAt: new Date("2026-10-01"),
      projectedStartsAt: new Date("2026-10-01"),
      featuredNames: ["Golden Rider"],
    };
    const period = {
      articleName: "[Summon] Crystal Tower Clear Support Pickup Summon",
      context: "Summon Period",
      startsAt: "2026-10-01T04:00:00Z",
    };
    expect(matchesSummonBanner(period, banner)).toBe(true);
    expect(
      matchesSummonBanner(
        { ...period, articleName: "Other Tower Clear Support Pickup Summon" },
        banner,
      ),
    ).toBe(false);
    expect(matchesSummonBanner(period, { ...banner, featuredNames: [] })).toBe(
      false,
    );
  });
  it("matches gender variants only for an explicitly named Friend Point summon", () => {
    const banner = {
      name: "Mystic Island FP Banner",
      startsAt: new Date("2026-10-01"),
      projectedStartsAt: new Date("2026-10-01"),
      featuredNames: ["Silver Traveller (Male)", "Silver Traveller (Female)"],
    };
    const period = {
      articleName: "Silver Traveller Pickup Friend Point Summon",
      context: "Summon Period",
      startsAt: "2026-10-01T04:00:00Z",
    };
    expect(matchesSummonBanner(period, banner)).toBe(true);
    expect(
      matchesSummonBanner(
        { ...period, articleName: "Silver Traveller Pickup Summon" },
        banner,
      ),
    ).toBe(false);
    expect(
      matchesSummonBanner(
        {
          ...period,
          articleName: "Other Traveller Pickup Friend Point Summon",
          context: "Pool includes Silver Traveller",
        },
        banner,
      ),
    ).toBe(false);
  });
  const start = new Date("2026-10-16T11:00Z");
  const event = {
    names: ["Faerie Sugoroku: Insect Cage Game For a Yet Unseen Perfect You"],
    startsAt: start,
    endsAt: new Date("2026-11-06T04:00Z"),
  };
  it("links numbered and FP banner titles within the original event period", () => {
    for (const name of [
      "Faerie Sugoroku Banner 1",
      "Faerie Sugoroku Banner 2",
      "Faerie Sugoroku FP Banner",
    ])
      expect(
        matchesBannerFamily(
          { name, startsAt: new Date("2026-10-16T00:00Z") },
          event,
        ),
      ).toBe(true);
    expect(bannerFamilyStem("BB Banner")).toBeNull();
  });
  it("does not confuse reruns, sequels, or dates outside the imported range", () => {
    for (const name of [
      "Faerie Sugoroku Rerun Banner 1",
      "Faerie Sugoroku 2 Banner 1",
    ])
      expect(matchesBannerFamily({ name, startsAt: start }, event)).toBe(false);
    expect(
      matchesBannerFamily(
        { name: "Faerie Sugoroku Banner 1", startsAt: new Date("2026-12-01") },
        event,
      ),
    ).toBe(false);
  });
  it("requires both the family title and featured SSR for official summon identity", () => {
    const banner = {
      name: "Faerie Sugoroku Banner 1",
      startsAt: start,
      projectedStartsAt: start,
      featuredNames: ["Kazuradrop"],
    };
    const period = {
      articleName: "Faerie Sugoroku Insect Cage Game Kazuradrop Pickup Summon",
      context: "Summon Period",
      startsAt: "2026-09-25T08:00:00Z",
    };
    expect(matchesSummonBanner(period, banner)).toBe(true);
    expect(
      matchesSummonBanner(
        { ...period, articleName: "Faerie Sugoroku Meltryllis Pickup Summon" },
        banner,
      ),
    ).toBe(false);
    expect(matchesSummonBanner(period, { ...banner, featuredNames: [] })).toBe(
      false,
    );
    expect(
      matchesSummonBanner(
        {
          ...period,
          articleName: "Faerie Sugoroku Pickup Summon",
          context: "Pool includes Kazuradrop",
        },
        banner,
      ),
    ).toBe(false);
    expect(
      matchesSummonBanner(
        { ...period, startsAt: "2026-01-01T08:00:00Z" },
        banner,
      ),
    ).toBe(false);
  });
});
