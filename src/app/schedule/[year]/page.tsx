import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import {
  activeScheduleYears,
  serialiseScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { getCachedYearlySchedule } from "~/server/services/yearly-schedule";
import {
  servantStorageOrigin,
  servantThumbnailPublicPath,
} from "~/server/services/servant-storage-config.mjs";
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
  artworkBase: string,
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
    if (entry.kind === "EVENT") {
      if (entry.hasLottery) {
        row.hasLottery = true;
      }
      if ("artworkUrl" in entry && entry.artworkUrl) {
        row.artwork =
          artworkBase && entry.artworkUrl.startsWith(artworkBase)
            ? entry.artworkUrl.slice(artworkBase.length)
            : entry.artworkUrl;
      }
      if ("wikiUrl" in entry && entry.wikiUrl) {
        row.wikiUrl = entry.wikiUrl;
      }
    }
    if (paid || count > inlineFiveStarCount) {
      row.fiveStarCount = count;
    }
    rows.push(row);
  }
  return { portraits, rows };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const year = parseScheduleYear((await params).year);
  if (!year) return { title: "Schedule Not Found" };
  return buildPageMetadata({
    title: `FGO NA ${year} Banners, Events & New Year`,
    description: `Complete FGO NA ${year} banner schedule from New Year to December. Official and JP-projected dates for rate-ups, events, GSSR, and Destiny Order.`,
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
  const origin = servantStorageOrigin(process.env.IMAGE_STORAGE_URL);
  const artworkBase = origin ? origin + servantThumbnailPublicPath : "";
  const { portraits, rows } = buildScheduleRows(schedule, artworkBase);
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
            artworkBase={artworkBase}
            years={activeScheduleYears()}
            initialTodayUtc={initialTodayUtc}
          />
        </article>
      </div>
    </main>
  );
}
