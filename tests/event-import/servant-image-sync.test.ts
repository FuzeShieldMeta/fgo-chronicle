import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { syncServantImages } from "~/server/services/servant-image-sync";
import {
  downloadServantFace,
  encodeServantThumbnailWebp,
  readServantPng,
  servantImagePath,
} from "~/server/services/servant-image-storage";
import { servantAssets } from "~/shared/servant-assets-config.mjs";

const png = () =>
  sharp({ create: { width: 2, height: 2, channels: 4, background: "red" } })
    .png()
    .toBuffer();
const row = (
  id: number,
  faceId = 100,
  thumbnailPath: string | null = null,
) => ({ id, faceId, thumbnailPath });
function setup(rows = [row(1)]) {
  const database = {
    servant: {
      findMany: vi.fn().mockResolvedValue(rows),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const store = { upload: vi.fn().mockResolvedValue({ reused: false }) };
  const download = vi.fn(async () => png());
  return { database, store, download };
}

describe("servant image mirror", () => {
  it("does not download from Atlas when the bucket preflight fails", async () => {
    const { database, store, download } = setup();
    const prepare = vi.fn().mockRejectedValue(new Error("Bucket unavailable"));
    expect(
      await syncServantImages(database as never, false, {
        store: { ...store, prepare },
        download,
      }),
    ).toMatchObject({ status: "failed", uploaded: 0 });
    expect(download).not.toHaveBeenCalled();
    expect(store.upload).not.toHaveBeenCalled();
  });
  it("bounds concurrent downloads", async () => {
    const { database, store } = setup(
      Array.from({ length: 9 }, (_, i) => row(i + 1, i + 100)),
    );
    let active = 0;
    let peak = 0;
    const download = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      const bytes = await png();
      active--;
      return bytes;
    });
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ updated: 9 });
    expect(peak).toBeLessThanOrEqual(servantAssets.concurrency);
    expect(peak).toBeGreaterThan(1);
  });
  it("reuses a saved face shared by another servant without downloading", async () => {
    const path = servantImagePath(100, await png());
    const { database, store, download } = setup([row(1, 100, path), row(2)]);
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ reused: 1, updated: 1, uploaded: 0 });
    expect(download).not.toHaveBeenCalled();
    expect(store.upload).not.toHaveBeenCalled();
  });
  it("deduplicates downloads and publishes only after upload", async () => {
    const { database, store, download } = setup([row(1), row(2)]);
    store.upload.mockImplementation(async () => {
      expect(database.servant.updateMany).not.toHaveBeenCalled();
      return { reused: false };
    });
    const report = await syncServantImages(database as never, false, {
      store,
      download,
    });
    expect(report).toMatchObject({
      status: "success",
      pending: 1,
      uploaded: 1,
      updated: 2,
    });
    expect(download).toHaveBeenCalledOnce();
    expect(store.upload).toHaveBeenCalledOnce();
    const webpBytes = await encodeServantThumbnailWebp(await png());
    const path = servantImagePath(100, webpBytes, "webp");
    expect(database.servant.updateMany).toHaveBeenCalledWith({
      where: { id: 1, faceId: 100, thumbnailPath: null },
      data: { thumbnailPath: path },
    });
  });
  it("skips unchanged mirrors and performs no uploads or writes in dry runs", async () => {
    const old = servantImagePath(100, await png());
    const { database, store, download } = setup([
      row(1, 100, old),
      row(2, 200),
    ]);
    expect(
      await syncServantImages(database as never, true, { store, download }),
    ).toMatchObject({ pending: 1, uploaded: 0, updated: 0 });
    expect(download).not.toHaveBeenCalled();
    expect(store.upload).not.toHaveBeenCalled();
    expect(database.servant.updateMany).not.toHaveBeenCalled();
    database.servant.findMany.mockResolvedValue([row(1, 100, old)]);
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ pending: 0 });
    expect(download).not.toHaveBeenCalled();
  });
  it("preserves the old mirror after upload failure and does not expose error details", async () => {
    const { database, store, download } = setup([
      row(1, 200, `faces/100/${"a".repeat(64)}.png`),
    ]);
    store.upload.mockRejectedValue(new Error("secret-value"));
    const result = await syncServantImages(database as never, false, {
      store,
      download,
    });
    expect(result).toMatchObject({ status: "failed", failed: 1 });
    expect(JSON.stringify(result)).not.toContain("secret-value");
    expect(database.servant.updateMany).not.toHaveBeenCalled();
  });
  it("does not overwrite a concurrently changed face or reference", async () => {
    const { database, store, download } = setup();
    database.servant.updateMany.mockResolvedValue({ count: 0 });
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ updated: 0, uploaded: 1 });
  });
  it("returns unavailable without database reads when Storage is unconfigured", async () => {
    const { database } = setup();
    expect(
      await syncServantImages(database as never, false, { store: null }),
    ).toMatchObject({ status: "unavailable" });
    expect(database.servant.findMany).not.toHaveBeenCalled();
  });
  it("marks database publication failure and allows an existing upload to be reused", async () => {
    const { database, store, download } = setup();
    database.servant.updateMany.mockRejectedValueOnce(
      new Error("private DB details"),
    );
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ status: "failed", uploaded: 1, updated: 0 });
    store.upload.mockResolvedValue({ reused: true });
    expect(
      await syncServantImages(database as never, false, { store, download }),
    ).toMatchObject({ status: "success", reused: 1, updated: 1 });
  });
  it("rejects non-PNG, oversized and truncated payloads", async () => {
    await expect(
      readServantPng(new Response("not an image")),
    ).rejects.toThrow();
    await expect(
      readServantPng(new Response(new Uint8Array(servantAssets.maxBytes + 1))),
    ).rejects.toThrow("byte limit");
    const bytes = await png();
    const truncated = new Response(new Uint8Array(bytes.subarray(0, 40)));
    await expect(readServantPng(truncated)).rejects.toThrow();
    const big = await sharp({
      create: {
        width: servantAssets.maxDimension + 1,
        height: 1,
        channels: 3,
        background: "red",
      },
    })
      .png()
      .toBuffer();
    await expect(
      readServantPng(new Response(new Uint8Array(big))),
    ).rejects.toThrow("Invalid");
  });
  it("requests only the fixed Atlas URL and disables redirects", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(new Uint8Array(await png())));
    await downloadServantFace(100, fetcher);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://static.atlasacademy.io/JP/Faces/f_100.png",
    );
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("error");
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    await expect(downloadServantFace(-1, fetcher)).rejects.toThrow("Invalid");
  });
});
