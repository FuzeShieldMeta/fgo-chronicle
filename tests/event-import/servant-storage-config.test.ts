import { describe, expect, it } from "vitest";
import {
  storedEventBannerUrl,
  storedServantThumbnailUrl,
  servantStorageOrigin,
} from "~/server/services/servant-storage-config.mjs";
import { isMirroredEventBannerUrl } from "~/shared/servant-assets-config.mjs";

describe("storage URL configuration", () => {
  it("keeps missing configuration optional", () => {
    expect(servantStorageOrigin(undefined)).toBeNull();
    expect(storedServantThumbnailUrl(undefined, null)).toBeNull();
  });

  it.each([
    "http://exampleproject.supabase.co",
    "https://exampleproject.supabase.co.evil.test",
    "https://user:password@exampleproject.supabase.co",
    "https://exampleproject.supabase.co:444",
    "https://exampleproject.supabase.co/private",
    "https://exampleproject.supabase.co?key=value",
    "https://exampleproject.supabase.co#fragment",
  ])("rejects an unsafe project origin: %s", (origin) => {
    expect(() => servantStorageOrigin(origin)).toThrow();
  });

  it("builds only validated thumbnail object URLs", () => {
    const origin = "https://exampleproject.supabase.co";
    const pngPath = `faces/100/${"a".repeat(64)}.png`;
    const webpPath = `faces/100/${"b".repeat(64)}.webp`;
    expect(storedServantThumbnailUrl(origin, pngPath)).toBe(
      `${origin}/storage/v1/object/public/servant-thumbnails/${pngPath}`,
    );
    expect(storedServantThumbnailUrl(origin, webpPath)).toBe(
      `${origin}/storage/v1/object/public/servant-thumbnails/${webpPath}`,
    );
    expect(storedServantThumbnailUrl(origin, "../private")).toBeNull();
  });

  it("builds and validates mirrored event banner URLs", () => {
    const origin = "https://exampleproject.supabase.co";
    const bannerPath = `banners/${"c".repeat(64)}.webp`;
    const bannerUrl = `${origin}/storage/v1/object/public/servant-thumbnails/${bannerPath}`;
    expect(storedEventBannerUrl(origin, bannerPath)).toBe(bannerUrl);
    expect(storedEventBannerUrl(origin, "../private")).toBeNull();
    expect(isMirroredEventBannerUrl(bannerUrl)).toBe(true);
    expect(
      isMirroredEventBannerUrl(
        `${origin}/storage/v1/object/public/servant-thumbnails/faces/100/${"c".repeat(64)}.webp`,
      ),
    ).toBe(false);
    expect(isMirroredEventBannerUrl(`${bannerUrl}?v=1`)).toBe(false);
  });
});
