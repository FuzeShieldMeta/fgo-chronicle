export const servantAssets = {
  concurrency: 4,
  timeoutMs: 15_000,
  maxBytes: 1024 * 1024,
  maxDimension: 1024,
  thumbnailDimension: 128,
  webpQuality: 85,
  cacheSeconds: 365 * 24 * 60 * 60,
};

/** @param {string | null | undefined} path */
export function isServantThumbnailPath(path) {
  return (
    typeof path === "string" &&
    /^faces\/[1-9]\d*\/[a-f0-9]{64}\.(png|webp)$/.test(path)
  );
}

/** @param {string | null | undefined} path */
export function isWebpServantThumbnailPath(path) {
  return (
    typeof path === "string" &&
    isServantThumbnailPath(path) &&
    path.endsWith(".webp")
  );
}
