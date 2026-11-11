"use client";

import { useEffect, useRef, useState } from "react";
import type { CampaignEntry, CampaignPickup } from "../_lib/banner-campaign";
import {
  scheduleStatusNames as statusNames,
  formatScheduleDate,
} from "../_lib/schedule-date";
import { pickupPlanningDay } from "../_lib/banner-campaign";
import { FeaturedServantList } from "./featured-servant-list";
import { TimelinePanelHeader } from "./timeline-panel-header";

export function BannerCampaignDetails({
  entry,
  timeZone,
  onPlan,
  onClose,
  onBack,
  selectedKey,
  today,
  endDay,
}: {
  entry: CampaignEntry & { kind: "BANNER" };
  timeZone: string;
  onPlan: (pickup: CampaignPickup, servantId?: number) => Promise<boolean>;
  onClose: () => void;
  onBack?: () => void;
  selectedKey: string | null;
  today: string;
  endDay: string;
}) {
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
  const pickups = entry.pickups ?? [];
  function canPlan(pickup: CampaignPickup) {
    return pickupPlanningDay(pickup, today, endDay, timeZone) !== null;
  }
  async function openPlan(pickup: CampaignPickup, id?: number) {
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
  }
  const shownPickups =
    servantId === null
      ? pickups
      : pickups.filter((pickup) =>
          pickup.featuredServants?.some((servant) => servant.id === servantId),
        );
  const selectedServant = entry.featuredServants?.find(
    (servant) => servant.id === servantId,
  );
  function planServant(id: number) {
    const choices = pickups.filter(
      (pickup) =>
        canPlan(pickup) &&
        pickup.featuredServants?.some((servant) => servant.id === id),
    );
    if (choices.length === 1) {
      void openPlan(choices[0]!, id);
      return;
    }
    setServantId(id);
    requestAnimationFrame(() => scheduleRef.current?.focus());
  }
  return (
    <aside
      className="timeline-details"
      data-empty="false"
      aria-labelledby="timeline-details-heading"
    >
      <div className="timeline-details-handle" aria-hidden="true" />
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow="Summoning campaign"
        onClose={onClose}
        back={
          onBack ? { label: "Back to results", onClick: onBack } : undefined
        }
      />
      <p>
        {pickups.length} pickups · {entry.featuredServants?.length ?? 0}{" "}
        servants
      </p>
      <p>
        {entry.mixedStatus
          ? "Mixed confirmation — see each pickup"
          : statusNames[entry.status]}
      </p>
      <p className="timeline-campaign-dates">
        {formatScheduleDate(entry.startsAt, entry.startsAtPrecision, timeZone)}
        {" – "}
        {formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}
      </p>
      <p>Each pickup has its own dates and summon rules.</p>
      {opening ? <p role="status">Opening plan…</p> : null}
      {planError ? (
        <p role="alert">Could not open this pickup. Please try again.</p>
      ) : null}
      <section className="timeline-detail-section">
        <h3>Featured Servants</h3>
        <FeaturedServantList
          featured={(entry.featuredServants ?? []).map((servant) => ({
            servant: {
              ...servant,
              className: servant.className ?? "Unknown class",
            },
          }))}
          onPlanSummons={planServant}
        />
      </section>
      <section className="timeline-detail-section">
        <h3 ref={scheduleRef} tabIndex={-1}>
          Pickup schedule
        </h3>
        {selectedServant ? (
          <p>
            {shownPickups.some(canPlan)
              ? `Choose a pickup for ${selectedServant.name}.`
              : `No pickups for ${selectedServant.name} fall within this forecast.`}{" "}
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => setServantId(null)}
            >
              Show all pickups
            </button>
          </p>
        ) : null}
        <ul className="timeline-campaign-pickups">
          {shownPickups.map((pickup) => (
            <li
              key={pickup.id}
              ref={selectedKey === pickup.key ? selectedPickupRef : undefined}
              tabIndex={-1}
              data-focused={selectedKey === pickup.key ? "true" : undefined}
            >
              <h4>
                {pickup.name.startsWith(`${entry.name}: `)
                  ? pickup.name.slice(entry.name.length + 2)
                  : pickup.name}
              </h4>
              <span
                className="timeline-status-chip"
                data-status={pickup.status}
              >
                {statusNames[pickup.status]}
              </span>
              <p>
                {formatScheduleDate(
                  pickup.startsAt,
                  pickup.startsAtPrecision,
                  timeZone,
                )}
                {" – "}
                {formatScheduleDate(
                  pickup.endsAt,
                  pickup.endsAtPrecision,
                  timeZone,
                )}
              </p>
              <div className="timeline-campaign-pickup-actions">
                <button
                  type="button"
                  className="timeline-tonal-button"
                  disabled={opening || !canPlan(pickup)}
                  onClick={() => void openPlan(pickup, servantId ?? undefined)}
                  aria-label={`Plan summons on ${pickup.name}`}
                >
                  Plan summons
                </button>
                {pickup.sourceUrl ? (
                  <a
                    href={pickup.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Official announcement
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
