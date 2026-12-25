"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import Link from "next/link";
import { api } from "~/trpc/react";
import {
  defaultPaidSqCost,
  formatPoolOddsPercent,
  isPaidBannerFormat,
} from "~/shared/banner-format";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { useServantLinkPreference } from "~/app/_components/servant-link-preference-provider";
import {
  formatDisambiguatedServantLabel,
  normaliseServantClassName,
  servantExternalLink,
} from "~/shared/featured-servants";
import { servantPath } from "~/shared/servant-slug";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";
import {
  matchServantSearch,
  parseSearchQuery,
  searchMatchTier,
  servantMatchesSearch,
  timelineSearchLimits,
  type SearchMatchTier,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import { ServantThumbnail } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import {
  normaliseWishlistKey,
  type WishlistItem,
  type WishlistTier,
} from "../_lib/wishlist";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { PullEstimateFormatted } from "./timeline-pull-forecast";
import { standardSsrOdds, summonPityThreshold } from "../_lib/summon-cost";
import { resolveAutomaticSummonRate } from "../_lib/summon-rate";
import { timelineLayout } from "../_lib/timeline-layout-config";
import {
  scheduleStatusNames as statuses,
  formatInt,
  formatScheduleDate,
  shortTimeZoneLabel,
} from "../_lib/schedule-date";
import { calendarDayDistance, calendarDayKey } from "../_lib/schedule-layout";

export type TimelineSearchState = { query: string; expanded: string[] };

export type SearchPullSnapshot = {
  total: number;
  multis: number;
  singles: number;
  sq: number;
  tickets: number;
  fragments: number;
  fragmentsCounted: boolean;
  activeNow: boolean;
};

type SearchFormatFilter = "all" | "standard" | "paid";

const MATCHED_SERVANTS_CAP = 3;
const INLINE_MATCHED_SERVANTS_CAP = 3;
const GAP_STRIP_MIN_DAYS = 1;
const URGENT_ENDING_HOURS = 48;
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function formatRailParts(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "startsAtPrecision" | "endsAt" | "endsAtPrecision"
  >,
  now: Date,
  timeZone: string,
) {
  const effectiveZone =
    entry.startsAtPrecision === "DATE_ONLY" ? "UTC" : timeZone;
  const monthDay = new Intl.DateTimeFormat("en-US", {
    timeZone: effectiveZone,
    month: "short",
    day: "numeric",
  }).format(entry.startsAt);
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: effectiveZone,
    year: "numeric",
  }).format(entry.startsAt);

  const nowMs = now.getTime();
  const startMs = entry.startsAt.getTime();
  const endMs = entry.endsAt?.getTime() ?? null;

  let relative = "";
  let urgent = false;
  let ended = false;

  if (endMs !== null && endMs < nowMs) {
    relative = "Ended";
    ended = true;
  } else if (startMs <= nowMs) {
    if (endMs !== null) {
      const remainingMs = endMs - nowMs;
      if (remainingMs < URGENT_ENDING_HOURS * MS_PER_HOUR) {
        const hours = Math.floor(remainingMs / MS_PER_HOUR);
        if (hours >= 1) {
          relative = `Ends ${hours}h`;
        } else {
          const mins = Math.max(1, Math.ceil(remainingMs / (60 * 1000)));
          relative = `Ends ${mins}m`;
        }
        urgent = true;
      } else {
        relative = "Live now";
      }
    } else {
      relative = "Live now";
    }
  } else {
    const todayKey = calendarDayKey(now, "EXACT", timeZone);
    const startKey = calendarDayKey(
      entry.startsAt,
      entry.startsAtPrecision,
      timeZone,
    );
    const days = Math.max(1, calendarDayDistance(todayKey, startKey));
    relative = `In ${days}d`;
  }

  return { monthDay, year, relative, urgent, ended };
}

function formatDurationLine(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "startsAtPrecision" | "endsAt" | "endsAtPrecision"
  >,
  timeZone: string,
): string {
  if (!entry.endsAt) {
    const zone = entry.startsAtPrecision === "DATE_ONLY" ? "UTC" : timeZone;
    const startShort = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      month: "short",
      day: "numeric",
    }).format(entry.startsAt);
    return `Starts ${startShort}`;
  }
  const days = Math.max(
    1,
    Math.round(
      (entry.endsAt.getTime() - entry.startsAt.getTime()) / MS_PER_DAY,
    ),
  );
  const endZone =
    (entry.endsAtPrecision ?? "EXACT") === "DATE_ONLY" ? "UTC" : timeZone;
  const endShort = new Intl.DateTimeFormat("en-US", {
    timeZone: endZone,
    month: "short",
    day: "numeric",
  }).format(entry.endsAt);
  return `Runs ${days} ${days === 1 ? "day" : "days"} · Ends ${endShort}`;
}

function formatFullTimestampRange(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "startsAtPrecision" | "endsAt" | "endsAtPrecision"
  >,
  timeZone: string,
): string {
  const start = formatScheduleDate(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  if (!entry.endsAt) return start;
  const end = formatScheduleDate(
    entry.endsAt,
    entry.endsAtPrecision ?? "EXACT",
    timeZone,
  );
  return `${start} – ${end}`;
}

function currencyBreakdownParts(
  snapshot: SearchPullSnapshot,
): { text: string; negative?: boolean }[] {
  const breakdown = snapshot.singles
    ? `${snapshot.multis}m+${snapshot.singles}s`
    : `${snapshot.multis}m`;
  const parts: { text: string; negative?: boolean }[] = [
    { text: breakdown },
    {
      text: `${formatInt(snapshot.sq)} SQ`,
      negative: snapshot.sq < 0,
    },
    {
      text: `${formatInt(snapshot.tickets)} ${Math.abs(snapshot.tickets) === 1 ? "Ticket" : "Tickets"}`,
      negative: snapshot.tickets < 0,
    },
  ];
  if (snapshot.fragments !== 0) {
    parts.push({
      text: `${formatInt(snapshot.fragments)} ${Math.abs(snapshot.fragments) === 1 ? "Fragment" : "Fragments"}${snapshot.fragmentsCounted ? "" : " (not counted)"}`,
      negative: snapshot.fragments < 0,
    });
  }
  return parts;
}

function formatCurrencyBreakdown(snapshot: SearchPullSnapshot): string {
  return currencyBreakdownParts(snapshot)
    .map((part) => part.text)
    .join(" · ");
}

function formatPityLabel(pulls: number): string {
  const count = Math.floor(pulls / summonPityThreshold);
  return count >= 2 ? `Pity ×${count}` : "100% NP1 (Pity)";
}

function formatOddsPercent(odds: number, cap = 100): number {
  return Math.min(cap, Number((odds * 100).toFixed(1)));
}

function formatServantPaidPoolNote(
  entry: TimelineSearchEntry,
  servantId: number,
): string | null {
  if (!isPaidBannerFormat(entry.format) || !entry.paidPools?.length)
    return null;
  const matchedPool = entry.paidPools.find((pool) =>
    pool.servantIds.includes(servantId),
  );
  if (!matchedPool) return null;
  if (entry.format === "DESTINY_ORDER") {
    const k = entry.paidPools.length;
    return k > 0
      ? `${matchedPool.label} slot (1 in ${k} · ${formatPoolOddsPercent(k)})`
      : `${matchedPool.label} slot`;
  }
  const n = matchedPool.servantIds.length;
  return `${matchedPool.label} (1 in ${n} · ${formatPoolOddsPercent(n)})`;
}

function SearchServants({
  servants,
  entryName,
  onSelect,
  disabled = false,
  primary = false,
  matching = false,
}: {
  servants: TimelineSearchEntry["servants"];
  entryName: string;
  onSelect: () => void;
  disabled?: boolean;
  primary?: boolean;
  matching?: boolean;
}) {
  const { formatServantName } = useCommunitySpellings();
  const avatarSize = primary ? 64 : 40;
  return (
    <span className="timeline-search-servants">
      {servants.map((servant) => {
        const displayName = formatServantName(servant.name);
        const classLabel = normaliseServantClassName(servant.className);
        return (
          <span
            key={servant.id}
            className="timeline-search-servant"
            data-matching={matching ? "true" : undefined}
          >
            <button
              type="button"
              className="timeline-search-servant-link"
              data-other={primary ? undefined : "true"}
              disabled={disabled}
              aria-label={`Jump to ${entryName} (${displayName})`}
              onClick={onSelect}
            >
              <ServantThumbnail
                url={servant.thumbnailUrl}
                name={displayName}
                size={avatarSize}
                responsive={primary}
              />
              <span className="timeline-search-servant-body">
                <strong className="timeline-search-servant-name">
                  {displayName}
                </strong>
                {servant.rarity || classLabel ? (
                  <span className="timeline-search-servant-class">
                    {servant.rarity ? (
                      <span
                        className="timeline-rarity-tag"
                        data-rarity={servant.rarity}
                      >
                        ★{servant.rarity}
                      </span>
                    ) : null}
                    {classLabel ? <span>{classLabel}</span> : null}
                  </span>
                ) : null}
              </span>
            </button>
          </span>
        );
      })}
    </span>
  );
}

function computeRerunLabel(
  entry: TimelineSearchEntry,
  allBanners: readonly TimelineSearchEntry[],
  primaryServantId?: number,
  hasMore = false,
): string | null {
  if (entry.kind !== "BANNER" || !primaryServantId) return null;
  if (isPaidBannerFormat(entry.format)) return null;
  const entryStartMs = entry.startsAt.getTime();
  let earliestNextMs: number | null = null;
  for (const candidate of allBanners) {
    if (candidate.key === entry.key) continue;
    if (isPaidBannerFormat(candidate.format)) continue;
    const candidateMs = candidate.startsAt.getTime();
    if (candidateMs <= entryStartMs + MS_PER_DAY) continue;
    if (!candidate.servants.some((s) => s.id === primaryServantId)) continue;
    if (earliestNextMs === null || candidateMs < earliestNextMs) {
      earliestNextMs = candidateMs;
    }
  }
  if (earliestNextMs === null) {
    return hasMore ? null : "No known rerun in 2y";
  }
  const diffDays = Math.max(
    1,
    Math.round((earliestNextMs - entryStartMs) / MS_PER_DAY),
  );
  if (diffDays <= 13) {
    return `Next rerun in ${diffDays}d`;
  }
  if (diffDays <= 27) {
    const weeks = Math.max(2, Math.floor(diffDays / 7));
    return `Next rerun in ${weeks}w`;
  }
  const months = Math.max(1, Math.round(diffDays / 30));
  return `Next rerun ~${months} mo`;
}

type MatchedServantSummary = {
  servant: TimelineSearchEntry["servants"][number];
  matchTier: SearchMatchTier;
  count: number;
  firstIndex: number;
  nextStandardBanner: TimelineSearchEntry | null;
  nextPaidBanner: TimelineSearchEntry | null;
};

function collectMatchedServants(
  results: readonly TimelineSearchEntry[],
  query: string,
  scheduleStartDay: string,
  timeZone: string,
): MatchedServantSummary[] {
  const parsedQuery = parseSearchQuery(query);
  if (!parsedQuery) return [];
  const byId = new Map<number, MatchedServantSummary>();
  let order = 0;

  for (const entry of results) {
    const isBanner = entry.kind === "BANNER";
    const isPaid = isBanner && isPaidBannerFormat(entry.format);
    const ended = Boolean(
      entry.endsAt &&
      calendarDayKey(
        entry.endsAt,
        entry.endsAtPrecision ?? "DATE_ONLY",
        timeZone,
      ) < scheduleStartDay,
    );

    for (const servant of entry.servants) {
      const matchTier = matchServantSearch(servant, parsedQuery);
      if (matchTier === searchMatchTier.none) continue;
      let existing = byId.get(servant.id);
      if (!existing) {
        existing = {
          servant,
          matchTier,
          count: 0,
          firstIndex: order++,
          nextStandardBanner: null,
          nextPaidBanner: null,
        };
        byId.set(servant.id, existing);
      } else {
        if (matchTier < existing.matchTier) {
          existing.matchTier = matchTier;
        }
        if (existing.servant.rarity == null && servant.rarity != null) {
          existing.servant = { ...existing.servant, rarity: servant.rarity };
        }
        if (
          existing.servant.atlasNaAvailable === undefined &&
          servant.atlasNaAvailable !== undefined
        ) {
          existing.servant = {
            ...existing.servant,
            atlasNaAvailable: servant.atlasNaAvailable,
          };
        }
      }
      existing.count += 1;
      if (isBanner && !ended) {
        if (isPaid) {
          if (
            !existing.nextPaidBanner ||
            entry.startsAt.getTime() <
              existing.nextPaidBanner.startsAt.getTime()
          ) {
            existing.nextPaidBanner = entry;
          }
        } else if (
          !existing.nextStandardBanner ||
          entry.startsAt.getTime() <
            existing.nextStandardBanner.startsAt.getTime()
        ) {
          existing.nextStandardBanner = entry;
        }
      }
    }
  }

  return [...byId.values()].sort((a, b) => {
    if (a.matchTier !== b.matchTier) return a.matchTier - b.matchTier;
    const aTime =
      a.nextStandardBanner?.startsAt.getTime() ?? Number.POSITIVE_INFINITY;
    const bTime =
      b.nextStandardBanner?.startsAt.getTime() ?? Number.POSITIVE_INFINITY;
    if (aTime !== bTime) return aTime - bTime;
    const aRarity = a.servant.rarity ?? 0;
    const bRarity = b.servant.rarity ?? 0;
    if (aRarity !== bRarity) return bRarity - aRarity;
    return a.servant.name.localeCompare(b.servant.name);
  });
}

function MatchedServantSummaryBox({
  servants,
  now,
  timeZone,
  focusedServantId,
  onToggleFocusServant,
}: {
  servants: readonly MatchedServantSummary[];
  now: Date;
  timeZone: string;
  focusedServantId: number | null;
  onToggleFocusServant: (servantId: number) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const { preference: servantLinkPreference } = useServantLinkPreference();
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? servants : servants.slice(0, MATCHED_SERVANTS_CAP);
  const hasOverflow = servants.length > MATCHED_SERVANTS_CAP;
  const showFilterButton = servants.length > 1;

  return (
    <section
      className="timeline-matched-servants"
      aria-label={
        servants.length === 1 ? "Matched servant" : "Matched servants"
      }
    >
      <div className="timeline-search-section-label">
        <span>MATCHED SERVANTS ({servants.length})</span>
      </div>
      <div className="timeline-matched-servants-box">
        {visible.map(({ servant, nextStandardBanner, nextPaidBanner }) => {
          const classLabel = normaliseServantClassName(servant.className);
          const disambiguatedName = formatDisambiguatedServantLabel(
            formatServantName(servant.name),
            servant.className,
          );
          const externalLink = servantExternalLink(
            servant,
            formatServantName(servant.name),
            servantLinkPreference,
          );
          const nowMs = now.getTime();
          const todayKey = calendarDayKey(now, "EXACT", timeZone);
          const nextStandardDate = nextStandardBanner
            ? new Intl.DateTimeFormat("en-US", {
                timeZone:
                  nextStandardBanner.startsAtPrecision === "DATE_ONLY"
                    ? "UTC"
                    : timeZone,
                month: "short",
                day: "numeric",
                year: "numeric",
              }).format(nextStandardBanner.startsAt)
            : null;
          const nextStandardDays = nextStandardBanner
            ? nextStandardBanner.startsAt.getTime() <= nowMs
              ? 0
              : Math.max(
                  1,
                  calendarDayDistance(
                    todayKey,
                    calendarDayKey(
                      nextStandardBanner.startsAt,
                      nextStandardBanner.startsAtPrecision,
                      timeZone,
                    ),
                  ),
                )
            : null;
          const earlierPaidDays =
            nextStandardBanner &&
            nextPaidBanner &&
            nextPaidBanner.startsAt.getTime() <
              nextStandardBanner.startsAt.getTime()
              ? nextPaidBanner.startsAt.getTime() <= nowMs
                ? 0
                : Math.max(
                    1,
                    calendarDayDistance(
                      todayKey,
                      calendarDayKey(
                        nextPaidBanner.startsAt,
                        nextPaidBanner.startsAtPrecision,
                        timeZone,
                      ),
                    ),
                  )
              : null;
          const earlierPaidLabel =
            nextPaidBanner?.format === "DESTINY_ORDER"
              ? "Destiny Order"
              : "Lucky Bag";

          const displayName = formatServantName(servant.name);
          return (
            <div key={servant.id} className="timeline-matched-servant-row">
              <ServantThumbnail
                url={servant.thumbnailUrl}
                name={displayName}
                size={78}
                responsive
              />
              <div className="timeline-matched-servant-info">
                <div className="timeline-matched-servant-title-row">
                  <strong className="timeline-matched-servant-name">
                    {displayName}
                  </strong>
                  {servant.rarity || classLabel ? (
                    <span className="timeline-matched-servant-class">
                      {servant.rarity ? (
                        <span
                          className="timeline-rarity-tag"
                          data-rarity={servant.rarity}
                        >
                          ★{servant.rarity}
                        </span>
                      ) : null}
                      {classLabel ? <span>{classLabel}</span> : null}
                    </span>
                  ) : null}
                </div>
                <p className="timeline-matched-servant-meta">
                  {nextStandardBanner && nextStandardDate ? (
                    <>
                      Next pickup: {nextStandardDate}
                      {nextStandardDays === 0
                        ? " (Live)"
                        : ` (${nextStandardDays}d)`}
                      {earlierPaidDays !== null ? (
                        <span className="timeline-search-gold-note timeline-search-gold-subline">
                          + {earlierPaidLabel}
                          {earlierPaidDays === 0
                            ? " now"
                            : ` in ${earlierPaidDays}d`}
                        </span>
                      ) : null}
                    </>
                  ) : nextPaidBanner ? (
                    "Next pickup: Paid SQ only in next 2y"
                  ) : (
                    "No upcoming banners in next 2y"
                  )}
                </p>
                <div className="timeline-matched-servant-links">
                  {showFilterButton ? (
                    <button
                      type="button"
                      className="timeline-matched-servant-btn timeline-matched-servant-btn-filter"
                      aria-pressed={focusedServantId === servant.id}
                      aria-label={
                        focusedServantId === servant.id
                          ? `Clear banner filter for ${disambiguatedName}`
                          : `Filter banners to ${disambiguatedName}`
                      }
                      onClick={() => onToggleFocusServant(servant.id)}
                    >
                      {focusedServantId === servant.id
                        ? "Filtered ✓"
                        : "Filter"}
                    </button>
                  ) : null}
                  <Link
                    className="timeline-matched-servant-btn timeline-matched-servant-btn-primary"
                    href={servantPath(servant.id, servant.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${disambiguatedName} profile (opens in a new tab)`}
                  >
                    Profile
                  </Link>
                  <ServantShareButton
                    servantId={servant.id}
                    servantName={servant.name}
                    displayName={disambiguatedName}
                    variant="pill"
                    label="Share"
                    className="timeline-matched-servant-btn"
                  />
                  <a
                    className="timeline-matched-servant-btn btn-external-quiet"
                    href={externalLink.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={externalLink.ariaLabel}
                  >
                    {externalLink.label} <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </div>
            </div>
          );
        })}
        {hasOverflow ? (
          <button
            type="button"
            className="timeline-matched-servants-toggle"
            onClick={() => setShowAll((prev) => !prev)}
          >
            {showAll ? "Show fewer" : `Show all ${servants.length} servants`}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function SaveTierMenu({
  entryName,
  tier,
  onSelectTier,
}: {
  entryName: string;
  tier: WishlistTier | null;
  onSelectTier: (tier: WishlistTier | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const menuItems = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"], [role="menuitem"]',
    );
    const preferred =
      menuRef.current?.querySelector<HTMLButtonElement>(
        '[aria-checked="true"]',
      ) ?? menuItems?.[0];
    preferred?.focus();

    function handleOutside(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
        return;
      }
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleOutside, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleOutside, true);
    };
  }, [open]);

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"], [role="menuitem"]',
      ) ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (event.key === "ArrowUp") {
      nextIndex =
        currentIndex < 0
          ? items.length - 1
          : (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    } else if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    items[nextIndex]?.focus();
  }

  function chooseTier(next: WishlistTier | null) {
    onSelectTier(next);
    setOpen(false);
    triggerRef.current?.focus();
  }

  const label =
    tier === "MUST_PULL"
      ? "★ Must-Pull"
      : tier === "MAYBE"
        ? "◇ Maybe"
        : "☆ Save";

  return (
    <div className="timeline-search-save-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="timeline-search-save-button"
        data-tier={tier ?? "none"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          tier
            ? `Change saved priority for ${entryName} (currently ${tier === "MUST_PULL" ? "Must-Pull" : "Maybe"})`
            : `Save ${entryName} to wishlist`
        }
        onClick={() => setOpen((prev) => !prev)}
      >
        {label}
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="timeline-search-save-popover"
          role="menu"
          aria-label={`Save priority for ${entryName}`}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitemradio"
            aria-checked={tier === "MUST_PULL"}
            className="timeline-search-save-option"
            data-option="MUST_PULL"
            onClick={() => chooseTier("MUST_PULL")}
          >
            ★ Must-Pull
          </button>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={tier === "MAYBE"}
            className="timeline-search-save-option"
            data-option="MAYBE"
            onClick={() => chooseTier("MAYBE")}
          >
            ◇ Maybe
          </button>
          {tier ? (
            <button
              type="button"
              role="menuitem"
              className="timeline-search-save-option timeline-search-save-remove"
              onClick={() => chooseTier(null)}
            >
              Remove
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function TimelineSearchResult({
  entry,
  query,
  timeZone,
  disabled,
  opening = false,
  failed = false,
  now,
  expanded,
  onExpandedChange,
  onSelect,
  onPlan,
  wishlistTier,
  onSetTier,
  onToggleWishlist,
  pullEstimate,
  pullSnapshot,
  planned = false,
  rerunLabel,
  showServantShare = true,
  ended = false,
}: {
  entry: TimelineSearchEntry;
  query: string;
  timeZone: string;
  disabled: boolean;
  pullEstimate?: string;
  pullSnapshot?: SearchPullSnapshot;
  planned?: boolean;
  rerunLabel?: string | null;
  opening?: boolean;
  failed?: boolean;
  now: Date;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onSelect: () => void;
  onPlan?: (servantId?: number) => void;
  wishlistTier?: WishlistTier | null;
  onSetTier?: (tier: WishlistTier | null) => void;
  onToggleWishlist?: () => void;
  showServantShare?: boolean;
  ended?: boolean;
}) {
  const [showExactDates, setShowExactDates] = useState(false);
  const [showCurrencyBreakdown, setShowCurrencyBreakdown] = useState(false);
  const [showMatchingPools, setShowMatchingPools] = useState(false);
  const [showAllMatching, setShowAllMatching] = useState(false);
  const pullsWrapRef = useRef<HTMLDivElement>(null);
  const poolsWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showCurrencyBreakdown && !showMatchingPools) return;
    function handleDismiss(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          event.stopPropagation();
          setShowCurrencyBreakdown(false);
          setShowMatchingPools(false);
        }
        return;
      }
      if (
        showCurrencyBreakdown &&
        pullsWrapRef.current &&
        !pullsWrapRef.current.contains(event.target as Node)
      ) {
        setShowCurrencyBreakdown(false);
      }
      if (
        showMatchingPools &&
        poolsWrapRef.current &&
        !poolsWrapRef.current.contains(event.target as Node)
      ) {
        setShowMatchingPools(false);
      }
    }
    document.addEventListener("mousedown", handleDismiss);
    document.addEventListener("keydown", handleDismiss);
    return () => {
      document.removeEventListener("mousedown", handleDismiss);
      document.removeEventListener("keydown", handleDismiss);
    };
  }, [showCurrencyBreakdown, showMatchingPools]);

  const { formatServantName } = useCommunitySpellings();
  const parsedQuery = useMemo(() => parseSearchQuery(query), [query]);
  const matching = entry.servants.filter((servant) =>
    servantMatchesSearch(servant, parsedQuery),
  );
  const matchingIds = new Set(matching.map((servant) => servant.id));
  const isPaid = entry.kind === "BANNER" && isPaidBannerFormat(entry.format);
  const matchedPaidPools =
    isPaid && matching.length > 0 && entry.paidPools?.length
      ? entry.paidPools.filter((pool) =>
          pool.servantIds.some((id) => matchingIds.has(id)),
        )
      : [];
  const matchedPaidPoolServantIds =
    matchedPaidPools.length > 0
      ? new Set(matchedPaidPools.flatMap((pool) => pool.servantIds))
      : null;
  const others = entry.servants.filter(
    (servant) =>
      !matchingIds.has(servant.id) &&
      (!matchedPaidPoolServantIds || matchedPaidPoolServantIds.has(servant.id)),
  );
  const visibleMatching = showAllMatching
    ? matching
    : matching.slice(0, INLINE_MATCHED_SERVANTS_CAP);
  const hiddenMatchingCount = matching.length - visibleMatching.length;
  const preview = matching.length
    ? visibleMatching
    : others.slice(0, timelineLayout.servantSearchPreviewCount);
  const remaining = matching.length ? others : others.slice(preview.length);
  const primaryServantId = matching[0]?.id ?? entry.servants[0]?.id;

  const rail = formatRailParts(entry, now, timeZone);
  const isEnded = ended || rail.ended;
  const isFourStarOnlyMatch =
    !isPaid &&
    matching.length > 0 &&
    matching.every((servant) => servant.rarity === 4);
  const bannerSrCount = isFourStarOnlyMatch
    ? Math.max(
        1,
        entry.servants.filter((servant) => servant.rarity === 4).length,
      )
    : 0;
  const fourStarRate = isFourStarOnlyMatch
    ? resolveAutomaticSummonRate({
        rarity: 4,
        soloRateUp: bannerSrCount <= 1,
        sharedCount: bannerSrCount,
      })
    : null;
  const pityTier =
    !isEnded && !isPaid && pullSnapshot && !fourStarRate
      ? Math.min(5, Math.floor(pullSnapshot.total / summonPityThreshold))
      : 0;
  const isPityReady = pityTier >= 1;
  const spineState = isEnded ? "ended" : isPaid ? "paid" : "standard";

  const durationLine = formatDurationLine(entry, timeZone);
  const exactTimestampRange = formatFullTimestampRange(entry, timeZone);

  const paidMeta = (() => {
    if (!isPaid) return null;
    const cost = entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 15;
    const costLabel = `${cost} Paid SQ`;
    const multiRollPrefix =
      entry.paidMaxSummons && entry.paidMaxSummons > 1
        ? `Up to ${entry.paidMaxSummons} rolls`
        : null;
    const pools = entry.paidPools ?? [];
    const servantPoolDetails = matching.flatMap((servant) => {
      const note = formatServantPaidPoolNote(entry, servant.id);
      return note
        ? [{ servantName: formatServantName(servant.name), note }]
        : [];
    });
    const uniqueNotes = [
      ...new Set(servantPoolDetails.map((item) => item.note)),
    ];
    if (uniqueNotes.length === 1) {
      return {
        costLabel,
        multiRollPrefix,
        inlineNote: uniqueNotes[0]!,
        multiPools: null,
      };
    }
    if (uniqueNotes.length > 1) {
      return {
        costLabel,
        multiRollPrefix,
        inlineNote: null,
        multiPools: {
          count: uniqueNotes.length,
          details: servantPoolDetails,
        },
      };
    }
    const fallbackNote =
      entry.format === "DESTINY_ORDER"
        ? pools.length > 0
          ? `Pick ${pools.length} SSRs (${formatPoolOddsPercent(pools.length)} each)`
          : "Destiny Order"
        : multiRollPrefix
          ? null
          : "1 guaranteed SSR";
    return {
      costLabel,
      multiRollPrefix,
      inlineNote: fallbackNote,
      multiPools: null,
    };
  })();

  const handleSaveTier =
    onSetTier ??
    (onToggleWishlist
      ? () => {
          onToggleWishlist();
        }
      : undefined);

  const paidButtonLabel =
    entry.format === "DESTINY_ORDER"
      ? "View slots"
      : paidMeta?.multiPools && paidMeta.multiPools.count > 1
        ? "View pools"
        : "View pool";

  const disclosureScope: "pool" | "slot" | "standard" =
    matchedPaidPools.length > 0
      ? entry.format === "DESTINY_ORDER"
        ? "slot"
        : entry.format === "LUCKY_BAG"
          ? "pool"
          : "standard"
      : "standard";
  const otherServantsId = `search-others-${(entry.resultKey ?? entry.key).replace(/[^a-zA-Z0-9_-]/g, "-")}`;

  const hasActions =
    entry.kind === "BANNER" &&
    ((showServantShare && matching.length > 0) ||
      (!isEnded && (Boolean(handleSaveTier) || isPaid || Boolean(onPlan))));
  const showFooter = hasActions || remaining.length > 0;

  const actionControls = hasActions ? (
    <div className="timeline-search-card-actions">
      {showServantShare && matching[0] ? (
        <ServantShareButton
          servantId={matching[0].id}
          servantName={matching[0].name}
          variant="icon"
        />
      ) : null}
      {!isEnded && entry.kind === "BANNER" && handleSaveTier ? (
        <SaveTierMenu
          entryName={entry.name}
          tier={wishlistTier ?? null}
          onSelectTier={handleSaveTier}
        />
      ) : null}
      {!isEnded && entry.kind === "BANNER" && isPaid ? (
        <button
          type="button"
          className="timeline-primary-button timeline-search-plan-button"
          disabled={disabled}
          onClick={onSelect}
          aria-label={`${paidButtonLabel} for ${entry.name}`}
        >
          {paidButtonLabel}
        </button>
      ) : !isEnded && entry.kind === "BANNER" && onPlan ? (
        <button
          type="button"
          className="timeline-primary-button timeline-search-plan-button"
          data-planned={planned ? "true" : undefined}
          disabled={disabled}
          onClick={() => onPlan(primaryServantId)}
          aria-label={
            planned
              ? `Edit summon plan on ${entry.name}`
              : `Plan summons on ${entry.name}`
          }
        >
          {planned ? "Edit plan" : "Plan"}
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <li
      className="timeline-search-result-row timeline-search-swiss-row"
      data-spine={spineState}
      data-kind={entry.kind}
    >
      <div className="timeline-search-date-rail" aria-hidden="true">
        <span className="timeline-search-rail-day">{rail.monthDay}</span>
        <span className="timeline-search-rail-year">{rail.year}</span>
        <span
          className="timeline-search-rail-rel"
          data-urgent={rail.urgent ? "true" : undefined}
          data-ended={isEnded ? "true" : undefined}
        >
          {rail.relative}
        </span>
      </div>

      <div className="timeline-search-spine-col" aria-hidden="true">
        <span className="timeline-search-spine-dot" data-spine={spineState} />
      </div>

      <div className="timeline-search-content-col">
        <button
          type="button"
          className="timeline-search-result"
          disabled={disabled}
          data-opening={opening ? "true" : undefined}
          aria-busy={opening || undefined}
          onClick={onSelect}
        >
          <span className="timeline-search-card-header">
            <strong className="timeline-search-result-title">
              {entry.name}
              {hasJapaneseScheduleTitle(entry.name) ? (
                <>
                  {" "}
                  <span className="timeline-jp-title" title="Japanese title">
                    JP
                  </span>
                </>
              ) : null}
            </strong>
            <span
              className="sheet-pill timeline-search-result-status"
              data-tone={entry.status === "OFFICIAL" ? "positive" : undefined}
              data-status={entry.status}
            >
              {statuses[entry.status]}
            </span>
          </span>
        </button>

        <div className="timeline-search-duration-row">
          <div className="timeline-search-duration-line">
            <button
              type="button"
              className="timeline-search-disclosure"
              title={exactTimestampRange}
              aria-expanded={showExactDates}
              onClick={() => setShowExactDates((prev) => !prev)}
            >
              {durationLine}
            </button>
            {rerunLabel && !isPaid ? (
              <>
                <span
                  className="timeline-search-duration-sep"
                  aria-hidden="true"
                >
                  ·
                </span>
                <span className="timeline-search-rerun-note">{rerunLabel}</span>
              </>
            ) : null}
          </div>
          {showExactDates ? (
            <p className="timeline-search-disclosure-detail">
              {exactTimestampRange}
            </p>
          ) : null}
        </div>

        {!isEnded && paidMeta ? (
          <div
            className="timeline-search-odds-row"
            ref={poolsWrapRef}
            onMouseLeave={() => setShowMatchingPools(false)}
          >
            <span className="timeline-search-gold-pill">
              {paidMeta.costLabel}
            </span>
            {paidMeta.multiRollPrefix ? (
              <span className="timeline-search-odds-note">
                {paidMeta.multiRollPrefix}
                {paidMeta.inlineNote || paidMeta.multiPools ? " ·" : ""}
              </span>
            ) : null}
            {paidMeta.inlineNote ? (
              <span className="timeline-search-paid-pool-inline">
                {paidMeta.inlineNote}
              </span>
            ) : paidMeta.multiPools ? (
              <>
                <button
                  type="button"
                  className="timeline-search-disclosure timeline-search-paid-pool-trigger"
                  aria-expanded={showMatchingPools}
                  onClick={() => setShowMatchingPools((prev) => !prev)}
                  onMouseEnter={() => setShowMatchingPools(true)}
                  onFocus={() => setShowMatchingPools(true)}
                  onBlur={(event) => {
                    if (!poolsWrapRef.current?.contains(event.relatedTarget)) {
                      setShowMatchingPools(false);
                    }
                  }}
                >
                  {paidMeta.multiPools.count} matching pools
                </button>
                {showMatchingPools ? (
                  <span
                    className="timeline-search-pulls-breakdown"
                    role="status"
                  >
                    {paidMeta.multiPools.details
                      .map((item) => `${item.servantName}: ${item.note}`)
                      .join(" · ")}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        ) : !isEnded && pullSnapshot ? (
          <div
            className="timeline-search-odds-row"
            ref={pullsWrapRef}
            onMouseLeave={() => setShowCurrencyBreakdown(false)}
          >
            <button
              type="button"
              className="timeline-search-disclosure timeline-search-pulls-trigger"
              aria-expanded={showCurrencyBreakdown}
              onClick={() => setShowCurrencyBreakdown((prev) => !prev)}
              onMouseEnter={() => setShowCurrencyBreakdown(true)}
              onFocus={() => setShowCurrencyBreakdown(true)}
              onBlur={(event) => {
                if (!pullsWrapRef.current?.contains(event.relatedTarget)) {
                  setShowCurrencyBreakdown(false);
                }
              }}
            >
              <strong>
                {formatInt(pullSnapshot.total)}{" "}
                {pullSnapshot.total === 1 ? "pull" : "pulls"}
              </strong>
            </button>
            <span className="timeline-search-odds-sep" aria-hidden="true">
              ·
            </span>
            {fourStarRate ? (
              <span className="timeline-search-odds-inline">
                ~
                {formatOddsPercent(
                  standardSsrOdds(
                    pullSnapshot.total,
                    fourStarRate.rate,
                    Number.POSITIVE_INFINITY,
                  ),
                  99.9,
                )}
                % NP1 SR
              </span>
            ) : isPityReady ? (
              <span
                className="timeline-search-pity-inline"
                data-pity-tier={pityTier}
              >
                {formatPityLabel(pullSnapshot.total)}
                {isFourStarOnlyMatch ? " (banner ★5)" : ""}
              </span>
            ) : (
              <span className="timeline-search-odds-inline">
                ~{formatOddsPercent(standardSsrOdds(pullSnapshot.total))}% NP1
                {isFourStarOnlyMatch ? " (banner ★5)" : ""}
              </span>
            )}
            {showCurrencyBreakdown ? (
              <span
                className="timeline-search-pulls-breakdown"
                role="status"
                aria-label={formatCurrencyBreakdown(pullSnapshot)}
              >
                {currencyBreakdownParts(pullSnapshot).map((part, i) => (
                  <Fragment key={part.text}>
                    {i > 0 ? (
                      <span
                        className="timeline-search-popover-sep"
                        aria-hidden="true"
                      >
                        {" · "}
                      </span>
                    ) : null}
                    <span
                      className={
                        part.negative
                          ? "timeline-search-negative-currency"
                          : undefined
                      }
                    >
                      {part.text}
                    </span>
                  </Fragment>
                ))}
              </span>
            ) : null}
          </div>
        ) : !isEnded && pullEstimate ? (
          <div className="timeline-search-odds-row">
            <span className="timeline-pull-estimate">
              <PullEstimateFormatted text={pullEstimate} />
            </span>
          </div>
        ) : null}

        {preview.length ? (
          <div className="timeline-search-servants-block">
            <SearchServants
              servants={preview}
              entryName={entry.name}
              onSelect={onSelect}
              disabled={disabled}
              primary
              matching={matching.length > 0}
            />
            {hiddenMatchingCount > 0 ? (
              <button
                type="button"
                className="timeline-search-more-matching"
                onClick={() => setShowAllMatching(true)}
              >
                + {hiddenMatchingCount} more matching{" "}
                {hiddenMatchingCount === 1 ? "servant" : "servants"}
              </button>
            ) : showAllMatching &&
              matching.length > INLINE_MATCHED_SERVANTS_CAP ? (
              <button
                type="button"
                className="timeline-search-more-matching"
                onClick={() => setShowAllMatching(false)}
              >
                Show fewer matching servants
              </button>
            ) : null}
          </div>
        ) : null}

        {showFooter ? (
          <div className="timeline-search-card-footer">
            {remaining.length > 0 ? (
              <button
                type="button"
                className="timeline-search-other-toggle"
                aria-expanded={expanded}
                aria-controls={otherServantsId}
                onClick={() => onExpandedChange(!expanded)}
              >
                <span
                  className="timeline-search-other-chevron"
                  aria-hidden="true"
                >
                  {expanded ? "▾" : "▸"}
                </span>
                <span className="timeline-search-toggle-full">
                  {expanded ? "Hide" : "Show"} {remaining.length}{" "}
                  {disclosureScope === "pool"
                    ? remaining.length === 1
                      ? "other in pool"
                      : "others in pool"
                    : disclosureScope === "slot"
                      ? remaining.length === 1
                        ? "other in slot"
                        : "others in slot"
                      : `other ${remaining.length === 1 ? "servant" : "servants"}`}
                </span>
                <span className="timeline-search-toggle-short">
                  {expanded
                    ? "Hide"
                    : `+${remaining.length} ${disclosureScope === "pool" ? "in pool" : disclosureScope === "slot" ? "in slot" : remaining.length === 1 ? "other" : "others"}`}
                </span>
              </button>
            ) : null}
            {actionControls}
          </div>
        ) : null}

        {opening ? (
          <p className="timeline-search-row-message" role="status">
            Opening {entry.kind === "BANNER" ? "campaign" : "event"}…
          </p>
        ) : null}
        {failed ? (
          <p className="timeline-search-row-message" role="alert">
            Could not open this result. Select it again to retry.
          </p>
        ) : null}
        {remaining.length > 0 && expanded ? (
          <div id={otherServantsId} className="timeline-search-other-servants">
            <SearchServants
              servants={remaining}
              entryName={entry.name}
              onSelect={onSelect}
              disabled={disabled}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function TimelineSearchDetails({
  scheduleStartDay,
  timeZone,
  onSelect,
  onPlan,
  wishlist,
  onSetWishlistTier,
  onBack,
  onClose,
  state,
  onStateChange,
  scrollPosition,
  pullEstimateForEntry,
  pullSnapshotForEntry,
  plannedBannerKeys,
}: {
  scheduleStartDay: string;
  timeZone: string;
  onSelect: (entry: TimelineSearchEntry) => Promise<void>;
  onPlan?: (entry: TimelineSearchEntry, servantId?: number) => Promise<void>;
  wishlist?: readonly WishlistItem[];
  onSetWishlistTier?: (
    item: Omit<WishlistItem, "tier">,
    tier: WishlistTier | null,
  ) => void;
  onBack?: () => void;
  onClose: () => void;
  state: TimelineSearchState;
  onStateChange: Dispatch<SetStateAction<TimelineSearchState>>;
  scrollPosition: RefObject<number>;
  pullEstimateForEntry?: (entry: TimelineSearchEntry) => string | undefined;
  pullSnapshotForEntry?: (
    entry: TimelineSearchEntry,
  ) => SearchPullSnapshot | undefined;
  plannedBannerKeys?: ReadonlySet<string>;
}) {
  const query = state.query;
  const [debounced, setDebounced] = useState(query.trim());
  const [selecting, setSelecting] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [formatFilter, setFormatFilter] = useState<SearchFormatFilter>("all");
  const [focusedServantId, setFocusedServantId] = useState<number | null>(null);
  const [visibleBannerLimit, setVisibleBannerLimit] = useState<number>(
    timelineSearchLimits.initialVisibleResults,
  );
  const [isScrolled, setIsScrolled] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      timelineSearchLimits.availabilityRefreshMs,
    );
    return () => window.clearInterval(timer);
  }, []);

  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoredScroll = useRef(false);

  useEffect(() => {
    let secondFrame = 0;
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() =>
        inputRef.current?.focus({ preventScroll: true }),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(secondFrame);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebounced(query.trim()),
      timelineSearchLimits.debounceMs,
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  const enabled =
    debounced.length >= timelineSearchLimits.minimumQueryCharacters;
  const search = api.timeline.search.useQuery(
    { scheduleStartDay, query: debounced },
    { enabled, refetchOnWindowFocus: false },
  );
  const current = query.trim() === debounced;

  const matchedServants = useMemo(() => {
    if (!enabled || !current || !search.data?.results.length) return [];
    return collectMatchedServants(
      search.data.results,
      debounced,
      scheduleStartDay,
      timeZone,
    );
  }, [current, debounced, enabled, scheduleStartDay, search.data, timeZone]);

  const wishlistByKey = useMemo(
    () =>
      new Map(
        (wishlist ?? []).map((item) => [
          normaliseWishlistKey(item.key),
          item.tier,
        ]),
      ),
    [wishlist],
  );

  useLayoutEffect(() => {
    if (restoredScroll.current || !current || (enabled && !search.data)) return;
    if (panelRef.current) {
      panelRef.current.scrollTop = scrollPosition.current;
      setIsScrolled(scrollPosition.current > 0);
    }
    restoredScroll.current = true;
  }, [current, enabled, search.data, scrollPosition]);

  useEffect(() => {
    setFocusedServantId(null);
    setVisibleBannerLimit(timelineSearchLimits.initialVisibleResults);
  }, [debounced]);

  function clearQuery() {
    scrollPosition.current = 0;
    if (panelRef.current) panelRef.current.scrollTop = 0;
    setIsScrolled(false);
    setSelectionError(null);
    setFocusedServantId(null);
    setVisibleBannerLimit(timelineSearchLimits.initialVisibleResults);
    onStateChange({ query: "", expanded: [] });
    inputRef.current?.focus({ preventScroll: true });
  }

  async function select(entry: TimelineSearchEntry) {
    if (selecting) return;
    const resultKey = entry.resultKey ?? entry.key;
    setSelecting(resultKey);
    setSelectionError(null);
    try {
      await onSelect(entry);
    } catch {
      setSelectionError(resultKey);
    } finally {
      setSelecting(null);
    }
  }

  async function plan(entry: TimelineSearchEntry, servantId?: number) {
    if (!onPlan || selecting) return;
    const resultKey = entry.resultKey ?? entry.key;
    setSelecting(resultKey);
    setSelectionError(null);
    try {
      await onPlan(entry, servantId);
    } catch {
      setSelectionError(resultKey);
    } finally {
      setSelecting(null);
    }
  }

  const tzLabel = useMemo(
    () => shortTimeZoneLabel(timeZone, now),
    [now, timeZone],
  );

  const isEntryEnded = (entry: TimelineSearchEntry) =>
    Boolean(
      entry.endsAt &&
      calendarDayKey(
        entry.endsAt,
        entry.endsAtPrecision ?? "DATE_ONLY",
        timeZone,
      ) < scheduleStartDay,
    );

  const parsedDebounced = useMemo(
    () => parseSearchQuery(debounced),
    [debounced],
  );
  const allBanners = useMemo(
    () =>
      enabled && current && search.data
        ? search.data.results.filter((entry) => entry.kind === "BANNER")
        : [],
    [current, enabled, search.data],
  );
  const allEvents = useMemo(
    () =>
      enabled && current && search.data
        ? search.data.results.filter((entry) => entry.kind === "EVENT")
        : [],
    [current, enabled, search.data],
  );

  const focusedServant = useMemo(
    () =>
      focusedServantId !== null
        ? (matchedServants.find((item) => item.servant.id === focusedServantId)
            ?.servant ?? null)
        : null,
    [focusedServantId, matchedServants],
  );
  const focusedServantLabel = focusedServant
    ? formatDisambiguatedServantLabel(
        focusedServant.name,
        focusedServant.className,
      )
    : null;

  const visibleBanners = useMemo(
    () =>
      allBanners.filter((entry) => {
        if (
          focusedServant &&
          !entry.servants.some((servant) => servant.id === focusedServant.id)
        ) {
          return false;
        }
        const isPaid = isPaidBannerFormat(entry.format);
        if (formatFilter === "standard") return !isPaid;
        if (formatFilter === "paid") return isPaid;
        return true;
      }),
    [allBanners, focusedServant, formatFilter],
  );

  const displayedBanners = useMemo(
    () => visibleBanners.slice(0, visibleBannerLimit),
    [visibleBanners, visibleBannerLimit],
  );
  const hiddenBannerCount = visibleBanners.length - displayedBanners.length;

  const visibleEvents = useMemo(
    () => (formatFilter === "paid" || focusedServant ? [] : allEvents),
    [allEvents, focusedServant, formatFilter],
  );

  const totalVisibleCount = visibleBanners.length + visibleEvents.length;

  const isTransientStatus =
    query.trim().length >= timelineSearchLimits.minimumQueryCharacters &&
    (!current || !enabled || search.isFetching);

  const statusText =
    query.trim().length < timelineSearchLimits.minimumQueryCharacters
      ? "Enter at least two characters."
      : !current || !enabled
        ? "Searching…"
        : search.isError
          ? search.data
            ? "Showing the last results."
            : "Search could not load."
          : search.isFetching
            ? search.data
              ? "Updating results…"
              : "Searching…"
            : search.data?.results.length
              ? `${totalVisibleCount} ${totalVisibleCount === 1 ? "result" : "results"}`
              : "0 results";

  return (
    <TimelinePanel
      className="timeline-search-details"
      aria-label="Search timeline"
    >
      <div
        className="timeline-search-controls"
        data-scrolled={isScrolled ? "true" : undefined}
      >
        <TimelinePanelHeader
          title="Search"
          headingId="timeline-search-heading"
          back={onBack ? { label: "Back", onClick: onBack } : undefined}
          onClose={onClose}
        />
        <label
          className="timeline-search-field"
          htmlFor="timeline-search-input"
        >
          <span className="sr-only">Servant, banner or event name</span>
          <span className="timeline-search-input-wrap">
            <svg
              className="timeline-search-input-icon"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              ref={inputRef}
              id="timeline-search-input"
              type="search"
              value={query}
              placeholder="Search servant, banner, or event…"
              maxLength={timelineSearchLimits.maximumQueryCharacters}
              autoComplete="off"
              onChange={(event) => {
                scrollPosition.current = 0;
                if (panelRef.current) panelRef.current.scrollTop = 0;
                setIsScrolled(false);
                setSelectionError(null);
                onStateChange({ query: event.target.value, expanded: [] });
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  if (query.length > 0) {
                    event.preventDefault();
                    event.stopPropagation();
                    clearQuery();
                  } else {
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                  }
                }
              }}
              aria-describedby="timeline-search-status"
            />
            {query.length > 0 ? (
              <button
                type="button"
                className="timeline-search-clear-btn"
                aria-label="Clear search"
                onClick={clearQuery}
              >
                Clear
              </button>
            ) : null}
          </span>
        </label>

        <div className="timeline-search-filter-bar">
          <div
            className="timeline-search-filter-chips"
            role="group"
            aria-label="Filter search results"
          >
            {(
              [
                ["all", "All"],
                ["standard", "Standard"],
                ["paid", "Paid SQ"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="timeline-search-chip"
                aria-pressed={formatFilter === value}
                onClick={() => {
                  setFormatFilter(value);
                  setVisibleBannerLimit(
                    timelineSearchLimits.initialVisibleResults,
                  );
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p
            id="timeline-search-status"
            className="timeline-search-status"
            role={isTransientStatus ? undefined : "status"}
            aria-live={isTransientStatus ? "off" : "polite"}
          >
            {statusText}
          </p>
        </div>

        {focusedServant && focusedServantLabel ? (
          <div
            className="timeline-search-focus-bar"
            role="status"
            aria-label={`Showing banners for ${focusedServantLabel}`}
          >
            <span className="timeline-search-focus-text">
              Showing banners for <strong>{focusedServantLabel}</strong>
            </span>
            <button
              type="button"
              className="timeline-search-focus-reset"
              aria-label={`Show all banners (clear ${focusedServantLabel} filter)`}
              onClick={() => setFocusedServantId(null)}
            >
              Show all
            </button>
          </div>
        ) : null}

        {enabled && current && search.isError ? (
          <div className="timeline-search-error-bar">
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => void search.refetch()}
            >
              Retry search
            </button>
          </div>
        ) : null}
      </div>

      <div
        className="timeline-search-results"
        ref={panelRef}
        onScroll={(event) => {
          const top = event.currentTarget.scrollTop;
          setIsScrolled(top > 0);
          if (restoredScroll.current) scrollPosition.current = top;
        }}
      >
        {matchedServants.length > 0 ? (
          <MatchedServantSummaryBox
            servants={matchedServants}
            now={now}
            timeZone={timeZone}
            focusedServantId={focusedServant?.id ?? null}
            onToggleFocusServant={(servantId) => {
              setFocusedServantId((curr) =>
                curr === servantId ? null : servantId,
              );
              setVisibleBannerLimit(timelineSearchLimits.initialVisibleResults);
            }}
          />
        ) : null}

        {enabled && current && search.data && !search.data.results.length ? (
          <p className="timeline-search-empty">
            No matching banners or events. Try a servant name or a shorter
            title.
          </p>
        ) : null}

        {enabled && current && search.data && visibleBanners.length > 0 ? (
          <section className="timeline-search-group" aria-label="Banners">
            <div className="timeline-search-section-label">
              <span>BANNERS ({visibleBanners.length})</span>
              <span>{tzLabel}</span>
            </div>
            <ul className="timeline-search-swiss-list">
              {displayedBanners.map((entry, index) => {
                const resultKey = entry.resultKey ?? entry.key;
                const matchedServant = focusedServant
                  ? (entry.servants.find(
                      (servant) => servant.id === focusedServant.id,
                    ) ??
                    entry.servants.find((servant) =>
                      servantMatchesSearch(servant, parsedDebounced),
                    ))
                  : entry.servants.find((servant) =>
                      servantMatchesSearch(servant, parsedDebounced),
                    );
                const rerunLabel = matchedServant
                  ? computeRerunLabel(
                      entry,
                      allBanners,
                      matchedServant.id,
                      search.data.hasMore,
                    )
                  : null;
                const ended = isEntryEnded(entry);
                const snapshot = pullSnapshotForEntry?.(entry);
                const wishlistKey = normaliseWishlistKey(
                  entry.wishlistKey ?? entry.key,
                );
                const isPlanned = plannedBannerKeys
                  ? plannedBannerKeys.has(entry.key)
                  : false;

                // Neutral temporal gap strip between consecutive upcoming banners
                let gapStrip: {
                  kind: "gap" | "overlap";
                  text: string;
                } | null = null;
                if (index > 0 && !ended) {
                  const prev = displayedBanners[index - 1]!;
                  if (!isEntryEnded(prev)) {
                    const prevEndMs = (prev.endsAt ?? prev.startsAt).getTime();
                    const gapDays = Math.round(
                      (entry.startsAt.getTime() - prevEndMs) / MS_PER_DAY,
                    );
                    if (gapDays >= GAP_STRIP_MIN_DAYS) {
                      const prevSnapshot = pullSnapshotForEntry?.(prev);
                      const deltaPulls =
                        snapshot && prevSnapshot
                          ? snapshot.total - prevSnapshot.total
                          : null;
                      const dayUnit = gapDays === 1 ? "day" : "days";
                      gapStrip = {
                        kind: "gap",
                        text:
                          deltaPulls !== null && deltaPulls > 0
                            ? `+${gapDays} ${dayUnit} between banners · +${formatInt(deltaPulls)} ${deltaPulls === 1 ? "pull" : "pulls"} earned`
                            : `+${gapDays} ${dayUnit} between banners`,
                      };
                    } else if (gapDays < 0) {
                      gapStrip = {
                        kind: "overlap",
                        text: `Overlaps ${Math.abs(gapDays)}d`,
                      };
                    }
                  }
                }

                return (
                  <Fragment key={resultKey}>
                    {gapStrip ? (
                      <li
                        className="timeline-search-gap-row"
                        data-gap-kind={gapStrip.kind}
                        aria-hidden="true"
                      >
                        <span />
                        <span className="timeline-search-spine-col">
                          <span
                            className="timeline-search-gap-dot"
                            data-gap-kind={gapStrip.kind}
                          />
                        </span>
                        <span className="timeline-search-gap-label">
                          {gapStrip.text}
                        </span>
                      </li>
                    ) : null}
                    <TimelineSearchResult
                      entry={entry}
                      query={debounced}
                      timeZone={timeZone}
                      disabled={selecting !== null}
                      opening={selecting === resultKey}
                      failed={selectionError === resultKey}
                      now={now}
                      ended={ended}
                      planned={isPlanned}
                      pullSnapshot={
                        isPaidBannerFormat(entry.format) ? undefined : snapshot
                      }
                      pullEstimate={pullEstimateForEntry?.(entry)}
                      rerunLabel={rerunLabel}
                      showServantShare={matchedServants.length === 0}
                      expanded={state.expanded.includes(resultKey)}
                      onExpandedChange={(expanded) =>
                        onStateChange((curr) => ({
                          ...curr,
                          expanded: expanded
                            ? [...new Set([...curr.expanded, resultKey])]
                            : curr.expanded.filter((key) => key !== resultKey),
                        }))
                      }
                      onSelect={() => void select(entry)}
                      onPlan={
                        onPlan && !ended
                          ? (servantId) => void plan(entry, servantId)
                          : undefined
                      }
                      wishlistTier={wishlistByKey.get(wishlistKey) ?? null}
                      onSetTier={
                        onSetWishlistTier
                          ? (tier) =>
                              onSetWishlistTier(
                                {
                                  key: wishlistKey,
                                  name: entry.name,
                                  startsAtIso: entry.startsAt.toISOString(),
                                  servantName:
                                    matchedServant?.name ??
                                    entry.servants[0]?.name,
                                },
                                tier,
                              )
                          : undefined
                      }
                    />
                  </Fragment>
                );
              })}
            </ul>
            {hiddenBannerCount > 0 ? (
              <div className="timeline-search-show-more-bar">
                <button
                  type="button"
                  className="timeline-matched-servant-btn timeline-matched-servant-btn-primary"
                  onClick={() =>
                    setVisibleBannerLimit(
                      (curr) =>
                        curr + timelineSearchLimits.initialVisibleResults,
                    )
                  }
                >
                  Show{" "}
                  {Math.min(
                    hiddenBannerCount,
                    timelineSearchLimits.initialVisibleResults,
                  )}{" "}
                  more{" "}
                  {Math.min(
                    hiddenBannerCount,
                    timelineSearchLimits.initialVisibleResults,
                  ) === 1
                    ? "banner"
                    : "banners"}
                </button>
                {hiddenBannerCount >
                timelineSearchLimits.initialVisibleResults ? (
                  <button
                    type="button"
                    className="timeline-matched-servant-btn"
                    onClick={() => setVisibleBannerLimit(visibleBanners.length)}
                  >
                    Show all {visibleBanners.length} banners
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {enabled && current && search.data && visibleEvents.length > 0 ? (
          <section className="timeline-search-group" aria-label="Events">
            <div className="timeline-search-section-label">
              <span>EVENTS ({visibleEvents.length})</span>
              <span>{tzLabel}</span>
            </div>
            <ul className="timeline-search-swiss-list">
              {visibleEvents.map((entry) => {
                const resultKey = entry.resultKey ?? entry.key;
                const ended = isEntryEnded(entry);
                return (
                  <TimelineSearchResult
                    key={resultKey}
                    entry={entry}
                    query={debounced}
                    timeZone={timeZone}
                    disabled={selecting !== null}
                    opening={selecting === resultKey}
                    failed={selectionError === resultKey}
                    now={now}
                    ended={ended}
                    showServantShare={false}
                    expanded={state.expanded.includes(resultKey)}
                    onExpandedChange={(expanded) =>
                      onStateChange((curr) => ({
                        ...curr,
                        expanded: expanded
                          ? [...new Set([...curr.expanded, resultKey])]
                          : curr.expanded.filter((key) => key !== resultKey),
                      }))
                    }
                    onSelect={() => void select(entry)}
                  />
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </TimelinePanel>
  );
}
