import { describe, expect, it, vi } from "vitest";

import {
  parseAtlasServantCatalogue,
  downloadAtlasServantCatalogues,
  atlasJpServantCatalogueUrl,
  atlasNaServantCatalogueUrl,
} from "../../scripts/lib/atlas-servant-catalogue.mjs";

describe("regional servant catalogues", () => {
  const jp = [
    {
      collectionNo: 272,
      rarity: 5,
      name: "Super Orion",
      className: "archer",
      face: "https://static.atlasacademy.io/JP/Faces/f_100.png",
    },
    { collectionNo: 482, rarity: 5, name: "New Servant", className: "saber" },
  ];
  it("downloads each region once and matches collection numbers, not names", async () => {
    const fetcher = vi.fn(async (url) =>
      Response.json(
        url === atlasJpServantCatalogueUrl
          ? jp
          : [
              {
                collectionNo: 272,
                rarity: 5,
                name: "Different name",
                className: "archer",
              },
            ],
      ),
    );
    const catalogue = await downloadAtlasServantCatalogues(fetcher);
    expect(catalogue.get(272)).toMatchObject({
      name: "Different name",
      aliases: ["Super Orion"],
      faceId: 100,
      atlasNaAvailable: true,
    });
    expect(catalogue.get(482)).toMatchObject({
      name: "New Servant",
      atlasNaAvailable: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      atlasJpServantCatalogueUrl,
      atlasNaServantCatalogueUrl,
    ]);
  });
  it.each([
    [],
    {},
    [
      {
        collectionNo: 272,
        name: "Invalid rarity",
        className: "archer",
        rarity: 99,
      },
    ],
  ])("rejects empty or invalid NA exports", async (na) => {
    await expect(
      downloadAtlasServantCatalogues(async (url) =>
        Response.json(url === atlasJpServantCatalogueUrl ? jp : na),
      ),
    ).rejects.toThrow();
  });
  it("rejects an unsuccessful NA download", async () => {
    await expect(
      downloadAtlasServantCatalogues(async (url) =>
        url === atlasJpServantCatalogueUrl
          ? Response.json(jp)
          : new Response(null, { status: 503 }),
      ),
    ).rejects.toThrow("503");
  });
});

describe("parseAtlasServantCatalogue", () => {
  it("indexes rarity by collection number", () => {
    const catalogue = parseAtlasServantCatalogue([
      {
        id: 100100,
        collectionNo: 2,
        name: "Altria Pendragon",
        className: "saber",
        rarity: 5,
      },
      {
        id: 100200,
        collectionNo: 3,
        name: "Altria Pendragon (Alter)",
        className: "saber",
        rarity: 4,
      },
    ]);

    expect(catalogue.get(2)).toEqual({
      name: "Altria Pendragon",
      className: "Saber",
      rarity: 5,
      faceId: null,
    });
    expect(catalogue.get(3)?.rarity).toBe(4);
  });

  it("ignores non-collection records and rejects conflicting rarities", () => {
    expect(
      parseAtlasServantCatalogue([{ collectionNo: 0, rarity: 5 }]),
    ).toEqual(new Map());
    expect(() =>
      parseAtlasServantCatalogue([
        { collectionNo: 2, name: "First", className: "saber", rarity: 5 },
        { collectionNo: 2, name: "First", className: "saber", rarity: 4 },
      ]),
    ).toThrow(/conflicting rarities/i);
  });

  it("validates Atlas face URLs and keeps a known face across duplicate omissions", () => {
    const catalogue = parseAtlasServantCatalogue([
      {
        collectionNo: 2,
        name: "Altria",
        className: "saber",
        rarity: 5,
        face: "https://static.atlasacademy.io/JP/Faces/f_1001000.png",
      },
      { collectionNo: 2, name: "Altria", className: "saber", rarity: 5 },
      {
        collectionNo: 3,
        name: "Altria Alter",
        className: "saber",
        rarity: 4,
        face: "https://evil.test/f_1002000.png",
      },
    ]);
    expect(catalogue.get(2)?.faceId).toBe(1001000);
    expect(catalogue.get(3)?.faceId).toBeNull();
    expect(() =>
      parseAtlasServantCatalogue([
        {
          collectionNo: 2,
          name: "Altria",
          className: "saber",
          rarity: 5,
          face: "https://static.atlasacademy.io/JP/Faces/f_1001000.png",
        },
        {
          collectionNo: 2,
          name: "Altria",
          className: "saber",
          rarity: 5,
          face: "https://static.atlasacademy.io/JP/Faces/f_1002000.png",
        },
      ]),
    ).toThrow(/conflicting thumbnails/);
  });
});

describe("canonical metadata validation", () => {
  const valid = {
    collectionNo: 238,
    name: "Kingprotea",
    className: "alterEgo",
    rarity: 5,
  };
  it("provides readable actual classes and retains unknown future keys", () => {
    expect(parseAtlasServantCatalogue([valid]).get(238)?.className).toBe(
      "Alter Ego",
    );
    expect(
      parseAtlasServantCatalogue([
        { ...valid, className: "futureClass2028" },
      ]).get(238)?.className,
    ).toBe("futureClass2028");
  });
  it.each([
    { name: "" },
    { className: "" },
    { className: "not a key" },
    { collectionNo: 2147483648 },
    { collectionNo: 1.5 },
  ])(
    "rejects invalid authoritative metadata before it can be imported",
    (bad) => {
      expect(() =>
        parseAtlasServantCatalogue([{ ...valid, ...bad }]),
      ).toThrow();
    },
  );
  it("rejects contradictory names and classes for the same collection number", () => {
    expect(() =>
      parseAtlasServantCatalogue([valid, { ...valid, name: "Another name" }]),
    ).toThrow("conflicting identity");
    expect(() =>
      parseAtlasServantCatalogue([valid, { ...valid, className: "caster" }]),
    ).toThrow("conflicting identity");
  });
});

describe("source-backed catalogue aliases", () => {
  it("retains only explicit aliases by collection ID across both regions", async () => {
    const jp = [
      {
        collectionNo: 312,
        name: "Tam Lin Lancelot",
        originalName: "妖精騎士ランスロット",
        overwriteName: "Mélusine",
        className: "lancer",
        rarity: 5,
      },
    ];
    const na = [
      {
        ...jp[0],
        name: "Tam Lin Lancelot",
        originalName: "Tam Lin Lancelot",
        overwriteName: "Mélusine",
        originalOverwriteName: "Mélusine",
      },
    ];
    const catalogue = await downloadAtlasServantCatalogues(async (url) =>
      Response.json(url === atlasJpServantCatalogueUrl ? jp : na),
    );
    expect(catalogue.get(312)?.aliases).toEqual([
      "Mélusine",
      "妖精騎士ランスロット",
    ]);
    expect(catalogue.get(312)?.name).toBe("Tam Lin Lancelot");
  });
  it.each([
    { overwriteName: "" },
    { originalName: 7 },
    { originalOverwriteName: "x".repeat(201) },
  ])("rejects malformed authoritative aliases", (bad) => {
    expect(() =>
      parseAtlasServantCatalogue([
        {
          collectionNo: 312,
          name: "Tam Lin Lancelot",
          className: "lancer",
          rarity: 5,
          ...bad,
        },
      ]),
    ).toThrow("alternate name");
  });
  it.each([{ className: "caster" }, { rarity: 4 }])(
    "rejects contradictory regional identity metadata before sync",
    async (bad) => {
      const row = {
        collectionNo: 312,
        name: "Tam Lin Lancelot",
        className: "lancer",
        rarity: 5,
      };
      await expect(
        downloadAtlasServantCatalogues(async (url) =>
          Response.json([
            { ...row, ...(url === atlasNaServantCatalogueUrl ? bad : {}) },
          ]),
        ),
      ).rejects.toThrow("regional identity");
    },
  );
});
