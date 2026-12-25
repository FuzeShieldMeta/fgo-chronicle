import { isPaidBannerFormat, type BannerFormat } from "./banner-format";
import { servantClassLabel } from "./servant-class.mjs";
import { servantSearchAliases } from "./servant-search-aliases";

export const timelineSearchLimits = {
  minimumQueryCharacters: 2,
  inPageMinimumQueryCharacters: 1,
  maximumQueryCharacters: 100,
  initialVisibleResults: 40,
  debounceMs: 250,
  availabilityRefreshMs: 60_000,
} as const;

export const searchMatchTier = {
  none: 0,
  exact: 1,
  wholeWord: 2,
  prefix: 3,
  substring: 4,
  unranked: 99,
} as const;

export type SearchMatchTier =
  | typeof searchMatchTier.exact
  | typeof searchMatchTier.wholeWord
  | typeof searchMatchTier.prefix
  | typeof searchMatchTier.substring;

export type SearchMatchResult = SearchMatchTier | typeof searchMatchTier.none;

export type TimelineSearchEntry = {
  key: string;
  wishlistKey?: string;
  resultKey?: string;
  name: string;
  alternativeNames?: readonly string[];
  kind: "EVENT" | "BANNER";
  startsAt: Date;
  endsAt: Date | null;
  startsAtPrecision: "EXACT" | "DATE_ONLY";
  endsAtPrecision: "EXACT" | "DATE_ONLY" | null;
  status: "OFFICIAL" | "CURATED" | "PROJECTED";
  format?: BannerFormat;
  paidSqCost?: number | null;
  paidMaxSummons?: number | null;
  paidPools?: readonly {
    id: string;
    label: string;
    slotIndex: number | null;
    servantIds: readonly number[];
  }[];
  servants: {
    id: number;
    name: string;
    className: string;
    rarity?: number | null;
    atlasNaAvailable?: boolean | null;
    thumbnailUrl?: string | null;
    wikiUrl?: string | null;
  }[];
};

export type TimelineSearchPickup = Pick<
  TimelineSearchEntry,
  "startsAt" | "endsAt" | "servants"
> & { id: string };

export type TimelineSearchIndexedEntry = TimelineSearchEntry & {
  pickups?: readonly TimelineSearchPickup[];
};

const dottedAcronymPattern =
  /(?<![\p{L}\p{N}])(?:(?:\p{L}\.){2,}\p{L}?|\p{L}(?:\.\p{L})+)(?![\p{L}\p{N}])/gu;
const intraWordApostrophePattern = /(?<=\p{L})['’](?=\p{L})/gu;
const intraWordHyphenPattern = /(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu;
const latinOrDigitTokenPattern = /^[\p{Script=Latin}\p{N}]+$/u;
const singleCharTokenLength = 1;
const shortPrefixTokenLength = 2;

export function normaliseSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(dottedAcronymPattern, (match) => match.replace(/\./g, ""))
    .replace(intraWordApostrophePattern, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export type ParsedSearchQuery = {
  raw: string;
  normalised: string;
  tokens: readonly string[];
};

export type IndexedTextForm = {
  text: string;
  words: readonly string[];
};

export type IndexedText = {
  forms: readonly IndexedTextForm[];
};

export function parseSearchQuery(
  query: string,
  options?: { minLength?: number },
): ParsedSearchQuery | null {
  const minLength =
    options?.minLength ?? timelineSearchLimits.minimumQueryCharacters;
  const bounded =
    query.length > timelineSearchLimits.maximumQueryCharacters
      ? query.slice(0, timelineSearchLimits.maximumQueryCharacters)
      : query;
  const normalised = normaliseSearchText(bounded);
  if (normalised.length < minLength) return null;
  const tokens: string[] = [];
  for (const token of normalised.split(" ")) {
    if (token && !tokens.includes(token)) tokens.push(token);
  }
  if (tokens.length === 0) return null;
  return { raw: bounded, normalised, tokens };
}

function appendIndexedForms(
  target: IndexedTextForm[],
  seen: Set<string>,
  rawValue: string,
) {
  const primary = normaliseSearchText(rawValue);
  if (primary && !seen.has(primary)) {
    seen.add(primary);
    target.push({ text: primary, words: primary.split(" ") });
  }
  if (rawValue.includes("-")) {
    const collapsed = normaliseSearchText(
      rawValue.replace(intraWordHyphenPattern, ""),
    );
    if (collapsed && !seen.has(collapsed)) {
      seen.add(collapsed);
      target.push({ text: collapsed, words: collapsed.split(" ") });
    }
  }
}

const TEXT_INDEX_CACHE_LIMIT = 4000;
const textIndexCache = new Map<string, IndexedText>();

export function indexSearchText(value: string): IndexedText {
  const cached = textIndexCache.get(value);
  if (cached) return cached;
  const forms: IndexedTextForm[] = [];
  const seen = new Set<string>();
  appendIndexedForms(forms, seen, value);
  const indexed: IndexedText = { forms };
  if (textIndexCache.size >= TEXT_INDEX_CACHE_LIMIT) {
    textIndexCache.clear();
  }
  textIndexCache.set(value, indexed);
  return indexed;
}

function matchTokenAgainstForm(
  token: string,
  isLast: boolean,
  form: IndexedTextForm,
): SearchMatchResult {
  if (form.words.includes(token)) return searchMatchTier.wholeWord;
  if (token.length === singleCharTokenLength) {
    if (!isLast) return searchMatchTier.none;
    return form.words.some((word) => word.startsWith(token))
      ? searchMatchTier.prefix
      : searchMatchTier.none;
  }
  if (token.length === shortPrefixTokenLength) {
    if (form.words.some((word) => word.startsWith(token))) {
      return searchMatchTier.prefix;
    }
    if (!latinOrDigitTokenPattern.test(token) && form.text.includes(token)) {
      return searchMatchTier.substring;
    }
    return searchMatchTier.none;
  }
  if (form.words.some((word) => word.startsWith(token))) {
    return searchMatchTier.prefix;
  }
  return form.text.includes(token)
    ? searchMatchTier.substring
    : searchMatchTier.none;
}

function matchForm(
  form: IndexedTextForm,
  query: ParsedSearchQuery,
): SearchMatchResult {
  if (form.text === query.normalised) return searchMatchTier.exact;
  let worstTier: SearchMatchTier = searchMatchTier.wholeWord;
  const lastIndex = query.tokens.length - 1;
  for (let i = 0; i < query.tokens.length; i++) {
    const tier = matchTokenAgainstForm(query.tokens[i]!, i === lastIndex, form);
    if (tier === searchMatchTier.none) return searchMatchTier.none;
    if (tier > worstTier) worstTier = tier;
  }
  return worstTier;
}

function resolveParsedQuery(
  query: ParsedSearchQuery | string | null | undefined,
  options?: { minLength?: number },
): ParsedSearchQuery | null {
  if (!query) return null;
  return typeof query === "string" ? parseSearchQuery(query, options) : query;
}

function matchBestForm(
  forms: readonly IndexedTextForm[],
  parsed: ParsedSearchQuery,
): SearchMatchResult {
  let best: SearchMatchResult = searchMatchTier.none;
  for (const form of forms) {
    const tier = matchForm(form, parsed);
    if (tier === searchMatchTier.exact) return searchMatchTier.exact;
    if (
      tier !== searchMatchTier.none &&
      (best === searchMatchTier.none || tier < best)
    ) {
      best = tier;
    }
  }
  return best;
}

export function matchTextSearch(
  target: string | IndexedText,
  query: ParsedSearchQuery | string | null | undefined,
  options?: { minLength?: number },
): SearchMatchResult {
  const parsed = resolveParsedQuery(query, options);
  if (!parsed) return searchMatchTier.none;
  const indexed = typeof target === "string" ? indexSearchText(target) : target;
  return matchBestForm(indexed.forms, parsed);
}

const familyAliases = servantSearchAliases.families.map(
  ({ name, aliases }) => ({
    name: normaliseSearchText(name),
    aliases: aliases.map(normaliseSearchText),
    rawAliases: aliases,
  }),
);

const familyAliasesByExactName = new Map<
  string,
  (typeof familyAliases)[number][]
>();
for (const family of familyAliases) {
  const list = familyAliasesByExactName.get(family.name) ?? [];
  list.push(family);
  familyAliasesByExactName.set(family.name, list);
}

const variantAliases = servantSearchAliases.variants.map(
  ({ name, className, rarity, aliases }) => ({
    name: normaliseSearchText(name),
    className: normaliseSearchText(servantClassLabel(className)),
    rarity,
    rawAliases: aliases,
  }),
);

const variantAliasesByName = new Map<
  string,
  (typeof variantAliases)[number][]
>();
for (const variant of variantAliases) {
  const list = variantAliasesByName.get(variant.name) ?? [];
  list.push(variant);
  variantAliasesByName.set(variant.name, list);
}

type SearchServant = Pick<
  TimelineSearchEntry["servants"][number],
  "id" | "name" | "rarity"
> & {
  className?: string | null;
};

type DisplayAliasServant = {
  id: number;
  name: string;
  className?: string | null;
  rarity?: number | null;
};

function matchesVariantAlias(
  variant: (typeof variantAliases)[number],
  normalisedClassName: string,
  rarity: number | null | undefined,
) {
  if (variant.className !== normalisedClassName) return false;
  if (variant.rarity !== undefined && rarity !== variant.rarity) return false;
  return true;
}

/**
 * Curated display aliases for a Servant (e.g. "Also known as" metadata and JSON-LD).
 * Prioritises per-Servant and variant-specific aliases ahead of exact-name family aliases,
 * excluding partial-word family replacements such as Altria -> Artoria.
 */
export function getServantDisplayAliases(
  servant: DisplayAliasServant,
  maxAliases?: number,
): string[] {
  const normalisedName = normaliseSearchText(servant.name);
  const normalisedClassName = servant.className
    ? normaliseSearchText(servantClassLabel(servant.className))
    : "";
  const raw: string[] = [];

  raw.push(...(servantSearchAliases.servants[servant.id] ?? []));

  const matchingVariants = variantAliasesByName.get(normalisedName);
  if (matchingVariants) {
    for (const variant of matchingVariants) {
      if (matchesVariantAlias(variant, normalisedClassName, servant.rarity)) {
        raw.push(...variant.rawAliases);
      }
    }
  }

  const exactFamilies = familyAliasesByExactName.get(normalisedName);
  if (exactFamilies) {
    for (const family of exactFamilies) {
      raw.push(...family.rawAliases);
    }
  }

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const alias of raw) {
    const key = normaliseSearchText(alias);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(alias);
    if (maxAliases !== undefined && unique.length >= maxAliases) break;
  }
  return unique;
}

type IndexedServant = {
  nameForms: readonly IndexedTextForm[];
  combinedForms: readonly IndexedTextForm[];
};

const SERVANT_INDEX_CACHE_LIMIT = 2000;
const servantIndexCache = new Map<string, IndexedServant>();

function getIndexedServant(servant: SearchServant): IndexedServant {
  const rawClassName = servant.className?.trim() ?? "";
  const normalisedClassLabel = rawClassName
    ? servantClassLabel(rawClassName)
    : "";
  const cacheKey = `${servant.id}|${servant.name}|${normalisedClassLabel}|${servant.rarity ?? ""}`;
  const cached = servantIndexCache.get(cacheKey);
  if (cached) return cached;

  const nameForms: IndexedTextForm[] = [];
  const seen = new Set<string>();
  appendIndexedForms(nameForms, seen, servant.name);

  const name = nameForms[0]?.text ?? "";
  const className = normalisedClassLabel
    ? normaliseSearchText(normalisedClassLabel)
    : "";

  // Padding enforces whole name-phrase boundaries without dynamic regexes.
  const padded = ` ${name} `;
  for (const family of familyAliases) {
    const phrase = ` ${family.name} `;
    if (!padded.includes(phrase)) continue;
    for (const alias of family.aliases) {
      const expanded = padded.replace(phrase, ` ${alias} `).trim();
      if (expanded && !seen.has(expanded)) {
        seen.add(expanded);
        nameForms.push({ text: expanded, words: expanded.split(" ") });
      }
    }
  }

  const matchingVariants = variantAliasesByName.get(name);
  if (matchingVariants) {
    for (const variant of matchingVariants) {
      if (matchesVariantAlias(variant, className, servant.rarity)) {
        for (const rawAlias of variant.rawAliases) {
          appendIndexedForms(nameForms, seen, rawAlias);
        }
      }
    }
  }

  for (const rawAlias of servantSearchAliases.servants[servant.id] ?? []) {
    appendIndexedForms(nameForms, seen, rawAlias);
  }

  const classWords = className ? className.split(" ") : [];
  const combinedForms: IndexedTextForm[] =
    classWords.length > 0
      ? nameForms.map((form) => ({
          text: `${form.text} ${className}`,
          words: [...form.words, ...classWords],
        }))
      : [];

  const indexed: IndexedServant = { nameForms, combinedForms };
  if (servantIndexCache.size >= SERVANT_INDEX_CACHE_LIMIT) {
    servantIndexCache.clear();
  }
  servantIndexCache.set(cacheKey, indexed);
  return indexed;
}

/** Match a Servant against a pre-parsed or raw query, returning a searchMatchTier value. */
export function matchServantSearch(
  servant: SearchServant,
  query: ParsedSearchQuery | string | null | undefined,
  options?: { minLength?: number },
): SearchMatchResult {
  const parsed = resolveParsedQuery(query, options);
  if (!parsed) return searchMatchTier.none;
  const indexed = getIndexedServant(servant);

  const nameTier = matchBestForm(indexed.nameForms, parsed);
  if (nameTier !== searchMatchTier.none) return nameTier;

  for (const form of indexed.combinedForms) {
    if (matchForm(form, parsed) !== searchMatchTier.none) {
      return searchMatchTier.substring;
    }
  }
  return searchMatchTier.none;
}

/** One matcher for both result inclusion and matching-name emphasis. */
export function servantMatchesSearch(
  servant: SearchServant,
  query: ParsedSearchQuery | string | null | undefined,
  options?: { minLength?: number },
) {
  return matchServantSearch(servant, query, options) !== searchMatchTier.none;
}

export function servantSearchQuery(servant: {
  name: string;
  className?: string | null;
}): string {
  const classLabel = servant.className
    ? servantClassLabel(servant.className)
    : "";
  if (
    !classLabel ||
    normaliseSearchText(servant.name).includes(normaliseSearchText(classLabel))
  ) {
    return servant.name;
  }
  return `${servant.name} ${classLabel}`;
}

export function searchTimelineEntries(
  entries: readonly TimelineSearchIndexedEntry[],
  query: string,
) {
  const parsed = parseSearchQuery(query);
  if (!parsed) return { results: [], hasMore: false };
  const matchesServant = (servant: SearchServant) =>
    matchServantSearch(servant, parsed) > 0;
  const rawMatches = entries
    .flatMap(({ pickups, ...entry }): TimelineSearchEntry[] => {
      if (
        pickups &&
        !isPaidBannerFormat(entry.format) &&
        entry.servants.some(matchesServant)
      ) {
        return pickups
          .filter((pickup) => pickup.servants.some(matchesServant))
          .map(({ id, ...pickup }) => ({
            ...entry,
            ...pickup,
            resultKey: `${entry.key}:pickup:${id}`,
            startsAtPrecision: "EXACT",
            endsAtPrecision: pickup.endsAt ? "EXACT" : null,
          }));
      }
      const matchesTitle = [entry.name, ...(entry.alternativeNames ?? [])].some(
        (label) => matchTextSearch(label, parsed) > 0,
      );
      return matchesTitle || entry.servants.some(matchesServant) ? [entry] : [];
    })
    .sort(
      (a, b) =>
        a.startsAt.getTime() - b.startsAt.getTime() ||
        (a.resultKey ?? a.key).localeCompare(b.resultKey ?? b.key),
    );
  const seenSignatures = new Set<string>();
  const matches: TimelineSearchEntry[] = [];
  for (const entry of rawMatches) {
    const baseSignature = `${entry.kind}|${normaliseSearchText(entry.name)}|${entry.startsAt.getTime()}|${entry.endsAt?.getTime() ?? ""}|${entry.format ?? "STANDARD"}`;
    const signature = isPaidBannerFormat(entry.format)
      ? baseSignature
      : `${baseSignature}|${entry.servants
          .map((servant) => servant.id)
          .sort((a, b) => a - b)
          .join(",")}`;
    if (seenSignatures.has(signature)) continue;
    seenSignatures.add(signature);
    matches.push(entry);
  }
  return {
    results: matches,
    hasMore: false,
  };
}
