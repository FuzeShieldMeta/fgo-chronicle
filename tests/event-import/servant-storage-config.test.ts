import { describe, expect, it } from "vitest";
import {
  storedServantThumbnailUrl,
  servantStorageOrigin,
} from "~/server/services/servant-storage-config.mjs";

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
    const path = `faces/100/${"a".repeat(64)}.png`;
    expect(storedServantThumbnailUrl(origin, path)).toBe(
      `${origin}/storage/v1/object/public/servant-thumbnails/${path}`,
    );
    expect(storedServantThumbnailUrl(origin, "../private")).toBeNull();
  });
});
