import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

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

      <article className="content-main">
        <h1>FGO NA {year} Banner Schedule &amp; Events</h1>
        <p className="content-lead">
          FGO Global (NA) events and summoning banners for {year}.{" "}
          <Link href="/">Open the planner</Link> to track your Saint Quartz and
          Summon Tickets across the year.
        </p>

        <nav aria-label="Forecast years" style={{ marginBottom: "1.5rem" }}>
          <ul
            style={{
              display: "flex",
              gap: "0.75rem",
              listStyle: "none",
              padding: 0,
              margin: 0,
            }}
          >
            {years.map((y) => (
              <li key={y}>
                {y === year ? (
                  <strong>{y} Schedule</strong>
                ) : (
                  <Link href={`/schedule/${y}`}>{y} Schedule</Link>
                )}
              </li>
            ))}
          </ul>
        </nav>

        {entries.length === 0 ? (
          <p>No scheduled events or banners found for {year}.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th
                    style={{
                      textAlign: "left",
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    Dates (UTC)
                  </th>
                  <th
                    style={{
                      textAlign: "left",
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    Event / Banner
                  </th>
                  <th
                    style={{
                      textAlign: "left",
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    Status
                  </th>
                  <th
                    style={{
                      textAlign: "left",
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    Featured 5★ Servants
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const featuredFiveStars =
                    entry.kind === "BANNER"
                      ? (entry.featuredServants ?? []).filter(
                          (s) => s.rarity === 5,
                        )
                      : [];
                  return (
                    <tr key={entry.key}>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatScheduleDayRange(entry, "UTC")}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                        }}
                      >
                        {entry.name}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                        }}
                      >
                        {scheduleStatusNames[entry.status]}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                        }}
                      >
                        {featuredFiveStars.length > 0
                          ? featuredFiveStars.map((servant, idx) => (
                              <span key={servant.id}>
                                {idx > 0 ? ", " : ""}
                                <Link
                                  href={servantPath(servant.id, servant.name)}
                                >
                                  {servant.name}
                                </Link>
                              </span>
                            ))
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </main>
  );
}
