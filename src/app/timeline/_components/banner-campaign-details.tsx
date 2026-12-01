"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  emptyServantRosterFilters,
  hasServantRosterFilters,
  servantMatchesRosterFilters,
  type ServantRosterFilters,
} from "~/shared/featured-servants";
import type {
  CampaignEntry,
  CampaignPickup,
  CampaignAvailabilityPreview,
  AvailabilityAction,
} from "../_lib/banner-campaign";
import {
  scheduleStatusNames as statusNames,
  formatScheduleDate,
  formatScheduleDayRange,
} from "../_lib/schedule-date";
import { pickupPlanningDay } from "../_lib/banner-campaign";
import { FeaturedServantList } from "./featured-servant-list";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";

function CampaignFacts({
  entry,
  timeZone,
}: {
  entry: Pick<
    CampaignPickup,
    "status" | "startsAt" | "startsAtPrecision" | "endsAt" | "endsAtPrecision"
  > & { mixedStatus?: boolean };
  timeZone: string;
}) {
  return (
    <dl className="timeline-detail-facts timeline-entry-facts">
      <div>
        <dt>Status</dt>
        <dd>
          {entry.mixedStatus ? (
            "Varies by pickup"
          ) : (
            <span className="timeline-status-chip" data-status={entry.status}>
              {statusNames[entry.status]}
            </span>
          )}
        </dd>
      </div>
      <div>
        <dt>Starts</dt>
        <dd>
          {formatScheduleDate(
            entry.startsAt,
            entry.startsAtPrecision,
            timeZone,
          )}
        </dd>
      </div>
      <div>
        <dt>Ends</dt>
        <dd>
          {formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}
        </dd>
      </div>
    </dl>
  );
}

export const BannerCampaignDetails = memo(function BannerCampaignDetails({
  entry,
  timeZone,
  searchQuery,
  pullEstimate,
  onPlan,
  onClose,
  onBack,
  selectedKey,
  today,
  endDay,
  onPreview,
}: {
  entry: CampaignEntry & { kind: "BANNER" };
  timeZone: string;
  searchQuery?: string;
  pullEstimate?: string;
  onPlan: (pickup: CampaignPickup, servantId?: number) => Promise<boolean>;
  onClose: () => void;
  onBack?: () => void;
  selectedKey: string | null;
  today: string;
  endDay: string;
  onPreview?: (preview: CampaignAvailabilityPreview | null) => void;
}) {
  const [rosterFilters, setRosterFilters] = useState(emptyServantRosterFilters);
  const [servantId, setServantId] = useState<number | null>(null);
  const scheduleRef = useRef<HTMLHeadingElement>(null);
  const selectedPickupRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const pickup = selectedPickupRef.current;
    pickup?.focus({ preventScroll: true });
    pickup?.scrollIntoView?.({ block: "nearest" });
  }, [selectedKey]);
  const [opening, setOpening] = useState(false);
  const [planError, setPlanError] = useState(false);
  const pickups = useMemo(() => entry.pickups ?? [], [entry.pickups]);
  const featured = useMemo(
    () =>
      (entry.featuredServants ?? []).map((servant) => ({
        servant: {
          ...servant,
          className: servant.className ?? "Unknown class",
        },
      })),
    [entry.featuredServants],
  );
  const pickupsByServant = useMemo(() => {
    const result = new Map<number, CampaignPickup[]>();
    for (const pickup of pickups)
      for (const servant of pickup.featuredServants ?? []) {
        const matches = result.get(servant.id) ?? [];
        matches.push(pickup);
        result.set(servant.id, matches);
      }
    return result;
  }, [pickups]);
  const detailsByServant = useMemo(
    () =>
      new Map(
        featured.map(({ servant }) => {
          const periods = new Map(
            (pickupsByServant.get(servant.id) ?? []).map((pickup) => [
              `${pickup.status}:${pickup.startsAt.toISOString()}:${pickup.startsAtPrecision}:${pickup.endsAt?.toISOString()}:${pickup.endsAtPrecision}`,
              pickup,
            ]),
          );
          return [
            servant.id,
            periods.size ? (
              <ul
                className="timeline-servant-periods"
                aria-label={`Pickup dates for ${servant.name}`}
              >
                {[...periods.values()].map((pickup) => (
                  <li key={pickup.key}>
                    <span
                      className="timeline-status-chip"
                      data-status={pickup.status}
                    >
                      {statusNames[pickup.status]}
                    </span>
                    <span
                      title={`${formatScheduleDate(pickup.startsAt, pickup.startsAtPrecision, timeZone)} – ${formatScheduleDate(pickup.endsAt, pickup.endsAtPrecision, timeZone)}`}
                    >
                      {formatScheduleDayRange(pickup, timeZone)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <span>Pickup dates and status unavailable</span>
            ),
          ];
        }),
      ),
    [featured, pickupsByServant, timeZone],
  );
  type Target = { servantId?: number; pickupKey?: string };
  const [pinned, setPinned] = useState<Target | null>(null);
  const pinnedRef = useRef<Target | null>(null);
  const focusedRef = useRef<Target | null>(null);
  const hoveredRef = useRef<Target | null>(null);
  const lastPreviewSignatureRef = useRef("");
  const emitPreview = useCallback(
    (
      nextPinned: Target | null,
      nextFocused: Target | null,
      nextHovered: Target | null,
    ) => {
      const nextActive = nextPinned ?? nextFocused ?? nextHovered;
      const pickupKeys = nextActive
        ? nextActive.pickupKey
          ? pickups
              .filter((pickup) => pickup.key === nextActive.pickupKey)
              .map((pickup) => pickup.key)
          : (pickupsByServant.get(nextActive.servantId!) ?? []).map(
              (pickup) => pickup.key,
            )
        : [];
      const signature = nextActive
        ? `${entry.key}:${pickupKeys.join(",")}`
        : "";
      if (signature === lastPreviewSignatureRef.current) return;
      lastPreviewSignatureRef.current = signature;
      onPreview?.(nextActive ? { campaignKey: entry.key, pickupKeys } : null);
    },
    [entry.key, onPreview, pickups, pickupsByServant],
  );
  const clearPreview = useCallback(() => {
    pinnedRef.current = null;
    focusedRef.current = null;
    hoveredRef.current = null;
    setPinned(null);
    emitPreview(null, null, null);
  }, [emitPreview]);
  const changePreview = useCallback(
    (target: Target, action: AvailabilityAction) => {
      if (action === "hover") {
        hoveredRef.current = target;
      } else if (action === "leave") {
        hoveredRef.current = null;
      } else if (action === "focus") {
        focusedRef.current = target;
      } else if (action === "blur") {
        focusedRef.current = null;
      } else if (
        pinnedRef.current?.servantId === target.servantId &&
        pinnedRef.current?.pickupKey === target.pickupKey
      ) {
        clearPreview();
        return;
      } else {
        pinnedRef.current = target;
        focusedRef.current = null;
        hoveredRef.current = null;
        setPinned(target);
      }
      emitPreview(pinnedRef.current, focusedRef.current, hoveredRef.current);
    },
    [clearPreview, emitPreview],
  );
  useEffect(
    () => () => {
      lastPreviewSignatureRef.current = "";
      onPreview?.(null);
    },
    [onPreview],
  );
  const canPlan = useCallback(
    (pickup: CampaignPickup) =>
      pickupPlanningDay(pickup, today, endDay, timeZone) !== null,
    [today, endDay, timeZone],
  );
  const openPlan = useCallback(
    async (pickup: CampaignPickup, id?: number) => {
      if (opening) return;
      setOpening(true);
      setPlanError(false);
      try {
        if (!(await onPlan(pickup, id))) setPlanError(true);
      } catch {
        setPlanError(true);
      } finally {
        setOpening(false);
      }
    },
    [onPlan, opening],
  );
  const matchingPickups = useMemo(
    () =>
      hasServantRosterFilters(rosterFilters)
        ? pickups.filter((pickup) =>
            pickup.featuredServants?.some((servant) =>
              servantMatchesRosterFilters(servant, rosterFilters),
            ),
          )
        : pickups,
    [pickups, rosterFilters],
  );
  const shownPickups = useMemo(
    () =>
      servantId === null
        ? matchingPickups
        : matchingPickups.filter((pickup) =>
            pickup.featuredServants?.some(
              (servant) => servant.id === servantId,
            ),
          ),
    [matchingPickups, servantId],
  );
  const changeRosterFilters = useCallback(
    (filters: ServantRosterFilters) => {
      setRosterFilters(filters);
      setServantId(null);
      clearPreview();
    },
    [clearPreview],
  );
  const filterControl = useMemo(
    () => ({ value: rosterFilters, onChange: changeRosterFilters }),
    [rosterFilters, changeRosterFilters],
  );
  const selectedServant = entry.featuredServants?.find(
    (servant) => servant.id === servantId,
  );
  const planServant = useCallback(
    (id: number) => {
      const choices = (pickupsByServant.get(id) ?? []).filter(canPlan);
      if (choices.length === 1) {
        void openPlan(choices[0]!, id);
        return;
      }
      setServantId(id);
      requestAnimationFrame(() => scheduleRef.current?.focus());
    },
    [canPlan, openPlan, pickupsByServant],
  );
  const canPlanServant = useCallback(
    (id: number) => !opening && (pickupsByServant.get(id) ?? []).some(canPlan),
    [canPlan, opening, pickupsByServant],
  );
  const handleServantAvailabilityChange = useMemo(
    () =>
      onPreview
        ? (id: number, action: AvailabilityAction) =>
            changePreview({ servantId: id }, action)
        : undefined,
    [changePreview, onPreview],
  );
  return (
    <TimelinePanel
      aria-labelledby="timeline-details-heading"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          (pinnedRef.current ?? focusedRef.current ?? hoveredRef.current)
        ) {
          event.preventDefault();
          event.stopPropagation();
          clearPreview();
        }
      }}
    >
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow="Summoning campaign"
        className="timeline-entry-header"
        onClose={onClose}
        back={
          onBack ? { label: "Back to results", onClick: onBack } : undefined
        }
      />
      <CampaignFacts entry={entry} timeZone={timeZone} />
      {pullEstimate ? (
        <p className="timeline-pull-estimate">{pullEstimate}</p>
      ) : null}
      {opening ? <p role="status">Opening plan…</p> : null}
      {planError ? (
        <p role="alert">Could not open the summon planner. Try again.</p>
      ) : null}
      <section className="timeline-detail-section">
        <h3>Featured servants</h3>
        <FeaturedServantList
          featured={featured}
          filterControl={filterControl}
          canPlanServant={canPlanServant}
          searchQuery={searchQuery}
          onPlanSummons={planServant}
          pinnedServantId={pinned?.servantId}
          detailsByServant={detailsByServant}
          onAvailabilityChange={handleServantAvailabilityChange}
        />
      </section>
      <section className="timeline-detail-section">
        <h3 ref={scheduleRef} tabIndex={-1}>
          Pickup schedule ({shownPickups.length}
          {shownPickups.length !== pickups.length
            ? ` of ${pickups.length}`
            : ""}
          )
        </h3>
        {selectedServant ? (
          <p>
            {shownPickups.some(canPlan)
              ? `Choose a pickup for ${selectedServant.name}.`
              : `${selectedServant.name} has no pickups in this forecast.`}{" "}
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => changeRosterFilters(emptyServantRosterFilters)}
            >
              Show all pickups
            </button>
          </p>
        ) : null}
        {shownPickups.length === 0 ? (
          <p>No pickups match these filters.</p>
        ) : null}
        <ul className="timeline-campaign-pickups">
          {shownPickups.map((pickup) => {
            const title = pickup.name.startsWith(`${entry.name}: `)
              ? pickup.name.slice(entry.name.length + 2)
              : pickup.name;
            const repeatsRoster =
              title ===
              pickup.featuredServants
                ?.map((servant) => servant.name)
                .join(" / ");
            return (
              <li
                key={pickup.id}
                onPointerEnter={
                  onPreview
                    ? (event) => {
                        if (event.pointerType !== "touch")
                          changePreview({ pickupKey: pickup.key }, "hover");
                      }
                    : undefined
                }
                onPointerLeave={
                  onPreview
                    ? () => changePreview({ pickupKey: pickup.key }, "leave")
                    : undefined
                }
                onFocus={
                  onPreview
                    ? () => changePreview({ pickupKey: pickup.key }, "focus")
                    : undefined
                }
                onBlur={
                  onPreview
                    ? (event) => {
                        if (!event.currentTarget.contains(event.relatedTarget))
                          changePreview({ pickupKey: pickup.key }, "blur");
                      }
                    : undefined
                }
                ref={selectedKey === pickup.key ? selectedPickupRef : undefined}
                tabIndex={-1}
                data-focused={selectedKey === pickup.key ? "true" : undefined}
              >
                <h4 className={repeatsRoster ? "sr-only" : undefined}>
                  {title}
                </h4>
                <CampaignFacts entry={pickup} timeZone={timeZone} />
                {pickup.featuredServants?.length ? (
                  <div className="timeline-pickup-roster">
                    <FeaturedServantList
                      showFilterControls={false}
                      filterControl={filterControl}
                      searchQuery={searchQuery}
                      featured={pickup.featuredServants.map((servant) => ({
                        servant: {
                          ...servant,
                          className: servant.className ?? "Unknown class",
                        },
                      }))}
                    />
                  </div>
                ) : null}
                <div className="timeline-campaign-pickup-actions">
                  {onPreview ? (
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-servant-action-button"
                      aria-label={`Show pickup dates for ${pickup.name}`}
                      aria-pressed={pinned?.pickupKey === pickup.key}
                      onClick={() =>
                        changePreview({ pickupKey: pickup.key }, "pin")
                      }
                    >
                      Dates
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="timeline-tonal-button timeline-servant-action-button"
                    disabled={opening || !canPlan(pickup)}
                    onClick={() =>
                      void openPlan(pickup, servantId ?? undefined)
                    }
                    aria-label={`Plan summons on ${pickup.name}`}
                  >
                    Plan
                  </button>
                </div>
                {pickup.sourceUrl ? (
                  <a
                    className="timeline-pickup-source"
                    href={pickup.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Official announcement
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </TimelinePanel>
  );
});
