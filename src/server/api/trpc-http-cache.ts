export const PUBLIC_TRPC_CACHE_CONTROL =
  "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400";
export const PRIVATE_TRPC_CACHE_CONTROL = "private, no-store";

const TRPC_ENDPOINT_PREFIX = "/api/trpc/";

export const PUBLIC_CACHEABLE_TRPC_PATHS: ReadonlySet<string> = new Set([
  "timeline.search",
  "timeline.details",
  "timeline.rewardChoices",
  "timeline.servants",
  "timeline.stories",
  "timeline.list",
  "timeline.income",
  "banner.upcoming",
  "banner.byId",
  "banner.searchServants",
  "banner.bannersForServant",
]);

export function parseTrpcRequestPaths(url: string): string[] {
  const { pathname } = new URL(url);
  if (!pathname.startsWith(TRPC_ENDPOINT_PREFIX)) return [];
  const raw = pathname.slice(TRPC_ENDPOINT_PREFIX.length);
  if (!raw) return [];
  return raw.split(",");
}

export function isPublicCacheableTrpcGet(
  req: Pick<Request, "method" | "url">,
): boolean {
  if (req.method !== "GET") return false;
  const paths = parseTrpcRequestPaths(req.url);
  return (
    paths.length > 0 &&
    paths.every((path) => PUBLIC_CACHEABLE_TRPC_PATHS.has(path))
  );
}

export function buildTrpcResponseMeta(opts: {
  method: string;
  paths?: readonly string[];
  type: "query" | "mutation" | "subscription" | "unknown";
  errors: readonly unknown[];
}): { headers: Record<string, string> } {
  const allPublic =
    opts.method === "GET" &&
    opts.type === "query" &&
    opts.errors.length === 0 &&
    opts.paths !== undefined &&
    opts.paths.length > 0 &&
    opts.paths.every((path) => PUBLIC_CACHEABLE_TRPC_PATHS.has(path));

  return {
    headers: {
      "cache-control": allPublic
        ? PUBLIC_TRPC_CACHE_CONTROL
        : PRIVATE_TRPC_CACHE_CONTROL,
      "x-robots-tag": "noindex",
    },
  };
}
