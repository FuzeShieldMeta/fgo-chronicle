"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { SpineDotRail, SpineGapRail } from "~/app/_components/spine";

import {
  formatCalendarDurationLabel,
  formatInt,
  formatShortCalendarDay,
  shortTimeZoneLabel,
} from "~/app/timeline/_lib/schedule-date";
import {
  calendarDayDistance,
  calendarDayKey,
  type ScheduleTimePrecision,
} from "~/app/timeline/_lib/schedule-layout";
import { LocalBannerDateRange, useBrowserTimeZone } from "./local-banner-date";

export type ServantBannerRow = {
  id: string;
  focusHref: string;
  rotations?: (React.ComponentProps<typeof LocalBannerDateRange> & {
    key: string;
  })[];
  name: string;
  startsAtIso: string;
  endsAtIso: string | null;
  startsAtPrecision: ScheduleTimePrecision;
  endsAtPrecision: ScheduleTimePrecision | null;
  formatLabel: string | null;
  detailNote?: string | null;
  coFeaturedNames?: readonly string[];
  coFeaturedExtraCount?: number;
  paid: boolean;
  live?: boolean;
  cumulativePulls?: number | null;
  statusLabel: string | null;
  statusTone?: "live" | "positive" | "projected";
};

type BannerCurrencyFilter = "ALL" | "STANDARD" | "PAID";

type GapInfo = {
  tone: "positive" | "muted";
  text: string;
};

function computeGapInfo(
  prevStartDay: string,
  prevEndDay: string | null,
  currStartDay: string,
  prevPulls: number | null | undefined,
  currPulls: number | null | undefined,
): GapInfo {
  const prevEffectiveEnd = prevEndDay ?? prevStartDay;
  if (currStartDay <= prevEffectiveEnd) {
    if (currStartDay === prevStartDay) {
      return { tone: "muted", text: "Same day" };
    }
    const overlapDays = Math.max(
      1,
      calendarDayDistance(currStartDay, prevEffectiveEnd),
    );
    return { tone: "muted", text: `Overlaps ${overlapDays}d` };
  }
  const gapDays = calendarDayDistance(prevEffectiveEnd, currStartDay);
  const dayUnit = gapDays === 1 ? "day" : "days";
  if (
    typeof prevPulls === "number" &&
    typeof currPulls === "number" &&
    currPulls >= prevPulls
  ) {
    const deltaPulls = currPulls - prevPulls;
    return {
      tone: "positive",
      text: `+${gapDays} ${dayUnit} between banners · +${formatInt(deltaPulls)} ${deltaPulls === 1 ? "pull" : "pulls"} earned`,
    };
  }
  return {
    tone: "positive",
    text: `+${gapDays} ${dayUnit} between banners`,
  };
}

export function ServantBannerList({
  banners,
  initialTodayUtc,
}: {
  banners: readonly ServantBannerRow[];
  initialTodayUtc?: string;
}) {
  const { formatServantName } = useCommunitySpellings();
  const [filter, setFilter] = useState<BannerCurrencyFilter>("ALL");
  const [hasMounted, setHasMounted] = useState(false);
  const timeZone = useBrowserTimeZone();
  const [today, setToday] = useState(
    () => initialTodayUtc ?? new Date().toISOString().slice(0, 10),
  );

  useEffect(() => {
    setHasMounted(true);
    setToday(calendarDayKey(new Date(), "EXACT", timeZone));
  }, [timeZone]);

  const timeZoneLabel = useMemo(
    () =>
      timeZone === "UTC" ? "UTC" : shortTimeZoneLabel(timeZone, new Date()),
    [timeZone],
  );

  const standardCount = banners.filter((banner) => !banner.paid).length;
  const paidCount = banners.length - standardCount;
  const hasBothTypes = standardCount > 0 && paidCount > 0;

  const visibleBanners = useMemo(() => {
    if (filter === "STANDARD") return banners.filter((b) => !b.paid);
    if (filter === "PAID") return banners.filter((b) => b.paid);
    return banners;
  }, [banners, filter]);

  const resolvedRows = useMemo(
    () =>
      visibleBanners.map((banner) => {
        const startDay = calendarDayKey(
          new Date(banner.startsAtIso),
          banner.startsAtPrecision,
          timeZone,
        );
        const endDay = banner.endsAtIso
          ? calendarDayKey(
              new Date(banner.endsAtIso),
              banner.endsAtPrecision ?? "EXACT",
              timeZone,
            )
          : null;
        const isEnded = endDay !== null && endDay < today;
        const isLive =
          !isEnded &&
          (Boolean(banner.live) ||
            (startDay <= today && (endDay === null || endDay >= today)));
        const daysUntil =
          hasMounted && !isEnded && !isLive && startDay > today
            ? calendarDayDistance(today, startDay)
            : null;
        return {
          banner,
          startDay,
          endDay,
          isEnded,
          isLive,
          daysUntil,
        };
      }),
    [visibleBanners, timeZone, today, hasMounted],
  );

  return (
    <section className="servant-banners-section">
      <div className="servant-section-bar">
        <div className="servant-section-left">
          <h2>Upcoming NA Summoning Banners</h2>
          {hasBothTypes ? (
            <div
              className="schedule-filter-chips"
              role="group"
              aria-label="Filter banners by currency"
            >
              <button
                type="button"
                className="schedule-chip-btn"
                aria-pressed={filter === "ALL"}
                onClick={() => setFilter("ALL")}
              >
                All ({banners.length})
              </button>
              <button
                type="button"
                className="schedule-chip-btn"
                aria-pressed={filter === "STANDARD"}
                onClick={() => setFilter("STANDARD")}
              >
                Standard ({standardCount})
              </button>
              <button
                type="button"
                className="schedule-chip-btn"
                aria-pressed={filter === "PAID"}
                onClick={() => setFilter("PAID")}
              >
                Paid SQ ({paidCount})
              </button>
            </div>
          ) : null}
        </div>

        <span className="servant-section-meta">
          <span>
            {visibleBanners.length}{" "}
            {visibleBanners.length === 1 ? "banner" : "banners"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="servant-section-tz">{timeZoneLabel}</span>
        </span>
      </div>

      {resolvedRows.length > 0 ? (
        <ul className="servant-spine-list">
          {resolvedRows.map((item, idx) => {
            const { banner, startDay, endDay, isEnded, isLive, daysUntil } =
              item;
            const spineTone = isEnded
              ? "ended"
              : banner.paid
                ? "paid"
                : "banner";
            const startShort = formatShortCalendarDay(startDay);
            const startYear = startDay.slice(0, 4);
            const durationLine = formatCalendarDurationLabel(startDay, endDay);
            const actionLabel = banner.paid ? "View pool" : "Plan";
            const actionAria = banner.paid
              ? `View pool for ${banner.name}`
              : `Plan ${banner.name}`;
            const prev = idx > 0 ? resolvedRows[idx - 1] : null;
            const gap = prev
              ? computeGapInfo(
                  prev.startDay,
                  prev.endDay,
                  startDay,
                  prev.banner.cumulativePulls,
                  banner.cumulativePulls,
                )
              : null;

            return (
              <Fragment key={banner.id}>
                {gap ? (
                  <li className="servant-gap-row" aria-label={gap.text}>
                    <div className="servant-gap-rail" aria-hidden="true" />
                    <SpineGapRail
                      colClassName="servant-spine-col"
                      dotClassName="servant-gap-dot"
                      tone={gap.tone}
                    />
                    <div className="servant-gap-content" data-tone={gap.tone}>
                      {gap.text}
                    </div>
                  </li>
                ) : null}

                <li
                  className="servant-spine-row"
                  data-spine={spineTone}
                  data-ended={isEnded ? "true" : undefined}
                >
                  <div className="schedule-date-rail">
                    <span className="schedule-rail-start">{startShort}</span>
                    <span className="servant-rail-year">{startYear}</span>
                    {isLive ? (
                      <span className="schedule-badge" data-tone="live">
                        Live
                      </span>
                    ) : daysUntil !== null && daysUntil > 0 ? (
                      <span className="schedule-rail-countdown">
                        In {daysUntil}d
                      </span>
                    ) : null}
                  </div>

                  <SpineDotRail
                    tone={spineTone}
                    colClassName="servant-spine-col"
                    dotClassName="servant-spine-dot"
                  />

                  <div className="schedule-content-col">
                    <div className="schedule-row-head">
                      <div className="schedule-row-title-group">
                        <span className="schedule-row-title">
                          {banner.name}
                        </span>
                        {(banner.paid || banner.statusLabel) && (
                          <div className="schedule-row-badges">
                            {banner.paid && banner.formatLabel ? (
                              <span className="schedule-badge" data-tone="paid">
                                {banner.formatLabel}
                              </span>
                            ) : null}
                            {banner.statusLabel ? (
                              <span
                                className="schedule-badge"
                                data-tone={banner.statusTone}
                              >
                                {banner.statusLabel}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>

                      <Link
                        prefetch={false}
                        className="schedule-row-link"
                        data-action={banner.paid ? "paid" : "banner"}
                        href={banner.focusHref}
                        aria-label={actionAria}
                      >
                        {actionLabel}
                      </Link>
                    </div>

                    <p className="schedule-row-submeta">{durationLine}</p>

                    {!banner.paid && banner.coFeaturedNames?.length ? (
                      <p className="schedule-row-submeta">
                        Also featured:{" "}
                        {banner.coFeaturedNames
                          .map((name) => formatServantName(name))
                          .join(", ")}
                        {banner.coFeaturedExtraCount &&
                        banner.coFeaturedExtraCount > 0
                          ? ` +${banner.coFeaturedExtraCount} more`
                          : ""}
                      </p>
                    ) : banner.detailNote ? (
                      <p className="schedule-row-submeta">
                        {banner.detailNote}
                      </p>
                    ) : null}

                    {banner.rotations ? (
                      <details className="servant-rotations">
                        <summary className="servant-rotations-summary">
                          {banner.rotations.length} rotations
                        </summary>
                        <div className="servant-rotations-list">
                          {banner.rotations.map(({ key, ...range }) => (
                            <div key={key}>
                              <LocalBannerDateRange {...range} />
                            </div>
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ul>
      ) : (
        <div className="servant-inline-note">
          <p>
            No {filter === "PAID" ? "Paid SQ" : "standard"} banners are
            scheduled in the next two years.
          </p>
        </div>
      )}
    </section>
  );
}
