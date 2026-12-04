"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { api } from "~/trpc/react";
import {
  defaultPaidSqCost,
  formatPoolOddsPercent,
  isPaidBannerFormat,
} from "~/shared/banner-format";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";
import {
  timelineSearchLimits,
  servantMatchesSearch,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import { ServantIdentity } from "./servant-thumbnail";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { PullEstimateFormatted } from "./timeline-pull-forecast";
import { timelineLayout } from "../_lib/timeline-layout-config";
import {
  scheduleStatusNames as statuses,
  formatScheduleDate,
  formatSearchAvailabilityInfo,
} from "../_lib/schedule-date";
import { calendarDayKey } from "../_lib/schedule-layout";

export type TimelineSearchState = { query: string; expanded: string[] };

function SearchServants({
  servants,
  matching = false,
}: {
  servants: TimelineSearchEntry["servants"];
  matching?: boolean;
}) {
  return (
    <span className="timeline-search-servants">
      {servants.map((servant) => (
        <span
          key={servant.id}
          className="timeline-search-servant"
          data-matching={matching ? "true" : undefined}
        >
          <ServantIdentity
            name={servant.name}
            className={servant.className}
            thumbnailUrl={servant.thumbnailUrl}
            size={timelineLayout.servantSearchThumbnailSize}
            highlighted={matching}
          />
        </span>
      ))}
    </span>
  );
}

function computeRerunLabel(
  entry: TimelineSearchEntry,
  allBanners: readonly TimelineSearchEntry[],
  primaryServantId?: number,
): string | null {
  if (entry.kind !== "BANNER" || !primaryServantId) return null;
  const entryStartMs = entry.startsAt.getTime();
  let earliestNextMs: number | null = null;
  for (const candidate of allBanners) {
    if (candidate.key === entry.key) continue;
    const candidateMs = candidate.startsAt.getTime();
    if (candidateMs <= entryStartMs + 24 * 60 * 60 * 1000) continue;
    if (!candidate.servants.some((s) => s.id === primaryServantId)) continue;
    if (earliestNextMs === null || candidateMs < earliestNextMs) {
      earliestNextMs = candidateMs;
    }
  }
  if (earliestNextMs === null) return "No known rerun in 2y";
  const months = Math.max(
    1,
    Math.round((earliestNextMs - entryStartMs) / (30 * 24 * 60 * 60 * 1000)),
  );
  return `Next rerun: ~${months} mo`;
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
  pullEstimate,
  rerunLabel,
}: {
  entry: TimelineSearchEntry;
  query: string;
  timeZone: string;
  disabled: boolean;
  pullEstimate?: string;
  rerunLabel?: string | null;
  opening?: boolean;
  failed?: boolean;
  now: Date;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onSelect: () => void;
  onPlan?: (servantId?: number) => void;
}) {
  const matching = entry.servants.filter((servant) =>
    servantMatchesSearch(servant, query),
  );
  const matchingIds = new Set(matching.map((servant) => servant.id));
  const others = entry.servants.filter(
    (servant) => !matchingIds.has(servant.id),
  );
  const preview = matching.length
    ? matching
    : others.slice(0, timelineLayout.servantSearchPreviewCount);
  const remaining = matching.length ? others : others.slice(preview.length);
  const primaryServantId = matching[0]?.id ?? entry.servants[0]?.id;
  const availability = formatSearchAvailabilityInfo(entry, now, timeZone);
  const isPaid = entry.kind === "BANNER" && isPaidBannerFormat(entry.format);
  const paidSearchSummary = (() => {
    if (!isPaid) return null;
    const cost = entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 15;
    const pools = entry.paidPools ?? [];
    const matchedPool =
      primaryServantId !== undefined
        ? pools.find((pool) => pool.servantIds.includes(primaryServantId))
        : undefined;
    if (entry.format === "DESTINY_ORDER") {
      const k = pools.length;
      const odds = k > 0 ? formatPoolOddsPercent(k) : null;
      if (matchedPool && k > 0) {
        return `Paid SQ (${cost}) · ${matchedPool.label} slot (1 in ${k} · ${odds})`;
      }
      return k > 0
        ? `Paid SQ (${cost}) · Pick ${k} SSRs (${odds} each)`
        : `Paid SQ (${cost}) · Destiny Order`;
    }
    if (matchedPool) {
      const n = matchedPool.servantIds.length;
      return `Paid SQ (${cost}) · ${matchedPool.label} (1 in ${n} · ${formatPoolOddsPercent(n)})`;
    }
    return pools.length > 0
      ? `Paid SQ (${cost}) · ${pools.length} ${pools.length === 1 ? "pool" : "pools"}`
      : `Paid SQ (${cost}) · Lucky Bag`;
  })();
  return (
    <li className="timeline-search-result-row">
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
            className="timeline-status-chip timeline-search-result-status"
            data-status={entry.status}
          >
            {statuses[entry.status]}
          </span>
        </span>
        <span className="timeline-search-result-meta">
          <strong
            className="timeline-availability-chip timeline-search-availability"
            data-state={availability.state}
          >
            {availability.label}
          </strong>
          {formatScheduleDate(
            entry.startsAt,
            entry.startsAtPrecision,
            timeZone,
          )}
          {entry.endsAt
            ? ` – ${formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}`
            : ""}
        </span>
        {paidSearchSummary ? (
          <span className="timeline-pull-estimate paid-search-summary">
            <strong>{paidSearchSummary}</strong>
          </span>
        ) : pullEstimate ? (
          <span className="timeline-pull-estimate">
            <PullEstimateFormatted text={pullEstimate} />
          </span>
        ) : null}
        {preview.length ? (
          <SearchServants servants={preview} matching={matching.length > 0} />
        ) : null}
      </button>
      {entry.kind === "BANNER" && (rerunLabel || onPlan || isPaid) ? (
        <div className="timeline-search-card-footer">
          {rerunLabel && !isPaid ? (
            <span className="timeline-rerun-pill">{rerunLabel}</span>
          ) : isPaid ? (
            <span className="timeline-schedule-badge" data-badge="Paid SQ">
              Paid SQ
            </span>
          ) : (
            <span />
          )}
          {isPaid ? (
            <button
              type="button"
              className="timeline-tonal-button timeline-search-plan-button"
              disabled={disabled}
              onClick={onSelect}
              aria-label={`View ${entry.format === "DESTINY_ORDER" ? "slots" : "pool"} for ${entry.name}`}
            >
              {entry.format === "DESTINY_ORDER" ? "View slots" : "View pool"}
            </button>
          ) : onPlan ? (
            <button
              type="button"
              className="timeline-primary-button timeline-search-plan-button"
              disabled={disabled}
              onClick={() => onPlan(primaryServantId)}
              aria-label={`Plan summons on ${entry.name}`}
            >
              Plan
            </button>
          ) : null}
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
      {remaining.length ? (
        <details
          className="timeline-search-other-servants"
          open={expanded}
          onToggle={(event) => {
            if (event.currentTarget.open !== expanded)
              onExpandedChange(event.currentTarget.open);
          }}
        >
          <summary>
            {expanded ? "Hide" : "Show"} {remaining.length} other{" "}
            {remaining.length === 1 ? "servant" : "servants"}
          </summary>
          {expanded ? <SearchServants servants={remaining} /> : null}
        </details>
      ) : null}
    </li>
  );
}

export function TimelineSearchDetails({
  scheduleStartDay,
  timeZone,
  onSelect,
  onPlan,
  onClose,
  state,
  onStateChange,
  scrollPosition,
  pullEstimateForEntry,
}: {
  scheduleStartDay: string;
  timeZone: string;
  onSelect: (entry: TimelineSearchEntry) => Promise<void>;
  onPlan?: (entry: TimelineSearchEntry, servantId?: number) => Promise<void>;
  onClose: () => void;
  state: TimelineSearchState;
  onStateChange: Dispatch<SetStateAction<TimelineSearchState>>;
  scrollPosition: RefObject<number>;
  pullEstimateForEntry?: (entry: TimelineSearchEntry) => string | undefined;
}) {
  const query = state.query;
  const [debounced, setDebounced] = useState(query.trim());
  const [selecting, setSelecting] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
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
    // Run after the shared details layer focuses its close button.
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
  useLayoutEffect(() => {
    if (restoredScroll.current || !current || (enabled && !search.data)) return;
    if (panelRef.current) panelRef.current.scrollTop = scrollPosition.current;
    restoredScroll.current = true;
  }, [current, enabled, search.data, scrollPosition]);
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
  return (
    <TimelinePanel
      className="timeline-search-details"
      showHandle={false}
      aria-label="Search timeline"
    >
      <div className="timeline-search-controls">
        <div className="timeline-details-handle" aria-hidden="true" />
        <TimelinePanelHeader
          title="Search"
          headingId="timeline-search-heading"
          onClose={onClose}
        />
        <label
          className="timeline-search-field"
          htmlFor="timeline-search-input"
        >
          <span>Servant, banner or event name</span>
          <input
            ref={inputRef}
            id="timeline-search-input"
            type="search"
            value={query}
            placeholder="Search servants, events, or banners…"
            maxLength={timelineSearchLimits.maximumQueryCharacters}
            autoComplete="off"
            onChange={(event) => {
              scrollPosition.current = 0;
              setSelectionError(null);
              onStateChange({ query: event.target.value, expanded: [] });
            }}
            aria-describedby="timeline-search-status"
          />
        </label>
        <p
          id="timeline-search-status"
          className="timeline-search-status"
          role="status"
        >
          {!enabled ||
          query.trim().length < timelineSearchLimits.minimumQueryCharacters
            ? "Enter at least two characters."
            : !current
              ? "Searching…"
              : search.isError
                ? search.data
                  ? "Results could not refresh. Showing the last results."
                  : "Search could not load. Try again."
                : search.isFetching
                  ? search.data
                    ? "Updating results…"
                    : "Searching…"
                  : search.data?.results.length
                    ? `${search.data.results.length} results${search.data.hasMore ? ". Refine your search to see more." : "."}`
                    : "No matching banners or events. Try a servant name or a shorter title."}
        </p>
        {enabled && current && search.isError ? (
          <button
            type="button"
            className="timeline-tonal-button"
            onClick={() => void search.refetch()}
          >
            Retry search
          </button>
        ) : null}
      </div>
      <div
        className="timeline-search-results"
        ref={panelRef}
        onScroll={(event) => {
          if (restoredScroll.current)
            scrollPosition.current = event.currentTarget.scrollTop;
        }}
      >
        {enabled && current && search.data
          ? (["BANNER", "EVENT"] as const).map((kind) => {
              const entries = search.data.results.filter(
                (entry) => entry.kind === kind,
              );
              return entries.length ? (
                <section
                  key={kind}
                  className="timeline-search-group"
                  aria-label={kind === "BANNER" ? "Banners" : "Events"}
                >
                  <h3>{kind === "BANNER" ? "Banners" : "Events"}</h3>
                  <ul>
                    {entries.map((entry) => {
                      const resultKey = entry.resultKey ?? entry.key;
                      const matchedServant = entry.servants.find((servant) =>
                        servantMatchesSearch(servant, debounced),
                      );
                      const rerunLabel =
                        kind === "BANNER" && matchedServant
                          ? computeRerunLabel(entry, entries, matchedServant.id)
                          : null;
                      const ended = Boolean(
                        entry.endsAt &&
                          calendarDayKey(
                            entry.endsAt,
                            entry.endsAtPrecision ?? "DATE_ONLY",
                            timeZone,
                          ) < scheduleStartDay,
                      );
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
                          pullEstimate={
                            entry.kind === "BANNER"
                              ? pullEstimateForEntry?.(entry)
                              : undefined
                          }
                          rerunLabel={rerunLabel}
                          expanded={state.expanded.includes(resultKey)}
                          onExpandedChange={(expanded) =>
                            onStateChange((current) => ({
                              ...current,
                              expanded: expanded
                                ? [...new Set([...current.expanded, resultKey])]
                                : current.expanded.filter(
                                    (key) => key !== resultKey,
                                  ),
                            }))
                          }
                          onSelect={() => void select(entry)}
                          onPlan={
                            kind === "BANNER" && onPlan && !ended
                              ? (servantId) => void onPlan(entry, servantId)
                              : undefined
                          }
                        />
                      );
                    })}
                  </ul>
                </section>
              ) : null;
            })
          : null}
      </div>
    </TimelinePanel>
  );
}
