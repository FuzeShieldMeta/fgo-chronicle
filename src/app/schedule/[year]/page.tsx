import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";
import {
  groupTimelineCampaigns,
  type CampaignEntry,
} from "~/app/timeline/_lib/banner-campaign";
import { serialiseScheduleTime } from "~/app/timeline/_lib/schedule-date";
import { getCachedTimelineList } from "~/server/api/routers/timeline";
import { isPaidBannerFormat } from "~/shared/banner-format";
import {
  ScheduleLedgerClient,
  type ScheduleRow,
  type SchedulePortraits,
} from "./_components/schedule-ledger-client";

export const revalidate = 3600;
const MAX_INLINE_CHIPS = 6;
const MEGA_POOL_THRESHOLD = 12;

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
  // Include a day on either side for pickups that cross New Year in local time.
  const from = new Date(Date.UTC(year - 1, 11, 31));
  const to = new Date(Date.UTC(year + 1, 0, 2) - 1);
  const entries = await getCachedTimelineList({
    from,
    to,
    categories: ["EVENT", "SUMMONING_CAMPAIGN"],
  });
  const portraits: SchedulePortraits = {};
  const rows: ScheduleRow[] = [];
  const windows = new Map<string, CampaignEntry[]>();
  for (const entry of entries) {
    // The timeline also loads siblings outside the requested year for campaign details.
    if (
      entry.startsAt > to ||
      (entry.endsAt ?? entry.startsAt) < from ||
      (entry.kind === "BANNER" && entry.campaignAggregate)
    )
      continue;
    const key = [
      entry.startsAt.getTime(),
      entry.endsAt?.getTime(),
      entry.startsAtPrecision,
      entry.endsAtPrecision,
      entry.status,
      entry.kind === "BANNER" ? entry.format : entry.kind,
    ].join("/");
    const window = windows.get(key) ?? [];
    window.push(entry);
    windows.set(key, window);
  }
  // Keep different pickup periods separate, even within a single campaign.
  const schedule = Array.from(windows.values())
    .flatMap((window) => groupTimelineCampaigns(window))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const entry of schedule) {
    const banner = entry.kind === "BANNER" ? entry : null;
    const paid = isPaidBannerFormat(banner?.format);
    const featured = banner?.featuredServants ?? [];
    const roster =
      paid && banner
        ? [
            ...new Map(
              [
                ...featured,
                ...(entry.pickups ?? [banner]).flatMap(
                  (pickup) =>
                    pickup.paidPools?.flatMap((pool) => pool.servants) ?? [],
                ),
              ].map((servant) => [servant.id, servant]),
            ).values(),
          ]
        : featured;
    const fiveStars = roster.filter((servant) => servant.rarity === 5);
    const collapsed = paid || fiveStars.length > MEGA_POOL_THRESHOLD;
    const inline = collapsed ? [] : fiveStars.slice(0, MAX_INLINE_CHIPS);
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
      ids: inline.map((servant) => servant.id),
    };
    if (collapsed || fiveStars.length > inline.length) {
      row.pool = {
        key: entry.pickups?.[0]?.key ?? entry.key,
        count: fiveStars.length,
      };
    }
    rows.push(row);
  }
  return (
    <main className="content-page">
      <ContentAppBar href="/servants" label="Servants" />
      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <p className="sheet-eyebrow">FGO Global (NA) Schedule</p>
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
