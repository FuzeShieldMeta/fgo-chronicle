export const servantThumbnailBucket = "servant-thumbnails";
export const servantThumbnailPublicPath =
  `/storage/v1/object/public/${servantThumbnailBucket}`;
export const supabaseStorageHostPattern = /^[a-z0-9-]+\.supabase\.co$/;

const sharedImageAssetLimits = {
  concurrency: 4,
  timeoutMs: 15_000,
  webpQuality: 85,
  cacheSeconds: 365 * 24 * 60 * 60,
};

export const servantAssets = {
  ...sharedImageAssetLimits,
  maxBytes: 1024 * 1024,
  maxDimension: 1024,
  thumbnailDimension: 128,
};

export const eventBannerAssets = {
  ...sharedImageAssetLimits,
  maxBytes: 2 * 1024 * 1024,
  maxDimension: 2048,
  maxWidth: 800,
};

const ATLAS_BANNER_HOST = "static.atlasacademy.io";
const ATLAS_EVENT_BANNER_PATH = /^\/(?:JP|NA)\/Banner\//i;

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

/** @param {string | null | undefined} path */
export function isEventBannerPath(path) {
  return (
    typeof path === "string" && /^banners\/[a-f0-9]{64}\.(png|webp)$/.test(path)
  );
}

/** @param {string | null | undefined} value */
export function isAtlasEventBannerUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return (
      url.protocol === "https:" &&
      url.hostname.toLowerCase() === ATLAS_BANNER_HOST &&
      url.port === "" &&
      url.search === "" &&
      url.hash === "" &&
      ATLAS_EVENT_BANNER_PATH.test(decodeURIComponent(url.pathname))
    );
  } catch {
    return false;
  }
}

/** @param {string | null | undefined} value */
export function isMirroredEventBannerUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    const prefix = `${servantThumbnailPublicPath}/`;
    return (
      url.protocol === "https:" &&
      supabaseStorageHostPattern.test(url.hostname) &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === "" &&
      url.pathname.startsWith(prefix) &&
      isEventBannerPath(url.pathname.slice(prefix.length))
    );
  } catch {
    return false;
  }
}
