import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import {
  formatScheduleDayRange,
  scheduleStatusNames,
} from "~/app/timeline/_lib/schedule-date";
import { timelineRouter } from "~/server/api/routers/timeline";
import { db } from "~/server/db";
import { servantPath } from "~/shared/servant-slug";

export const revalidate = 3600;

function activeScheduleYears(now = new Date()): number[] {
  const currentYear = now.getUTCFullYear();
  return [currentYear, currentYear + 1, currentYear + 2];
}

function parseScheduleYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return activeScheduleYears().includes(year) ? year : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const { year: rawYear } = await params;
  const year = parseScheduleYear(rawYear);
  if (!year) {
    return { title: "Schedule Not Found" };
  }
  const title = `FGO NA ${year} Banner Schedule & Events`;
  const description = `FGO Global (NA) ${year} events and summoning banners, with official and projected dates.`;
  return {
    title,
    description,
    alternates: {
      canonical: `/schedule/${year}`,
    },
    openGraph: {
      url: `/schedule/${year}`,
      title,
      description,
    },
  };
}

export default async function YearlySchedulePage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year: rawYear } = await params;
  const year = parseScheduleYear(rawYear);
  if (!year) notFound();

  const years = activeScheduleYears();
  const from = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const to = new Date(Date.UTC(year, 11, 31, 23, 59, 59));

  const caller = timelineRouter.createCaller({
    db,
    session: null,
    headers: new Headers(),
  });

  const entries = await caller
    .list({
      from,
      to,
      categories: ["EVENT", "SUMMONING_CAMPAIGN"],
    })
    .catch((error) => {
      if (process.env.SKIP_ENV_VALIDATION === "1") return [];
      throw error;
    });

  const eventCount = entries.filter((entry) => entry.kind === "EVENT").length;
  const bannerCount = entries.filter((entry) => entry.kind === "BANNER").length;
  const confirmedCount = entries.filter(
    (entry) => entry.status === "OFFICIAL",
  ).length;
  const projectedCount = entries.length - confirmedCount;

  return (
    <main className="content-page">
      <header className="content-app-bar">
        <Link
          className="content-brand"
          href="/"
          aria-label="FGO Chronicle home"
        >
          <span className="timeline-brand-mark" aria-hidden="true" />
          <span>FGO Chronicle</span>
        </Link>
        <Link className="content-back-link" href="/">
          Open planner
        </Link>
      </header>

      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <p className="sheet-eyebrow">FGO Global (NA) Schedule</p>
              <h1>FGO NA {year} Banner Schedule &amp; Events</h1>
              <p className="sheet-header-sub">
                Official and projected dates for {year} (UTC).
              </p>
            </div>
            <div className="sheet-header-actions">
              <Link className="sheet-header-link" href="/pity-calculator">
                Pity calculator
              </Link>
              <Link className="sheet-header-link" href="/">
                Track savings →
              </Link>
            </div>
          </header>

          <div className="sheet-tabs-bar">
            <nav aria-label="Forecast years">
              <ul className="sheet-tabs">
                {years.map((y) => (
                  <li key={y}>
                    <Link
                      className="sheet-tab-link"
                      href={`/schedule/${y}`}
                      aria-current={y === year ? "page" : undefined}
                    >
                      {y}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <span className="sheet-section-count">
              Showing {entries.length.toLocaleString("en-NZ")} scheduled{" "}
              {entries.length === 1 ? "entry" : "entries"}
            </span>
          </div>

          <div className="sheet-kpi-strip">
            <div className="sheet-kpi-cell">
              <span className="sheet-kpi-label">Total Scheduled</span>
              <span className="sheet-kpi-value">
                {entries.length.toLocaleString("en-NZ")}
              </span>
              <span className="sheet-kpi-meta">Events &amp; banners</span>
            </div>
            <div className="sheet-kpi-cell">
              <span className="sheet-kpi-label">Events</span>
              <span className="sheet-kpi-value">
                {eventCount.toLocaleString("en-NZ")}
              </span>
              <span className="sheet-kpi-meta">
                Story, seasonal &amp; quests
              </span>
            </div>
            <div className="sheet-kpi-cell">
              <span className="sheet-kpi-label">Summoning Campaigns</span>
              <span className="sheet-kpi-value">
                {bannerCount.toLocaleString("en-NZ")}
              </span>
              <span className="sheet-kpi-meta">Pickup &amp; paid banners</span>
            </div>
            <div className="sheet-kpi-cell">
              <span className="sheet-kpi-label">Confirmed / Projected</span>
              <span className="sheet-kpi-value">
                {confirmedCount.toLocaleString("en-NZ")} /{" "}
                {projectedCount.toLocaleString("en-NZ")}
              </span>
              <span className="sheet-kpi-meta">Official vs. JP-derived</span>
            </div>
          </div>

          {entries.length === 0 ? (
            <div className="sheet-callout">
              <p>No scheduled events or banners found for {year}.</p>
              <Link className="sheet-btn-secondary" href="/">
                Open timeline →
              </Link>
            </div>
          ) : (
            <section className="sheet-section">
              <div className="sheet-section-bar">
                <h2>{year} Chronological Ledger</h2>
                <span className="sheet-section-count">All dates UTC</span>
              </div>
              <ul className="sheet-rows">
                {entries.map((entry) => {
                  const featuredFiveStars =
                    entry.kind === "BANNER"
                      ? (entry.featuredServants ?? []).filter(
                          (s) => s.rarity === 5,
                        )
                      : [];
                  const isBanner = entry.kind === "BANNER";
                  return (
                    <li key={entry.key} className="sheet-row">
                      <div className="sheet-row-date">
                        <span>{formatScheduleDayRange(entry, "UTC")}</span>
                        <span className="sheet-row-date-sub">UTC</span>
                      </div>
                      <div className="sheet-row-body">
                        <span className="sheet-row-title">{entry.name}</span>
                        <div className="sheet-row-pills">
                          <span
                            className="sheet-pill"
                            data-tone={isBanner ? "banner" : "event"}
                          >
                            {isBanner ? "Banner" : "Event"}
                          </span>
                          <span
                            className="sheet-pill"
                            data-tone={
                              entry.status === "OFFICIAL"
                                ? "positive"
                                : undefined
                            }
                          >
                            {scheduleStatusNames[entry.status]}
                          </span>
                        </div>
                        {featuredFiveStars.length > 0 ? (
                          <div className="sheet-servant-chips">
                            {featuredFiveStars.map((servant) => (
                              <Link
                                key={servant.id}
                                className="sheet-servant-chip"
                                href={servantPath(servant.id, servant.name)}
                              >
                                <ServantThumbnail
                                  url={servant.thumbnailUrl}
                                  name={servant.name}
                                  size={24}
                                />
                                <span>{servant.name}</span>
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="sheet-row-meta">
                        {featuredFiveStars.length > 0 ? (
                          <span className="sheet-section-count">
                            {featuredFiveStars.length} featured 5★
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </article>
      </div>
    </main>
  );
}
