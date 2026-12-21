import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { syncEventBannerImages } from "~/server/services/event-banner-sync";
import { eventBannerImagePath } from "~/server/services/servant-image-storage";

const sampleBannerPng = () =>
  sharp({
    create: { width: 400, height: 150, channels: 4, background: "navy" },
  })
    .png()
    .toBuffer();

const origin = "https://exampleproject.supabase.co";
const mirroredUrl = `${origin}/storage/v1/object/public/servant-thumbnails/banners/${"a".repeat(64)}.webp`;

describe("syncEventBannerImages", () => {
  it("returns unavailable without querying the database when storage is unconfigured", async () => {
    const findMany = vi.fn();
    const report = await syncEventBannerImages(
      { eventFamily: { findMany, updateMany: vi.fn() } } as never,
      false,
      { store: null },
    );
    expect(report).toEqual({
      status: "unavailable",
      examined: 0,
      pending: 0,
      uploaded: 0,
      reused: 0,
      updated: 0,
      failed: 0,
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("deduplicates Atlas banners, encodes WebP, uploads, and updates families", async () => {
    const png = await sampleBannerPng();
    const atlasUrl =
      "https://static.atlasacademy.io/JP/Banner/event_war_80490.png";
    const findMany = vi.fn().mockResolvedValue([
      { id: "fam-1", artworkUrl: atlasUrl },
      { id: "fam-2", artworkUrl: atlasUrl },
      { id: "fam-3", artworkUrl: mirroredUrl },
      { id: "fam-4", artworkUrl: "https://example.com/ignored.png" },
    ]);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prepare = vi.fn().mockResolvedValue(undefined);
    const upload = vi.fn().mockResolvedValue({ reused: false });
    const download = vi.fn().mockResolvedValue(png);

    const report = await syncEventBannerImages(
      { eventFamily: { findMany, updateMany } } as never,
      false,
      {
        store: { prepare, upload },
        download,
        storageUrl: origin,
      },
    );

    expect(report).toEqual({
      status: "success",
      examined: 4,
      pending: 1,
      uploaded: 1,
      reused: 0,
      updated: 2,
      failed: 0,
    });
    expect(prepare).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledWith(atlasUrl);
    expect(upload).toHaveBeenCalledOnce();
    const [uploadedPath, uploadedBytes] = upload.mock.calls[0] as [
      string,
      Buffer,
    ];
    expect(uploadedPath).toBe(eventBannerImagePath(uploadedBytes, "webp"));
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "fam-1", artworkUrl: atlasUrl },
      data: {
        artworkUrl: `${origin}/storage/v1/object/public/servant-thumbnails/${uploadedPath}`,
      },
    });
  });

  it("reports pending count without downloading or writing on dryRun", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: "fam-1",
        artworkUrl:
          "https://static.atlasacademy.io/NA/Banner/event_war_80490.png",
      },
    ]);
    const updateMany = vi.fn();
    const upload = vi.fn();
    const download = vi.fn();

    const report = await syncEventBannerImages(
      { eventFamily: { findMany, updateMany } } as never,
      true,
      {
        store: { upload },
        download,
        storageUrl: origin,
      },
    );

    expect(report).toEqual({
      status: "success",
      examined: 1,
      pending: 1,
      uploaded: 0,
      reused: 0,
      updated: 0,
      failed: 0,
    });
    expect(download).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("records failed status when download fails", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: "fam-1",
        artworkUrl:
          "https://static.atlasacademy.io/JP/Banner/event_war_99999.png",
      },
    ]);
    const report = await syncEventBannerImages(
      { eventFamily: { findMany, updateMany: vi.fn() } } as never,
      false,
      {
        store: { upload: vi.fn() },
        download: vi.fn().mockRejectedValue(new Error("timeout")),
        storageUrl: origin,
      },
    );

    expect(report).toMatchObject({
      status: "failed",
      examined: 1,
      pending: 1,
      failed: 1,
      updated: 0,
    });
  });

  it("skips permanently missing 404 banners without failing the sync", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: "fam-1",
        artworkUrl:
          "https://static.atlasacademy.io/JP/Banner/event_war_80490.png",
      },
    ]);
    const upload = vi.fn();
    const updateMany = vi.fn();
    const report = await syncEventBannerImages(
      { eventFamily: { findMany, updateMany } } as never,
      false,
      {
        store: { upload },
        download: vi.fn().mockResolvedValue(null),
        storageUrl: origin,
      },
    );

    expect(report).toEqual({
      status: "success",
      examined: 1,
      pending: 1,
      uploaded: 0,
      reused: 0,
      updated: 0,
      failed: 0,
    });
    expect(upload).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });
});
