import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import {
  createServantImageStore,
  downloadEventBanner,
  encodeServantThumbnailWebp,
  readServantImageAsPng,
  servantImagePath,
} from "~/server/services/servant-image-storage";

afterEach(() => vi.unstubAllGlobals());
const settings = {
  IMAGE_STORAGE_URL: "https://exampleproject.supabase.co",
  IMAGE_STORAGE_SECRET_KEY: "sb_secret_test",
};
const bytes = () =>
  sharp({ create: { width: 2, height: 2, channels: 4, background: "red" } })
    .png()
    .toBuffer();

describe("Storage adapter", () => {
  it("does not reuse an existing object with different bytes", async () => {
    const png = await bytes();
    const other = await sharp({
      create: { width: 2, height: 2, channels: 4, background: "blue" },
    })
      .png()
      .toBuffer();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ public: true }))
        .mockResolvedValueOnce(
          Response.json(
            { statusCode: "409", message: "Already exists" },
            { status: 409 },
          ),
        )
        .mockResolvedValueOnce(new Response(new Uint8Array(other))),
    );
    await expect(
      createServantImageStore(settings)!.upload(
        servantImagePath(100, png),
        png,
      ),
    ).rejects.toThrow("does not match");
  });
  it("checks the public bucket and uploads without overwriting", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          id: "servant-thumbnails",
          name: "servant-thumbnails",
          public: true,
        }),
      )
      .mockResolvedValueOnce(Response.json({ Key: "file" }));
    vi.stubGlobal("fetch", fetcher);
    const png = await bytes();
    const store = createServantImageStore(settings)!;
    expect(await store.upload(servantImagePath(100, png), png)).toEqual({
      reused: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const request = fetcher.mock.calls[1]?.[0];
    const url =
      typeof request === "string"
        ? request
        : request instanceof URL
          ? request.href
          : request?.url;
    expect(url).toContain("/storage/v1/object/servant-thumbnails/faces/100/");
    const headers = new Headers(fetcher.mock.calls[1]?.[1]?.headers);
    expect(headers.get("x-upsert")).toBe("false");
    expect(headers.get("apikey")).toBe("sb_secret_test");
    expect(fetcher.mock.calls[1]?.[1]?.redirect).toBe("error");
  });
  it("verifies a pre-existing object before reusing it", async () => {
    const png = await bytes();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ public: true }))
      .mockResolvedValueOnce(
        Response.json(
          { statusCode: "409", message: "Already exists", error: "Duplicate" },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array(png)));
    vi.stubGlobal("fetch", fetcher);
    expect(
      await createServantImageStore(settings)!.upload(
        servantImagePath(100, png),
        png,
      ),
    ).toEqual({ reused: true });
    expect(new Headers(fetcher.mock.calls[2]?.[1]?.headers).has("apikey")).toBe(
      false,
    );
  });
  it("rejects private buckets and invalid object paths without uploads", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ public: false }));
    vi.stubGlobal("fetch", fetcher);
    const png = await bytes();
    const store = createServantImageStore(settings)!;
    await expect(store.upload("../other", png)).rejects.toThrow("Invalid");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(store.upload(servantImagePath(100, png), png)).rejects.toThrow(
      "Public",
    );
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("encodes WebP thumbnails and decodes them back to PNG for OG cards", async () => {
    const source = await sharp({
      create: { width: 256, height: 256, channels: 4, background: "green" },
    })
      .png()
      .toBuffer();
    const webp = await encodeServantThumbnailWebp(source);
    const webpMeta = await sharp(webp).metadata();
    expect(webpMeta.format).toBe("webp");
    expect(webpMeta.width).toBe(128);
    expect(webpMeta.height).toBe(128);
    expect(servantImagePath(100, webp)).toMatch(
      /^faces\/100\/[a-f0-9]{64}\.webp$/,
    );

    const pngForOg = await readServantImageAsPng(
      new Response(new Uint8Array(webp)),
    );
    const pngMeta = await sharp(pngForOg).metadata();
    expect(pngMeta.format).toBe("png");
    expect(pngMeta.width).toBe(128);
  });
});

describe("downloadEventBanner", () => {
  const validAtlasUrl =
    "https://static.atlasacademy.io/JP/Banner/event_war_80490.png";

  it("returns not_found and cancels the response body on HTTP 404", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue({
      status: 404,
      ok: false,
      body: { cancel },
    } as unknown as Response);

    const result = await downloadEventBanner(validAtlasUrl, fetcher);

    expect(result).toEqual({ status: "not_found" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(
      validAtlasUrl,
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it.each([403, 429, 500])("throws on upstream HTTP %s", async (status) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("error", { status }));

    await expect(downloadEventBanner(validAtlasUrl, fetcher)).rejects.toThrow(
      "Thumbnail download failed.",
    );
  });

  it("rejects non-Atlas URLs without making a network request", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(
      downloadEventBanner("https://example.com/banner.png", fetcher),
    ).rejects.toThrow("Invalid Atlas event banner URL.");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("downloads and validates PNG and WebP event banners with redirect error enforcement", async () => {
    const png = await bytes();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(new Uint8Array(png), { status: 200 }));

    const result = await downloadEventBanner(validAtlasUrl, fetcher);

    expect(result).toEqual({ status: "ok", bytes: png });
    expect(fetcher).toHaveBeenCalledWith(
      validAtlasUrl,
      expect.objectContaining({ redirect: "error" }),
    );
  });
});
