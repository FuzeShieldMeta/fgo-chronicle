import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import {
  activeScheduleYears,
  scheduleRangeOverlapsYear,
  serialiseScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { getCachedYearlySchedule } from "~/server/services/yearly-schedule";
import { isPaidBannerFormat } from "~/shared/banner-format";
import {
  ScheduleLedgerClient,
  type SchedulePortraits,
  type ScheduleRow,
} from "./_components/schedule-ledger-client";

export const revalidate = 86400;

const loadYearlySchedule = cache((year: number) =>
  getCachedYearlySchedule(year),
);

function parseScheduleYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return activeScheduleYears().includes(year) ? year : null;
}

function buildScheduleRows(
  schedule: Awaited<ReturnType<typeof getCachedYearlySchedule>>,
) {
  const portraits: SchedulePortraits = {};
  const rows: ScheduleRow[] = [];
  for (const entry of schedule) {
    const banner = entry.kind === "BANNER" ? entry : null;
    const paid = isPaidBannerFormat(banner?.format);
    const inline = banner?.featuredServants ?? banner?.featuredFiveStars ?? [];
    const count = banner?.featuredFiveStarCount ?? 0;
    for (const servant of inline) {
      portraits[servant.id] ??= [
        servant.name,
        servant.thumbnailUrl ?? null,
        servant.className ?? null,
        servant.rarity ?? null,
      ];
    }
    const inlineFiveStarCount = inline.filter(
      (servant) => servant.rarity === 5,
    ).length;
    const row: ScheduleRow = {
      key: entry.key,
      name: entry.name,
      start: serialiseScheduleTime(entry.startsAt, entry.startsAtPrecision),
      end: entry.endsAt
        ? serialiseScheduleTime(entry.endsAt, entry.endsAtPrecision)
        : null,
      kind: paid ? "Paid" : banner ? "Banner" : "Event",
      format: banner?.format,
      official: entry.status === "OFFICIAL",
      status: entry.status,
      ids: inline.map((servant) => servant.id),
    };
    if (entry.kind === "EVENT" && entry.hasLottery) {
      row.hasLottery = true;
    }
    if (paid || count > inlineFiveStarCount) {
      row.fiveStarCount = count;
    }
    rows.push(row);
  }
  return { portraits, rows };
}

function buildYearlyScheduleDescription(
  year: number,
  counts: { eventCount: number; bannerCount: number; paidCount: number },
) {
  const { eventCount, bannerCount, paidCount } = counts;
  if (eventCount + bannerCount === 0) {
    return `FGO NA ${year} events and summoning banners, including New Year, GSSR Lucky Bag, and Destiny Order campaigns, with local-timezone dates.`;
  }
  const eventLabel = `${eventCount} ${eventCount === 1 ? "event" : "events"}`;
  const bannerLabel = `${bannerCount} ${bannerCount === 1 ? "banner" : "banners"}`;
  if (paidCount > 0) {
    return `FGO NA ${year} schedule: ${eventLabel} & ${bannerLabel}, including ${paidCount} Paid SQ (GSSR Lucky Bag & Destiny Order) and New Year campaigns. Local-timezone dates.`;
  }
  return `FGO NA ${year} schedule: ${eventLabel} & ${bannerLabel}, including New Year campaigns, with official and projected local-timezone dates.`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const year = parseScheduleYear((await params).year);
  if (!year) return { title: "Schedule Not Found" };
  const schedule = await loadYearlySchedule(year);
  const { rows } = buildScheduleRows(schedule);
  const yearRows = rows.filter(
    (row) =>
      scheduleRangeOverlapsYear(row.start, row.end, year, "UTC") !== null,
  );
  const eventCount = yearRows.filter((row) => row.kind === "Event").length;
  const bannerCount = yearRows.length - eventCount;
  const paidCount = yearRows.filter((row) => row.kind === "Paid").length;
  return buildPageMetadata({
    title: `FGO NA ${year} Banner Schedule & Events`,
    description: buildYearlyScheduleDescription(year, {
      eventCount,
      bannerCount,
      paidCount,
    }),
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
  const schedule = await loadYearlySchedule(year);
  const { portraits, rows } = buildScheduleRows(schedule);
  const initialTodayUtc = new Date().toISOString().slice(0, 10);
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
      <div className="schedule-sheet-wrap">
        <article className="schedule-sheet">
          <ScheduleLedgerClient
            key={year}
            year={year}
            portraits={portraits}
            rows={rows}
            years={activeScheduleYears()}
            initialTodayUtc={initialTodayUtc}
          />
        </article>
      </div>
    </main>
  );
}
