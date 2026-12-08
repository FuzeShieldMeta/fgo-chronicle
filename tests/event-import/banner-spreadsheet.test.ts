import { describe, expect, it, vi } from "vitest";
import {
  downloadBannerSpreadsheet,
  parseBannerCsv,
} from "~/server/services/banner-spreadsheet";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
const banner = {
  name: "Crystal Tower Banner",
  startDate: "2027-01-01",
  endDate: "2027-01-15",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: [
    {
      id: 1,
      name: "Golden Rider",
      class: "Rider",
      rarity: 5,
      soloRateUp: true,
    },
  ],
};
describe("shared spreadsheet parsing", () => {
  it("handles quoted commas, quotes and multiline values", () => {
    expect(parseBannerCsv('1,"A, B",3\r\n2,"A""B\nC",4')).toEqual([
      ["1", "A, B", "3"],
      ["2", 'A"B\nC', "4"],
    ]);
    expect(() => parseBannerCsv('1,"unfinished')).toThrow();
  });
  it("retains the existing banner identity format", () =>
    expect(bannerSourceKey(banner)).toBe(
      "crystal tower banner:2027-01-01:2027-01-15",
    ));
  it.each([
    { ...banner, endDate: "2026-01-01" },
    { ...banner, startDate: "2027-02-30" },
    { ...banner, status: "OFFICIAL" },
    { ...banner, servants: [...banner.servants, ...banner.servants] },
    { ...banner, servants: [] },
  ])("rejects invalid datasets before writes", (input) =>
    expect(() => bannerDatasetSchema.parse({ banners: [input] })).toThrow(),
  );
  it("rejects duplicate identities", () =>
    expect(() =>
      bannerDatasetSchema.parse({ banners: [banner, banner] }),
    ).toThrow());
  it("rejects URL-like spreadsheet IDs before fetching", async () => {
    const fetchFn = vi.fn();
    await expect(
      downloadBannerSpreadsheet({
        spreadsheetId: "https://example.test/",
        fetchFn,
      }),
    ).rejects.toThrow("not configured");
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it.each(["JP", "", "NA"])(
    "requires one consistent region across duplicate sheet rows (%s)",
    async (region) => {
      const fetchFn: typeof fetch = async (input) => {
        const url = new URL(
          input instanceof Request ? input.url : input.toString(),
        );
        if (url.hostname === "api.atlasacademy.io")
          return Response.json([
            {
              collectionNo: 1,
              name: "Golden Rider",
              className: "rider",
              rarity: 5,
            },
          ]);
        const sheet = url.searchParams.get("sheet");
        const rows =
          sheet === "Saber"
            ? "header\n1,Golden Rider,,Crystal Tower Banner,Yes,,2027/01/01,2027/01/15"
            : sheet === "Caster"
              ? `header\n1,Golden Rider,,Crystal Tower Banner,Yes,${region},2027/01/01,2027/01/15`
              : "header";
        return new Response(rows, { headers: { "content-type": "text/csv" } });
      };
      if (region === "")
        await expect(
          downloadBannerSpreadsheet({ spreadsheetId: "test-sheet", fetchFn }),
        ).rejects.toThrow("regions");
      else
        expect(
          (
            await downloadBannerSpreadsheet({
              spreadsheetId: "test-sheet",
              fetchFn,
            })
          ).banners[0],
        ).toMatchObject({
          sourceSchedule: region,
          status: region === "JP" ? "PROJECTED" : "CONFIRMED_EN",
        });
    },
  );
});
