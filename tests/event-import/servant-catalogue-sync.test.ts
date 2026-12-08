import { describe, expect, it, vi } from "vitest";
import { syncServantCatalogue } from "~/server/services/servant-catalogue-sync";

const catalogue = new Map([
  [
    2,
    {
      name: "Atlas name",
      className: "Saber",
      rarity: 5,
      faceId: 1001000,
      atlasNaAvailable: true,
    },
  ],
  [
    3,
    {
      name: "Other",
      className: "Saber",
      rarity: 4,
      faceId: null,
      atlasNaAvailable: false,
    },
  ],
]);
describe("servant catalogue sync", () => {
  it("does not write on dry runs or empty catalogues", async () => {
    const database = { $executeRaw: vi.fn() };
    await syncServantCatalogue(database, true, async () => catalogue);
    await expect(
      syncServantCatalogue(database, false, async () => new Map()),
    ).rejects.toThrow("empty");
    expect(database.$executeRaw).not.toHaveBeenCalled();
  });
  it("preserves stored metadata when either catalogue cannot be loaded", async () => {
    const database = { $executeRaw: vi.fn() };
    await expect(
      syncServantCatalogue(database, false, async () => {
        throw new Error("NA unavailable");
      }),
    ).rejects.toThrow("NA unavailable");
    expect(database.$executeRaw).not.toHaveBeenCalled();
  });
});
