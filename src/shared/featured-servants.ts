import { normaliseFandomWikiUrl } from "./fandom-wiki.mjs";
import { servantClassLabel } from "./servant-class.mjs";
import {
  matchServantSearch,
  normaliseSearchText,
  parseSearchQuery,
  searchMatchTier,
  timelineSearchLimits,
  type ParsedSearchQuery,
} from "./timeline-search";

export function normaliseServantClassName(
  className: string | null | undefined,
): string {
  if (!className) return "";
  const trimmed = className.trim();
  if (!trimmed) return "";
  return servantClassLabel(trimmed);
}

export type FeaturedServant = {
  id: number;
  name: string;
  rarity: number | null;
  className?: string;
  thumbnailUrl?: string | null;
  atlasNaAvailable?: boolean | null;
  wikiUrl?: string | null;
};

export type ServantRosterFilters = {
  query: string;
  className: string;
  rarity: string;
};

export const emptyServantRosterFilters: ServantRosterFilters = {
  query: "",
  className: "",
  rarity: "",
};

export function hasServantRosterFilters(filters: ServantRosterFilters) {
  return Boolean(
    normaliseSearchText(filters.query) || filters.className || filters.rarity,
  );
}

export function servantMatchesRosterFilters(
  servant: FeaturedServant,
  filters: ServantRosterFilters,
  parsedQuery?: ParsedSearchQuery | null,
) {
  const className =
    normaliseServantClassName(servant.className) || "Unknown class";
  const resolvedQuery =
    parsedQuery !== undefined
      ? parsedQuery
      : parseSearchQuery(filters.query, {
          minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
        });
  const nameMatches =
    !resolvedQuery ||
    matchServantSearch({ ...servant, className }, resolvedQuery) !==
      searchMatchTier.none;
  return (
    nameMatches &&
    (!filters.className || className === filters.className) &&
    (!filters.rarity || String(servant.rarity) === filters.rarity)
  );
}

export function atlasAcademyServantUrl(
  id: number,
  atlasNaAvailable?: boolean | null,
): string {
  const region = atlasNaAvailable ? "NA" : "JP";
  return `https://apps.atlasacademy.io/db/${region}/servant/${id}`;
}

export function servantAtlasUrl(
  servant: Pick<FeaturedServant, "id" | "atlasNaAvailable">,
) {
  return `${atlasAcademyServantUrl(servant.id, servant.atlasNaAvailable)}/skill-1`;
}

export function formatDisambiguatedServantLabel(
  name: string,
  className?: string | null,
): string {
  const classLabel = normaliseServantClassName(className);
  if (!classLabel) return name;
  if (normaliseSearchText(name).includes(normaliseSearchText(classLabel))) {
    return name;
  }
  return `${name} (${classLabel})`;
}

export type ServantLinkPreference = "fandom" | "atlas";

export function servantExternalLink(
  servant: Pick<
    FeaturedServant,
    "id" | "name" | "className" | "atlasNaAvailable" | "wikiUrl"
  >,
  displayName?: string,
  preference: ServantLinkPreference = "atlas",
): {
  href: string;
  label: "Fandom Wiki" | "Atlas";
  ariaLabel: string;
  kind: "wiki" | "atlas";
} {
  const labelName = formatDisambiguatedServantLabel(
    displayName ?? servant.name,
    servant.className,
  );
  if (preference === "fandom") {
    const wikiUrl = normaliseFandomWikiUrl(servant.wikiUrl);
    if (wikiUrl) {
      return {
        href: wikiUrl,
        label: "Fandom Wiki",
        ariaLabel: `${labelName} - FGO Fandom Wiki (opens in a new tab)`,
        kind: "wiki",
      };
    }
  }
  return {
    href: servantAtlasUrl(servant),
    label: "Atlas",
    ariaLabel: `${labelName} - Atlas Academy (opens in a new tab)`,
    kind: "atlas",
  };
}

export const UNKNOWN_RARITY_RANK = -1;
const SHARED_SSR_SOLO_THRESHOLD = 3;

export function isEffectiveSoloRateUp(
  item: { soloRateUp: boolean; servant: { rarity: number | null } },
  featured: readonly {
    soloRateUp: boolean;
    servant: { rarity: number | null };
  }[],
): boolean {
  if (item.soloRateUp) return true;
  if (item.servant.rarity === 5) {
    const sharedSsrCount = featured.filter(
      (candidate) => !candidate.soloRateUp && candidate.servant.rarity === 5,
    ).length;
    if (sharedSsrCount >= SHARED_SSR_SOLO_THRESHOLD) return true;
  }
  return false;
}

export function compareServantsByDisplayName(
  a: { id: number; name: string },
  b: { id: number; name: string },
  formatName: (name: string) => string = (name) => name,
): number {
  return (
    formatName(a.name).localeCompare(formatName(b.name), "en") || a.id - b.id
  );
}

export function sortFeaturedServants<T extends FeaturedServant>(
  servants: readonly T[],
): T[] {
  return [...servants].sort(
    (a, b) =>
      (b.rarity ?? UNKNOWN_RARITY_RANK) - (a.rarity ?? UNKNOWN_RARITY_RANK) ||
      a.id - b.id,
  );
}

export function sortBannerFeaturedTargets<
  T extends {
    soloRateUp: boolean;
    servant: Pick<FeaturedServant, "id" | "rarity">;
  },
>(featured: readonly T[]): T[] {
  return [...featured].sort((a, b) => {
    const rarityDiff =
      (b.servant.rarity ?? UNKNOWN_RARITY_RANK) -
      (a.servant.rarity ?? UNKNOWN_RARITY_RANK);
    if (rarityDiff !== 0) return rarityDiff;
    const aSolo = isEffectiveSoloRateUp(a, featured) ? 1 : 0;
    const bSolo = isEffectiveSoloRateUp(b, featured) ? 1 : 0;
    if (aSolo !== bSolo) return bSolo - aSolo;
    return a.servant.id - b.servant.id;
  });
}

export function fitServantThumbnails({
  count,
  freeWidth,
  size,
  gap,
  overflowWidth,
}: {
  count: number;
  freeWidth: number;
  size: number;
  gap: number;
  overflowWidth: number;
}) {
  if (size <= 0 || freeWidth <= 0 || !Number.isFinite(freeWidth)) return 0;
  for (let visible = count; visible > 0; visible--) {
    const width =
      visible * size +
      (visible - 1) * gap +
      (visible < count ? gap + overflowWidth : 0);
    if (width <= freeWidth) return visible;
  }
  return 0;
}

export type ServantThumbnailGridFit = {
  count: number;
  size: number;
  columns: number;
  rows: number;
  width: number;
};

export function fitServantThumbnailGrid({
  count,
  freeWidth,
  availableHeight,
  minSize,
  claritySize,
  maxSize,
  gap,
  overflowWidth,
}: {
  count: number;
  freeWidth: number;
  availableHeight: number;
  minSize: number;
  claritySize?: number;
  maxSize: number;
  gap: number;
  overflowWidth: number;
}): ServantThumbnailGridFit {
  const empty: ServantThumbnailGridFit = {
    count: 0,
    size: 0,
    columns: 0,
    rows: 0,
    width: 0,
  };
  if (
    count <= 0 ||
    freeWidth <= 0 ||
    !Number.isFinite(freeWidth) ||
    !Number.isFinite(availableHeight) ||
    availableHeight < minSize ||
    maxSize < minSize ||
    minSize <= 0
  )
    return empty;

  const effectiveMaxSize = Math.min(maxSize, Math.floor(availableHeight));
  const effectiveMinSize = Math.max(
    minSize,
    Math.min(claritySize ?? minSize, effectiveMaxSize),
  );
  const maxRows = Math.min(
    count,
    Math.floor((availableHeight + gap) / (effectiveMinSize + gap)),
  );

  let best = empty;
  const consider = (candidate: ServantThumbnailGridFit) => {
    if (candidate.count <= 0) return;
    if (
      candidate.count > best.count ||
      (candidate.count === best.count && candidate.size > best.size) ||
      (candidate.count === best.count &&
        candidate.size === best.size &&
        candidate.rows < best.rows)
    )
      best = candidate;
  };

  const rowWidthFor = (items: number, size: number, hasOverflow: boolean) =>
    items * size +
    Math.max(0, items - 1) * gap +
    (hasOverflow ? (items > 0 ? gap : 0) + overflowWidth : 0);

  const visibleAt = (rows: number, size: number): ServantThumbnailGridFit => {
    const cols = Math.floor((freeWidth + gap) / (size + gap));
    if (cols <= 0) return empty;
    if (rows * cols >= count) {
      const neededCols = Math.ceil(count / rows);
      const usedRows = Math.ceil(count / neededCols);
      return {
        count,
        size,
        columns: neededCols,
        rows: usedRows,
        width: rowWidthFor(neededCols, size, false),
      };
    }
    const lastRowCols = Math.min(
      cols,
      Math.max(0, Math.floor((freeWidth - overflowWidth) / (size + gap))),
    );
    const visible = Math.min(count - 1, (rows - 1) * cols + lastRowCols);
    if (visible <= 0) return empty;
    const fullRows = Math.floor(visible / cols);
    const remainder = visible % cols;
    const actualRows = fullRows + (remainder > 0 || fullRows < rows ? 1 : 0);
    const firstRowWidth = rowWidthFor(
      actualRows > 1 ? cols : visible,
      size,
      actualRows === 1,
    );
    const lastRowWidth = rowWidthFor(
      actualRows > 1 ? remainder : visible,
      size,
      true,
    );
    const width = Math.max(firstRowWidth, lastRowWidth);
    if (width > freeWidth) return empty;
    return {
      count: visible,
      size,
      columns: cols,
      rows: actualRows,
      width,
    };
  };

  for (let rows = 1; rows <= maxRows; rows++) {
    const verticalMax = Math.min(
      effectiveMaxSize,
      Math.floor((availableHeight - (rows - 1) * gap) / rows),
    );
    if (verticalMax < effectiveMinSize) break;

    const colsAll = Math.ceil(count / rows);
    const widthMax = Math.floor((freeWidth - (colsAll - 1) * gap) / colsAll);
    const allSize = Math.min(verticalMax, widthMax);
    if (allSize >= effectiveMinSize) {
      const usedRows = Math.ceil(count / colsAll);
      consider({
        count,
        size: allSize,
        columns: colsAll,
        rows: usedRows,
        width: rowWidthFor(colsAll, allSize, false),
      });
      continue;
    }

    const atMin = visibleAt(rows, effectiveMinSize);
    if (atMin.count <= 0) continue;
    let chosen = atMin;
    for (let size = verticalMax; size > effectiveMinSize; size--) {
      const attempt = visibleAt(rows, size);
      if (attempt.count >= atMin.count) {
        chosen = attempt;
        break;
      }
    }
    consider(chosen);
  }

  return best;
}

export type StackedServantGridFit = {
  visibleCount: number;
  overflowCount: number;
  columns: number;
  rows: number;
  size: number;
  width: number;
};

export function fitStackedServantGrid({
  count,
  innerWidth,
  availableGridHeight,
  maxSize,
  minSize,
  gap,
}: {
  count: number;
  innerWidth: number;
  availableGridHeight: number;
  maxSize: number;
  minSize: number;
  gap: number;
}): StackedServantGridFit {
  const empty: StackedServantGridFit = {
    visibleCount: 0,
    overflowCount: 0,
    columns: 0,
    rows: 0,
    size: 0,
    width: 0,
  };
  if (
    count <= 0 ||
    !Number.isFinite(innerWidth) ||
    !Number.isFinite(availableGridHeight) ||
    innerWidth < minSize ||
    availableGridHeight < minSize ||
    maxSize < minSize ||
    minSize <= 0
  ) {
    return empty;
  }

  const size = Math.min(
    maxSize,
    Math.floor(availableGridHeight),
    Math.floor(innerWidth),
  );
  const columns = Math.floor((innerWidth + gap) / (size + gap));
  const rows = Math.floor((availableGridHeight + gap) / (size + gap));
  if (columns <= 0 || rows <= 0) return empty;

  const capacity = columns * rows;
  if (count <= capacity) {
    const usedColumns = Math.min(count, columns);
    return {
      visibleCount: count,
      overflowCount: 0,
      columns: usedColumns,
      rows: Math.ceil(count / columns),
      size,
      width: usedColumns * size + Math.max(0, usedColumns - 1) * gap,
    };
  }

  const visibleCount = Math.max(0, capacity - 1);
  const overflowCount = count - visibleCount;
  const usedColumns = Math.min(capacity, columns);
  return {
    visibleCount,
    overflowCount,
    columns: usedColumns,
    rows,
    size,
    width: usedColumns * size + Math.max(0, usedColumns - 1) * gap,
  };
}
