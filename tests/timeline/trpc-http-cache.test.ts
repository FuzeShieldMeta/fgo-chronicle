import { describe, expect, it } from "vitest";

import {
  buildTrpcResponseMeta,
  isPublicCacheableTrpcGet,
  PRIVATE_TRPC_CACHE_CONTROL,
  PUBLIC_TRPC_CACHE_CONTROL,
} from "~/server/api/trpc-http-cache";

describe("tRPC HTTP cache policy", () => {
  it("allows Edge CDN caching and cookie-free context for allowlisted public GET queries", () => {
    const single = new Request("https://example.com/api/trpc/timeline.search");
    const batched = new Request(
      "https://example.com/api/trpc/timeline.details,timeline.servants?batch=1",
    );

    expect(isPublicCacheableTrpcGet(single)).toBe(true);
    expect(isPublicCacheableTrpcGet(batched)).toBe(true);

    expect(
      buildTrpcResponseMeta({
        method: "GET",
        paths: ["timeline.search"],
        type: "query",
        errors: [],
      }),
    ).toEqual({
      headers: {
        "cache-control": PUBLIC_TRPC_CACHE_CONTROL,
        "x-robots-tag": "noindex",
      },
    });

    expect(
      buildTrpcResponseMeta({
        method: "GET",
        paths: ["timeline.details", "banner.byId"],
        type: "query",
        errors: [],
      }),
    ).toEqual({
      headers: {
        "cache-control": PUBLIC_TRPC_CACHE_CONTROL,
        "x-robots-tag": "noindex",
      },
    });
  });

  it("never caches POST requests, private procedures, mixed batches, or error responses", () => {
    expect(
      isPublicCacheableTrpcGet(
        new Request("https://example.com/api/trpc/timeline.search", {
          method: "POST",
        }),
      ),
    ).toBe(false);
    expect(
      isPublicCacheableTrpcGet(
        new Request("https://example.com/api/trpc/plannerState.get"),
      ),
    ).toBe(false);
    expect(
      isPublicCacheableTrpcGet(
        new Request(
          "https://example.com/api/trpc/timeline.details,plannerState.get?batch=1",
        ),
      ),
    ).toBe(false);
    expect(
      isPublicCacheableTrpcGet(
        new Request("https://example.com/api/trpc/curator.events"),
      ),
    ).toBe(false);
    expect(
      isPublicCacheableTrpcGet(
        new Request("https://example.com/api/trpc/timeline.search,"),
      ),
    ).toBe(false);

    for (const opts of [
      {
        method: "POST",
        paths: ["timeline.search"],
        type: "query" as const,
        errors: [],
      },
      {
        method: "GET",
        paths: ["plannerState.get"],
        type: "query" as const,
        errors: [],
      },
      {
        method: "GET",
        paths: ["timeline.details", "plannerState.get"],
        type: "query" as const,
        errors: [],
      },
      {
        method: "GET",
        paths: ["curator.events"],
        type: "query" as const,
        errors: [],
      },
      {
        method: "GET",
        paths: ["timeline.details"],
        type: "query" as const,
        errors: [new Error("NOT_FOUND")],
      },
      {
        method: "GET",
        paths: ["timeline.details"],
        type: "mutation" as const,
        errors: [],
      },
    ]) {
      expect(buildTrpcResponseMeta(opts)).toEqual({
        headers: {
          "cache-control": PRIVATE_TRPC_CACHE_CONTROL,
          "x-robots-tag": "noindex",
        },
      });
    }
  });
});
