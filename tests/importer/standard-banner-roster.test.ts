import { describe, it, expect } from "vitest";
import { previewStandardBannerRoster } from "~/server/services/banner-roster";
const ssr = { servantId: 100, rarity: 5 },
  sr = { servantId: 200, rarity: 4 },
  r = { servantId: 300, rarity: 3 };
describe("shared ordinary rate-up roster format", () => {
  it("preserves metadata and marks one member of each featured rarity as solo", () => {
    const preview = previewStandardBannerRoster([ssr, sr, r]);
    expect(preview).toEqual({
      issues: [],
      rateRule: "STANDARD_RATE_UP",
      featured: [
        { ...ssr, soloRateUp: true },
        { ...sr, soloRateUp: true },
        { ...r, soloRateUp: true },
      ],
    });
  });
  it("supports three shared SRs while preserving a solo SSR and R", () => {
    const preview = previewStandardBannerRoster([
      ssr,
      sr,
      { ...sr, servantId: 201 },
      { ...sr, servantId: 202 },
      r,
    ]);
    expect(preview.issues).toEqual([]);
    expect(
      preview.featured.filter((m) => m.rarity === 4).map((m) => m.soloRateUp),
    ).toEqual([false, false, false]);
    expect(
      preview.featured.filter((m) => m.rarity !== 4).every((m) => m.soloRateUp),
    ).toBe(true);
  });
  it("supports three shared Rs while preserving the solo SSR and SR", () => {
    const second = { ...r, servantId: 301 },
      third = { ...r, servantId: 302 };
    const preview = previewStandardBannerRoster([ssr, sr, r, second, third]);
    expect(preview.issues).toEqual([]);
    expect(preview.featured).toEqual([
      { ...ssr, soloRateUp: true },
      { ...sr, soloRateUp: true },
      { ...r, soloRateUp: false },
      { ...second, soloRateUp: false },
      { ...third, soloRateUp: false },
    ]);
  });
  it.each([
    ["empty roster", []],
    ["no SSR", [sr]],
    ["multiple SSRs", [ssr, { ...ssr, servantId: 101 }]],
    [
      "too many SRs",
      [
        ssr,
        sr,
        { ...sr, servantId: 201 },
        { ...sr, servantId: 202 },
        { ...sr, servantId: 203 },
      ],
    ],
    [
      "too many Rs",
      [
        ssr,
        r,
        { ...r, servantId: 301 },
        { ...r, servantId: 302 },
        { ...r, servantId: 303 },
      ],
    ],
    ["unsupported rarity", [ssr, { servantId: 400, rarity: 2 }]],
  ] as const)("holds %s", (_label, members) => {
    expect(previewStandardBannerRoster(members).issues).toEqual([
      "ROSTER_RATE_FORMAT_UNSUPPORTED",
    ]);
  });
});
