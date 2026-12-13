"use client";

import { useState } from "react";

import type { ScheduleTimePrecision } from "~/app/timeline/_lib/schedule-layout";
import { LocalBannerDateRange, LocalTimezoneLabel } from "./local-banner-date";

export type ServantBannerRow = {
  id: string;
  rotations?: (React.ComponentProps<typeof LocalBannerDateRange> & {
    key: string;
  })[];
  name: string;
  startsAtIso: string;
  endsAtIso: string | null;
  startsAtPrecision: ScheduleTimePrecision;
  endsAtPrecision: ScheduleTimePrecision | null;
  formatLabel: string | null;
  paid: boolean;
  statusLabel: string;
  statusTone?: "live" | "positive";
};

export function ServantBannerList({
  banners,
}: {
  banners: readonly ServantBannerRow[];
}) {
  const [filter, setFilter] = useState<"ALL" | "FREE">("ALL");
  const freeCount = banners.filter((banner) => !banner.paid).length;
  const hasPaidBanners = freeCount < banners.length;
  const visibleBanners =
    filter === "FREE" ? banners.filter((banner) => !banner.paid) : banners;

  return (
    <section className="sheet-section">
      <div className="sheet-section-bar">
        <h2>
          Upcoming NA Summoning Banners · <LocalTimezoneLabel />
        </h2>
        {hasPaidBanners ? (
          <div
            className="sheet-filter-tabs"
            role="group"
            aria-label="Filter banners by currency"
          >
            <button
              type="button"
              className="sheet-filter-tab"
              aria-pressed={filter === "ALL"}
              onClick={() => setFilter("ALL")}
            >
              All ({banners.length})
            </button>
            <button
              type="button"
              className="sheet-filter-tab"
              aria-pressed={filter === "FREE"}
              onClick={() => setFilter("FREE")}
            >
              Standard ({freeCount})
            </button>
          </div>
        ) : (
          <span className="sheet-section-count">
            {banners.length} {banners.length === 1 ? "banner" : "banners"}
          </span>
        )}
      </div>

      {visibleBanners.length > 0 ? (
        <ul className="sheet-rows">
          {visibleBanners.map((banner) => (
            <li key={banner.id} className="sheet-row">
              <div className="sheet-row-date">
                <span>
                  <LocalBannerDateRange
                    startsAtIso={banner.startsAtIso}
                    endsAtIso={banner.endsAtIso}
                    startsAtPrecision={banner.startsAtPrecision}
                    endsAtPrecision={banner.endsAtPrecision}
                  />
                </span>
              </div>
              <div className="sheet-row-body">
                <span className="sheet-row-title">{banner.name}</span>
                {banner.rotations && (
                  <details className="sheet-rotations">
                    <summary className="sheet-pill">
                      {banner.rotations.length} rotations
                    </summary>
                    {banner.rotations.map(({ key, ...range }) => (
                      <div key={key}>
                        <LocalBannerDateRange {...range} />
                      </div>
                    ))}
                  </details>
                )}
                {banner.paid && banner.formatLabel ? (
                  <div className="sheet-row-pills">
                    <span className="sheet-pill" data-tone="warning">
                      {banner.formatLabel}
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="sheet-row-meta">
                <span
                  className={
                    banner.statusTone ? "sheet-pill" : "sheet-section-count"
                  }
                  data-tone={banner.statusTone}
                >
                  {banner.statusLabel}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sheet-callout">
          <p>No standard banners are scheduled in the next two years.</p>
        </div>
      )}
    </section>
  );
}
