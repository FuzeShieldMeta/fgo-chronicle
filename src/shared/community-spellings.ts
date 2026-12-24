import { normaliseSearchText } from "./timeline-search";

export const communitySpellingsStorageKey =
  "fgo-chronicle:community-spellings:v1";

/**
 * Purely visual community spelling overrides for rendered Servant names only.
 */
export const communityServantSpellings: readonly {
  readonly official: string;
  readonly community: string;
}[] = [
  { official: "Altria", community: "Artoria" },
  { official: "Tam Lin Gawain", community: "Barghest" },
  { official: "Tam Lin Tristan", community: "Baobhan Sith" },
  { official: "Tam Lin Lancelot", community: "Mélusine" },
  { official: "Aŋra Mainiiu", community: "Angra Mainyu" },
  { official: "Kukulcan", community: "Kukulkan" },
  { official: "Ptolemaîos", community: "Ptolemy" },
  { official: "Kōnstantînos XI", community: "Constantine XI" },
  { official: "Hephaistíon", community: "Hephaestion" },
  { official: "Attila the San(ta)", community: "Altera the San(ta)" },
  { official: "Brynhild", community: "Brynhildr" },
  { official: "Takeda Harunobu", community: "Takeda Shingen" },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const communityByOfficial = new Map(
  communityServantSpellings.map(({ official, community }) => [
    official,
    community,
  ]),
);

// Single-pass alternation ordered longest-first so compound phrases always win.
const combinedCommunityPattern = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${communityServantSpellings
    .map(({ official }) => escapeRegExp(official))
    .sort((a, b) => b.length - a.length)
    .join("|")})(?![\\p{L}\\p{N}])`,
  "gu",
);

export function parseCommunitySpellings(
  value: string | null | undefined,
): boolean {
  return value !== "false";
}

export function formatServantDisplayName(
  officialName: string,
  useCommunitySpellings: boolean,
): string {
  if (!useCommunitySpellings || !officialName) return officialName;
  return officialName.replace(
    combinedCommunityPattern,
    (match) => communityByOfficial.get(match) ?? match,
  );
}

/**
 * Builds the quiet secondary metadata line for /servants/[slug] without duplicating
 * the currently displayed Servant name.
 */
export function buildServantAliasSubtitle(input: {
  officialName: string;
  displayName: string;
  aliases: readonly string[];
  maxAliases?: number;
}): string | null {
  const { officialName, displayName, aliases, maxAliases = 4 } = input;
  const displayKey = normaliseSearchText(displayName);
  const filtered = aliases
    .filter((alias) => normaliseSearchText(alias) !== displayKey)
    .slice(0, maxAliases);

  const isTransformed = displayName !== officialName;
  const parts: string[] = [];
  if (filtered.length > 0) {
    parts.push(`Also known as: ${filtered.join(", ")}`);
  }
  if (isTransformed) {
    parts.push(`Official NA: ${officialName}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
