import { normaliseFandomWikiUrl } from "../../src/shared/fandom-wiki.mjs";
import { FANDOM_API_URL } from "./fandom-source.mjs";
import {
  extractTemplates,
  parseTemplateParameters,
  normaliseScheduleName,
} from "./wikitext.mjs";

export const FANDOM_BACKFILL_USER_AGENT =
  "FGOChronicle/1.0 (https://fgochronicle.com; offline wiki link backfill)";
export const MAX_MEDIAWIKI_BATCH_SIZE = 50;
export const DEFAULT_INTER_BATCH_DELAY_MS = 250;

const FANDOM_EVENT_SOURCE_KEY_PATTERN =
  /^fandom:JP:page:([1-9]\d*):projection:NA$/;
const DISAMBIG_TEMPLATE_PATTERN = /\{\{\s*disambig(?:uation)?\b/i;
const SUMMONING_SECTION_PATTERNS = [
  /^summoning[_\s]+campaign$/i,
  /^pickup[_\s]+summon(?:ing)?$/i,
];
/**
 * Permit a distinctive main title followed by a subtitle. Never select a page
 * on proximity alone, even when it is the only event on that day.
 * @param {{
 *   name: string;
 *   type: string;
 *   sourceStartsAt: Date | null;
 * }} event
 * @param {readonly {
 *   pageTitle: string;
 *   name: string;
 *   type: string | null;
 *   startsAt?: string;
 *   exclusionReason?: string | null;
 *   parseIssue?: string | null;
 * }[]} fandomEntries
 * @returns {{ pageTitle: string; name: string } | null}
 */
export function matchAtlasEventToFandomListEntry(event, fandomEntries) {
  if (!event.sourceStartsAt || !Number.isFinite(event.sourceStartsAt.getTime()))
    return null;
  const jpStartMs = event.sourceStartsAt.getTime() + 9 * 60 * 60 * 1000;
  const jpDayMs = Date.parse(
    `${new Date(jpStartMs).toISOString().slice(0, 10)}T00:00:00Z`,
  );
  const maxDistanceDays = 2;
  const name = normaliseScheduleName(event.name);
  if (!name) return null;
  const exact = [];
  const prefixes = [];
  for (const entry of fandomEntries) {
    if (
      !entry.pageTitle ||
      entry.parseIssue ||
      entry.exclusionReason ||
      !entry.startsAt ||
      /summoning campaign|pickup summon/i.test(
        entry.pageTitle.replaceAll("_", " "),
      )
    )
      continue;
    const distance = Math.abs(
      Date.parse(entry.startsAt.slice(0, 10) + "T00:00:00Z") - jpDayMs,
    );
    if (!Number.isFinite(distance) || distance > maxDistanceDays * 86400000)
      continue;
    const canonical = normaliseScheduleName(entry.pageTitle);
    const display = normaliseScheduleName(entry.name);
    const base = canonical.replace(/ event$/, "");
    const title =
      base && display.startsWith(base + " ") && name.startsWith(display + " ")
        ? display
        : canonical;
    if (!title) continue;
    if (
      name === title &&
      (event.type === entry.type ||
        (event.type === "MAIN_EVENT" &&
          entry.type === "CAMPAIGN" &&
          name.includes("anniversary")))
    )
      exact.push(entry);
    else if (
      event.type === "MAIN_EVENT" &&
      entry.type === event.type &&
      title.split(" ").length >= 3 &&
      name.startsWith(title + " ") &&
      !/\b(?:rerun|revival|trial|recollection|pre release|campaign|part|ii|iii|iv|v|\d+)\b/.test(
        name.slice(title.length),
      )
    )
      prefixes.push(entry);
  }
  const matches = exact.length ? exact : prefixes;
  const match = matches[0];
  return matches.length === 1 && match
    ? { pageTitle: match.pageTitle, name: match.name }
    : null;
}

/**
 * Extracts a numeric Fandom pageId from a projected event sourceKey.
 *
 * @param {string} sourceKey
 * @returns {number | null}
 */
export function extractFandomEventPageId(sourceKey) {
  const match = FANDOM_EVENT_SOURCE_KEY_PATTERN.exec(sourceKey);
  return match ? Number(match[1]) : null;
}

/**
 * Splits an array into batches of at most `size` (clamped to MAX_MEDIAWIKI_BATCH_SIZE).
 *
 * @template T
 * @param {readonly T[]} items
 * @param {number} [size]
 * @returns {T[][]}
 */
export function chunkBatch(items, size = MAX_MEDIAWIKI_BATCH_SIZE) {
  const limit = Math.max(1, Math.min(size, MAX_MEDIAWIKI_BATCH_SIZE));
  const chunks = [];
  for (let index = 0; index < items.length; index += limit) {
    chunks.push(items.slice(index, index + limit));
  }
  return chunks;
}

/**
 * Parses a Retry-After header value into milliseconds.
 *
 * @param {string | null} headerValue
 * @param {number} [nowMs]
 * @returns {number | null}
 */
export function parseRetryAfterMs(headerValue, nowMs = Date.now()) {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    return Math.max(0, timestamp - nowMs);
  }
  return null;
}

/**
 * @typedef {{
 *   query?: {
 *     normalized?: { from: string; to: string }[];
 *     redirects?: { from: string; to: string }[];
 *     pages?: {
 *       pageid?: number;
 *       title?: string;
 *       fullurl?: string;
 *       missing?: boolean;
 *       revisions?: { slots?: { main?: { content?: string } } }[];
 *       categories?: { title: string }[];
 *       pageprops?: { disambiguation?: string };
 *     }[];
 *   };
 *   parse?: {
 *     text?: string;
 *     sections?: { line?: string; anchor?: string }[];
 *   };
 * }} MediaWikiResponse
 */

/**
 * Fetches JSON from Fandom MediaWiki API with an identifying User-Agent,
 * Retry-After handling for 429/503, and exponential backoff with jitter.
 *
 * @param {URLSearchParams} params
 * @param {{
 *   fetchFn?: typeof fetch;
 *   delayFn?: (ms: number) => Promise<void>;
 *   randomFn?: () => number;
 *   attempts?: number;
 *   baseBackoffMs?: number;
 * }} [options]
 * @returns {Promise<MediaWikiResponse>}
 */
export async function fetchMediaWikiJson(params, options = {}) {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const delayFn =
    options.delayFn ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const randomFn = options.randomFn ?? Math.random;
  const attempts = options.attempts ?? 4;
  const baseBackoffMs = options.baseBackoffMs ?? 1000;
  const url = `${FANDOM_API_URL}?${params.toString()}`;

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchFn(url, {
        headers: {
          accept: "application/json",
          "user-agent": FANDOM_BACKFILL_USER_AGENT,
        },
        signal: AbortSignal.timeout(30_000),
      });

      if (response.status === 429 || response.status === 503) {
        const retryAfter = parseRetryAfterMs(
          response.headers.get("retry-after"),
        );
        const exponential = baseBackoffMs * 2 ** (attempt - 1);
        const jitter = Math.floor(randomFn() * 300);
        const waitMs = Math.max(retryAfter ?? 0, exponential) + jitter;
        if (attempt < attempts) {
          await delayFn(waitMs);
          continue;
        }
        throw new Error(`Fandom API throttled with HTTP ${response.status}.`);
      }

      if (!response.ok) {
        throw new Error(`Fandom API returned HTTP ${response.status}.`);
      }

      const payload = await response.json();
      if (payload.error)
        throw new Error("MediaWiki error: " + payload.error.code);
      return payload;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        const exponential = baseBackoffMs * 2 ** (attempt - 1);
        const jitter = Math.floor(randomFn() * 300);
        await delayFn(exponential + jitter);
      }
    }
  }

  throw new Error(
    `Fandom MediaWiki API request failed after ${attempts} attempts: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
    { cause: lastError },
  );
}

/**
 * Checks whether a Fandom MediaWiki page object represents a disambiguation page.
 *
 * @param {{ wikitext?: string | null; categories?: readonly { title?: string }[] }} page
 * @returns {boolean}
 */
export function isDisambiguationPage(page) {
  if (page.wikitext && DISAMBIG_TEMPLATE_PATTERN.test(page.wikitext)) {
    return true;
  }
  if (Array.isArray(page.categories)) {
    return page.categories.some((category) =>
      /\bdisambiguation\b/i.test(category.title ?? ""),
    );
  }
  return false;
}

/**
 * Extracts the numeric Servant collection ID from Fandom Servant infobox wikitext.
 *
 * @param {string | null | undefined} wikitext
 * @returns {number | null}
 */
export function extractInfoboxServantId(wikitext) {
  if (typeof wikitext !== "string" || !wikitext) return null;
  const text = wikitext.replace(/<!--[^]*?-->/g, "");
  const boxes = ["CharactersNew", "EnemiesNew", "Servant"].flatMap((name) =>
    extractTemplates(text, name),
  );
  if (boxes.length !== 1 || !boxes[0]) return null;
  const id = parseTemplateParameters(boxes[0]).get("id");
  return id && /^0*[1-9]\d*$/.test(id) ? Number(id) : null;
}

/**
 * Verifies a candidate Servant page against disambiguation rules and numeric Servant.id.
 *
 * @param {{
 *   servantId: number;
 *   page: {
 *     missing?: boolean;
 *     fullurl?: string;
 *     wikitext?: string | null;
 *     categories?: readonly { title?: string }[];
 *   } | null | undefined;
 * }} input
 * @returns {string | null}
 */
export function verifyServantWikiCandidate({ servantId, page }) {
  if (!page || page.missing) return null;
  if (isDisambiguationPage(page)) return null;
  const infoboxId = extractInfoboxServantId(page.wikitext);
  if (infoboxId !== servantId) return null;
  return normaliseFandomWikiUrl(page.fullurl);
}

/**
 * Finds a verified summoning campaign section anchor from MediaWiki parse sections.
 * Never invents or blind-appends an anchor if the section does not exist.
 *
 * @param {readonly { line?: string; anchor?: string }[]} sections
 * @returns {string | null}
 */
export function findVerifiedSummoningSectionAnchor(sections) {
  if (!Array.isArray(sections)) return null;
  for (const section of sections) {
    const line = (section.line ?? "").replace(/<[^>]+>/g, "").trim();
    const anchor = (section.anchor ?? "").trim();
    if (!anchor) continue;
    if (
      SUMMONING_SECTION_PATTERNS.some(
        (pattern) => pattern.test(line) || pattern.test(anchor),
      )
    ) {
      return anchor;
    }
  }
  return null;
}

/**
 * Builds candidate Fandom page titles for a Servant (including diacritic-stripped
 * and Artoria spelling variants; every candidate is still verified against the
 * Fandom infobox numeric Servant.id before acceptance).
 *
 * @param {{ name: string; className?: string | null }} servant
 * @returns {string[]}
 */
export function servantCandidateTitles(servant) {
  const rawName = servant.name.trim();
  if (!rawName) return [];
  const asciiName = rawName.normalize("NFKD").replace(/\p{M}/gu, "");
  const baseVariants = [rawName];
  if (asciiName !== rawName) baseVariants.push(asciiName);
  for (const variant of [...baseVariants]) {
    if (/\bAltria\b/.test(variant)) {
      baseVariants.push(variant.replace(/\bAltria\b/g, "Artoria"));
    }
  }
  const className = servant.className?.trim();
  const candidates = [];
  for (const base of baseVariants) {
    candidates.push(base);
    if (
      className &&
      !base.toLowerCase().includes(`(${className.toLowerCase()})`)
    ) {
      candidates.push(`${base} (${className})`);
    }
  }
  return [...new Set(candidates.filter(Boolean))];
}

/**
 * Fetches canonical page info (`fullurl`, `title`, `missing`) for up to 50 pageids per request.
 *
 * @param {readonly number[]} pageIds
 * @param {Parameters<typeof fetchMediaWikiJson>[1] & { interBatchDelayMs?: number }} [options]
 * @returns {Promise<Map<number, { pageId: number; title: string; fullurl: string | null; missing: boolean }>>}
 */
export async function fetchFandomPagesByIds(pageIds, options = {}) {
  const result = new Map();
  const batches = chunkBatch([...new Set(pageIds)], MAX_MEDIAWIKI_BATCH_SIZE);
  const delayFn =
    options.delayFn ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const interBatchDelayMs =
    options.interBatchDelayMs ?? DEFAULT_INTER_BATCH_DELAY_MS;

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    if (!batch) continue;
    const params = new URLSearchParams({
      action: "query",
      prop: "info",
      inprop: "url",
      pageids: batch.join("|"),
      redirects: "1",
      format: "json",
      formatversion: "2",
    });
    const payload = await fetchMediaWikiJson(params, options);
    const pages = payload?.query?.pages ?? [];
    for (const page of pages) {
      if (typeof page.pageid !== "number") continue;
      result.set(page.pageid, {
        pageId: page.pageid,
        title: page.title ?? "",
        fullurl: normaliseFandomWikiUrl(page.fullurl),
        missing: Boolean(page.missing),
      });
    }
    if (index + 1 < batches.length && interBatchDelayMs > 0) {
      await delayFn(interBatchDelayMs);
    }
  }
  return result;
}

/**
 * Resolves `<parentTitle>/US` subpages for OFFICIAL NA events, ensuring the subpage
 * exists and does not redirect back to the parent page.
 *
 * @param {readonly string[]} parentTitles
 * @param {Parameters<typeof fetchMediaWikiJson>[1] & { interBatchDelayMs?: number }} [options]
 * @returns {Promise<Map<string, string>>} Map of parentTitle -> verified `/US` fullurl
 */
export async function fetchVerifiedUsSubpages(parentTitles, options = {}) {
  const verified = new Map();
  const uniqueParents = [...new Set(parentTitles.filter(Boolean))];
  const batches = chunkBatch(uniqueParents, MAX_MEDIAWIKI_BATCH_SIZE);
  const delayFn =
    options.delayFn ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const interBatchDelayMs =
    options.interBatchDelayMs ?? DEFAULT_INTER_BATCH_DELAY_MS;

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    if (!batch) continue;
    const requestedTitles = batch.map((title) => `${title}/US`);
    const params = new URLSearchParams({
      action: "query",
      prop: "info",
      inprop: "url",
      titles: requestedTitles.join("|"),
      redirects: "1",
      format: "json",
      formatversion: "2",
    });
    const payload = await fetchMediaWikiJson(params, options);
    const normalizedMap = new Map(
      (payload?.query?.normalized ?? []).map((item) => [item.from, item.to]),
    );
    const redirectMap = new Map(
      (payload?.query?.redirects ?? []).map((item) => [item.from, item.to]),
    );
    const pagesByTitle = new Map(
      (payload?.query?.pages ?? []).map((page) => [page.title ?? "", page]),
    );

    for (const parentTitle of batch) {
      const requested = `${parentTitle}/US`;
      const normalized = normalizedMap.get(requested) ?? requested;
      const finalTitle = redirectMap.get(normalized) ?? normalized;
      // Reject if /US redirects back to the parent page.
      if (finalTitle === parentTitle) continue;
      const page = pagesByTitle.get(finalTitle);
      if (!page || page.missing) continue;
      const url = normaliseFandomWikiUrl(page.fullurl);
      if (url) {
        verified.set(parentTitle, url);
      }
    }

    if (index + 1 < batches.length && interBatchDelayMs > 0) {
      await delayFn(interBatchDelayMs);
    }
  }

  return verified;
}

/**
 * Fetches Servant candidate pages (info + main wikitext + categories) in batches of 50.
 *
 * @param {readonly string[]} titles
 * @param {Parameters<typeof fetchMediaWikiJson>[1] & { interBatchDelayMs?: number }} [options]
 * @returns {Promise<Map<string, { title: string; fullurl: string | null; missing: boolean; wikitext: string | null; categories: { title: string }[] }>>}
 */
export async function fetchServantCandidatePages(titles, options = {}) {
  const byRequestedTitle = new Map();
  const batches = chunkBatch(
    [...new Set(titles.filter(Boolean))],
    MAX_MEDIAWIKI_BATCH_SIZE,
  );
  const delayFn =
    options.delayFn ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const interBatchDelayMs =
    options.interBatchDelayMs ?? DEFAULT_INTER_BATCH_DELAY_MS;

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index];
    if (!batch) continue;
    const params = new URLSearchParams({
      action: "query",
      prop: "info|revisions|categories|pageprops",
      ppprop: "disambiguation",
      inprop: "url",
      rvprop: "content",
      rvslots: "main",
      cllimit: "50",
      titles: batch.join("|"),
      redirects: "1",
      format: "json",
      formatversion: "2",
    });
    const payload = await fetchMediaWikiJson(params, options);
    const normalizedMap = new Map(
      (payload?.query?.normalized ?? []).map((item) => [item.from, item.to]),
    );
    const redirectMap = new Map(
      (payload?.query?.redirects ?? []).map((item) => [item.from, item.to]),
    );
    const pagesByTitle = new Map(
      (payload?.query?.pages ?? []).map((page) => [page.title ?? "", page]),
    );

    for (const requested of batch) {
      const normalized = normalizedMap.get(requested) ?? requested;
      const finalTitle = redirectMap.get(normalized) ?? normalized;
      const page = pagesByTitle.get(finalTitle);
      if (!page) continue;
      byRequestedTitle.set(requested, {
        title: page.title ?? finalTitle,
        fullurl: normaliseFandomWikiUrl(page.fullurl),
        missing: Boolean(page.missing),
        wikitext: page.revisions?.[0]?.slots?.main?.content ?? null,
        categories:
          page.pageprops?.disambiguation != null
            ? [{ title: "Category:Disambiguation" }]
            : (page.categories ?? []),
      });
    }

    if (index + 1 < batches.length && interBatchDelayMs > 0) {
      await delayFn(interBatchDelayMs);
    }
  }

  return byRequestedTitle;
}

/**
 * Fetches verified sections for a single Fandom wiki page title via action=parse.
 *
 * @param {string} pageTitle
 * @param {Parameters<typeof fetchMediaWikiJson>[1]} [options]
 * @returns {Promise<{ line?: string; anchor?: string }[]>}
 */
export async function fetchPageSections(pageTitle, options = {}) {
  const params = new URLSearchParams({
    action: "parse",
    prop: "sections",
    page: pageTitle,
    redirects: "1",
    format: "json",
    formatversion: "2",
  });
  const payload = await fetchMediaWikiJson(params, options);
  return payload?.parse?.sections ?? [];
}

/**
 * @typedef {{
 *   title: string;
 *   fullurl: string | null;
 *   missing: boolean;
 *   wikitext: string | null;
 *   categories: { title: string }[];
 * }} FandomAuditPage
 */

/**
 * Checks that a fetched MediaWiki page exists, has wikitext, has a valid Fandom
 * URL, and is not a disambiguation page.
 *
 * @param {FandomAuditPage | undefined} page
 * @returns {boolean}
 */
export function isUsableWikiPage(page) {
  return Boolean(
    page &&
      !page.missing &&
      page.wikitext?.trim() &&
      normaliseFandomWikiUrl(page.fullurl) &&
      !isDisambiguationPage(page),
  );
}

/**
 * Parses the first `{{EventHeaderJP|...}}` or `{{EventHeaderNA|...}}` template
 * from a page's wikitext.
 *
 * @param {FandomAuditPage} page
 * @param {"JP" | "NA"} region
 * @returns {Map<string, string> | null}
 */
export function extractEventHeader(page, region) {
  const template = extractTemplates(
    page.wikitext?.replace(/<!--[^]*?-->/g, "") ?? "",
    `EventHeader${region}`,
  )[0];
  return template ? parseTemplateParameters(template) : null;
}

/**
 * Verifies a Fandom page is an Event/Campaign page rather than a Servant,
 * Enemy, Disambiguation, or standalone Summoning Campaign page.
 *
 * @param {FandomAuditPage | undefined} page
 * @returns {boolean}
 */
export function isEventWikiPage(page) {
  if (!page || !isUsableWikiPage(page)) return false;
  const text = page.wikitext ?? "";
  return (
    !/\{\{\s*(?:CharactersNew|EnemiesNew|Servant)\s*\|/i.test(text) &&
    !page.categories.some((c) => /^Category:Servants$/i.test(c.title)) &&
    !/summoning campaign|pickup summon/i.test(page.title) &&
    ![extractEventHeader(page, "JP"), extractEventHeader(page, "NA")].some(
      (header) => /summon|gacha/i.test(header?.get("type") ?? ""),
    )
  );
}

/**
 * Verifies that an NA Event page's `EventHeaderNA` start/end dates match the
 * schedule dates in Pacific time (`America/Los_Angeles`).
 *
 * @param {FandomAuditPage | undefined} page
 * @param {Date} start
 * @param {Date | null} end
 * @returns {boolean}
 */
export function matchesNaEdition(page, start, end) {
  if (!page || !isEventWikiPage(page)) return false;
  const header = extractEventHeader(page, "NA");
  /** @param {Date} value */
  const pacificDay = (value) =>
    Date.parse(
      `${value.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })}T00:00:00Z`,
    );
  /** @param {string} field @param {Date} expected */
  const matches = (field, expected) => {
    const raw = header
      ?.get(field)
      ?.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
      .match(/^[A-Za-z]+ \d{1,2},? \d{4}/)?.[0];
    return Boolean(raw) && Date.parse(`${raw} UTC`) === pacificDay(expected);
  };
  return (
    matches("start", start) &&
    (!end || !header?.get("end") || matches("end", end))
  );
}

/**
 * Extracts official JP publisher notice URLs (`https://news.fate-go.jp/...`)
 * referenced inside `{{EventHeaderJP|type=summon|link=...}}` templates.
 *
 * @param {FandomAuditPage} page
 * @param {boolean} [embedded]
 * @returns {Set<string>}
 */
export function extractSummonNotices(page, embedded = false) {
  const notices = new Set();
  if (!isUsableWikiPage(page)) return notices;
  const text = page.wikitext ?? "";
  if (
    embedded
      ? !text.includes("Summoning Campaign=")
      : !/summon|pickup/i.test(page.title)
  ) {
    return notices;
  }
  for (const template of extractTemplates(
    text.replace(/<!--[^]*?-->/g, ""),
    "EventHeaderJP",
  )) {
    const fields = parseTemplateParameters(template);
    const notice = fields.get("link");
    if (
      notice?.startsWith("https://news.fate-go.jp/") &&
      /^summon/i.test(fields.get("type") ?? "")
    ) {
      notices.add(notice);
    }
  }
  return notices;
}

/**
 * Returns the unique summoning campaign page covering every notice URL, or null
 * when zero or multiple pages match.
 *
 * @param {readonly string[]} notices
 * @param {readonly FandomAuditPage[]} candidatePages
 * @returns {FandomAuditPage | null}
 */
export function uniqueSummonPage(notices, candidatePages) {
  const sources = [...new Set(notices)];
  if (!sources.length) return null;
  const candidates = candidatePages.filter((page) => {
    const linked = extractSummonNotices(page);
    return sources.every((source) => linked.has(source));
  });
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}
