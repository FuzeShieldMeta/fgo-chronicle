import { isPaidBannerFormat, type BannerFormat } from "./banner-format";
import { servantClassLabel } from "./servant-class.mjs";
import { servantSearchAliases } from "./servant-search-aliases";

export const timelineSearchLimits = {
  minimumQueryCharacters: 2,
  maximumQueryCharacters: 100,
  maximumResults: 40,
  debounceMs: 250,
  availabilityRefreshMs: 60_000,
} as const;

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
  }[];
};

export type TimelineSearchPickup = Pick<
  TimelineSearchEntry,
  "startsAt" | "endsAt" | "servants"
> & { id: string };

export type TimelineSearchIndexedEntry = TimelineSearchEntry & {
  pickups?: readonly TimelineSearchPickup[];
};

export function normaliseSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const familyAliases = servantSearchAliases.families.map(
  ({ name, aliases }) => ({
    name: normaliseSearchText(name),
    aliases: aliases.map(normaliseSearchText),
  }),
);

type SearchServant = TimelineSearchEntry["servants"][number];

/** One matcher for both result inclusion and matching-name emphasis. */
export function servantMatchesSearch(servant: SearchServant, query: string) {
  const normalised = normaliseSearchText(query);
  if (normalised.length < timelineSearchLimits.minimumQueryCharacters)
    return false;
  const tokens = normalised.split(/\s+/u);
  const name = normaliseSearchText(servant.name);
  const candidates = [name];
  // Padding enforces whole name-phrase boundaries without dynamic regexes.
  for (const family of familyAliases) {
    const padded = ` ${name} `;
    const phrase = ` ${family.name} `;
    if (!padded.includes(phrase)) continue;
    for (const alias of family.aliases) {
      candidates.push(padded.replace(phrase, ` ${alias} `).trim());
    }
  }
  candidates.push(
    ...(servantSearchAliases.servants[servant.id] ?? []).map(
      normaliseSearchText,
    ),
  );
  const className = normaliseSearchText(servantClassLabel(servant.className));
  return candidates.some((candidate) =>
    tokens.every((token) => `${candidate} ${className}`.includes(token)),
  );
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
  const normalised = normaliseSearchText(query);
  if (normalised.length < timelineSearchLimits.minimumQueryCharacters)
    return { results: [], hasMore: false };
  const tokens = normalised.split(/\s+/u);
  const rawMatches = entries
    .flatMap(({ pickups, ...entry }): TimelineSearchEntry[] => {
      const matchesServant = (servant: SearchServant) =>
        servantMatchesSearch(servant, query);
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
        (label) => {
          const name = normaliseSearchText(label);
          return tokens.every((token) => name.includes(token));
        },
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
    results: matches.slice(0, timelineSearchLimits.maximumResults),
    hasMore: matches.length > timelineSearchLimits.maximumResults,
  };
}
