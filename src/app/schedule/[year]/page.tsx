import { siteUrl } from "~/app/_lib/site-url";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";
import {
  scheduleRangeOverlapsYear,
  serialiseScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { getCachedYearlySchedule } from "~/server/services/yearly-schedule";
import { isPaidBannerFormat } from "~/shared/banner-format";
import {
  ScheduleLedgerClient,
  type ScheduleRow,
  type SchedulePortraits,
} from "./_components/schedule-ledger-client";

export const revalidate = 21600;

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
  const year = parseScheduleYear((await params).year);
  if (!year) return { title: "Schedule Not Found" };
  return buildPageMetadata({
    title: `FGO NA ${year} Banner Schedule & Events`,
    description: `FGO Global (NA) ${year} events and summoning banners, with official and projected dates.`,
    path: `/schedule/${year}`,
  });
}

export default async function YearlySchedulePage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const year = parseScheduleYear((await params).year);
  if (!year) notFound();
  const schedule = await getCachedYearlySchedule(year);
  const portraits: SchedulePortraits = {};
  const rows: ScheduleRow[] = [];
  for (const entry of schedule) {
    const banner = entry.kind === "BANNER" ? entry : null;
    const paid = isPaidBannerFormat(banner?.format);
    const inline = banner?.featuredFiveStars ?? [];
    const count = banner?.featuredFiveStarCount ?? 0;
    for (const servant of inline) {
      portraits[servant.id] ??= [servant.name, servant.thumbnailUrl ?? null];
    }
    const row: ScheduleRow = {
      name: entry.name,
      start: serialiseScheduleTime(entry.startsAt, entry.startsAtPrecision),
      end: entry.endsAt
        ? serialiseScheduleTime(entry.endsAt, entry.endsAtPrecision)
        : null,
      kind: paid ? "Paid" : banner ? "Banner" : "Event",
      official: entry.status === "OFFICIAL",
      status: entry.status,
      ids: inline.map((servant) => servant.id),
    };
    if (paid || count > inline.length) {
      row.pool = {
        key: entry.key,
        count,
      };
    }
    rows.push(row);
  }
  const yearRows = rows.filter(
    (row) =>
      scheduleRangeOverlapsYear(row.start, row.end, year, "UTC") !== null,
  );
  const eventCount = yearRows.filter((row) => row.kind === "Event").length;
  const bannerCount = yearRows.length - eventCount;
  const paidCount = yearRows.filter((row) => row.kind === "Paid").length;
  return (
    <main className="content-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd(
            buildBreadcrumbJsonLd(
              [
                { name: "Home", path: "/" },
                { name: `${year} Schedule`, path: `/schedule/${year}` },
              ],
              siteUrl,
            ),
          ),
        }}
      />
      <ContentAppBar href="/servants" label="Servants" />
      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <h1>FGO NA {year} Banner Schedule &amp; Events</h1>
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
          <p className="sheet-schedule-intro">
            {yearRows.length > 0
              ? `Tracking ${eventCount} ${eventCount === 1 ? "event" : "events"} and ${bannerCount} summoning ${bannerCount === 1 ? "banner" : "banners"} for FGO NA in ${year}${paidCount > 0 ? `, including ${paidCount} Paid SQ ${paidCount === 1 ? "campaign" : "campaigns"}` : ""}. `
              : `Scheduled FGO NA events and summoning banners for ${year}. `}
            Official dates reflect FGO Global announcements; projected dates are
            estimated two years ahead of JP.
          </p>
          <ScheduleLedgerClient
            key={year}
            year={year}
            portraits={portraits}
            rows={rows}
            years={activeScheduleYears()}
          />
        </article>
      </div>
    </main>
  );
}
