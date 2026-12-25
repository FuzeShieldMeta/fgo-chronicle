export const FANDOM_WIKI_HOST = "fategrandorder.fandom.com";
export const FANDOM_WIKI_ORIGIN = `https://${FANDOM_WIKI_HOST}`;
export const FANDOM_WIKI_MAX_LENGTH = 512;
export const OFFICIAL_NA_NOTICE_HOST = "webview.fate-go.us";

const UNSAFE_URL_CHARS = /[\s<>?"]/;
const SAFE_HASH_PATTERN = /^#[A-Za-z0-9._:%()'/+,!-]+$/;

/**
 * Validates and normalises a Fate/Grand Order Fandom Wiki URL.
 * Returns the trimmed canonical URL string or null if invalid.
 *
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function normaliseFandomWikiUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > FANDOM_WIKI_MAX_LENGTH ||
    UNSAFE_URL_CHARS.test(trimmed)
  ) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname.toLowerCase() !== FANDOM_WIKI_HOST ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== ""
  ) {
    return null;
  }

  if (!parsed.pathname.startsWith("/wiki/") || parsed.pathname.length <= 6) {
    return null;
  }

  if (parsed.pathname.split("/").includes("..")) {
    return null;
  }

  if (parsed.hash && !SAFE_HASH_PATTERN.test(parsed.hash)) {
    return null;
  }

  return `${FANDOM_WIKI_ORIGIN}${parsed.pathname}${parsed.hash}`;
}

/**
 * @param {string | null | undefined} value
 * @returns {value is string}
 */
export function isValidFandomWikiUrl(value) {
  return normaliseFandomWikiUrl(value) !== null;
}

/**
 * Resolves the effective Event Fandom Wiki URL.
 * Respects explicit curator suppression (`wikiUrlLocked === true` with null `wikiUrl`),
 * prefers explicit `wikiUrl`, and otherwise falls back to Fandom-hosted `sourceUrl`
 * so newly synced Fandom events get wiki links automatically.
 *
 * @param {{
 *   wikiUrl?: string | null;
 *   wikiUrlLocked?: boolean | null;
 *   sourceUrl?: string | null;
 * }} input
 * @returns {string | null}
 */
export function resolveEffectiveEventWikiUrl(input) {
  const explicit = normaliseFandomWikiUrl(input.wikiUrl);
  if (explicit) return explicit;
  if (input.wikiUrlLocked) return null;
  return normaliseFandomWikiUrl(input.sourceUrl);
}

/**
 * Resolves the effective banner Fandom Wiki URL in priority order:
 * banner.wikiUrl -> bannerCampaign.wikiUrl -> linked event.wikiUrl -> null.
 *
 * @param {{
 *   bannerWikiUrl?: string | null;
 *   campaignWikiUrl?: string | null;
 *   eventWikiUrl?: string | null;
 * }} input
 * @returns {string | null}
 */
export function resolveEffectiveBannerWikiUrl(input) {
  return (
    normaliseFandomWikiUrl(input.bannerWikiUrl) ??
    normaliseFandomWikiUrl(input.campaignWikiUrl) ??
    normaliseFandomWikiUrl(input.eventWikiUrl) ??
    null
  );
}

/**
 * Returns the trimmed URL if it is an HTTPS official NA webview notice URL.
 *
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function officialNaNoticeUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || UNSAFE_URL_CHARS.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.toLowerCase() !== OFFICIAL_NA_NOTICE_HOST ||
      parsed.port !== "" ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}
