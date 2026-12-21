import {
  isEventBannerPath,
  isServantThumbnailPath,
  servantThumbnailBucket,
  servantThumbnailPublicPath,
  supabaseStorageHostPattern,
} from "../../shared/servant-assets-config.mjs";

export { servantThumbnailBucket, servantThumbnailPublicPath };

/** @param {string | undefined} value */
export function servantStorageOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !supabaseStorageHostPattern.test(url.hostname) ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Storage URL must be an approved project HTTPS origin.");
  }
  return url.origin;
}

/**
 * @param {string | undefined} projectUrl
 * @param {string | null | undefined} path
 * @param {(path: string | null | undefined) => boolean} isValidPath
 */
function storedPublicAssetUrl(projectUrl, path, isValidPath) {
  const origin = servantStorageOrigin(projectUrl);
  return origin && isValidPath(path)
    ? `${origin}${servantThumbnailPublicPath}/${path}`
    : null;
}

/**
 * @param {string | undefined} projectUrl
 * @param {string | null | undefined} path
 */
export function storedServantThumbnailUrl(projectUrl, path) {
  return storedPublicAssetUrl(projectUrl, path, isServantThumbnailPath);
}

/**
 * @param {string | undefined} projectUrl
 * @param {string | null | undefined} path
 */
export function storedEventBannerUrl(projectUrl, path) {
  return storedPublicAssetUrl(projectUrl, path, isEventBannerPath);
}
