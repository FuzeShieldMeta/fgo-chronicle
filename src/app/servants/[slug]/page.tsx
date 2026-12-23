import { siteUrl } from "~/app/_lib/site-url";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import {
  loadServantPageData,
  formatMonthYearUtc,
  fullBannerTitle,
  pullCount,
} from "../servant-forecast";
import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

import {
  LocalBannerCountdown,
  LocalBannerDateRange,
} from "./_components/local-banner-date";
import {
  ServantBannerList,
  type ServantBannerRow,
} from "./_components/servant-banner-list";
import { ServantShareButton } from "~/app/timeline/_components/servant-share-button";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import {
  activeScheduleYears,
  formatCalendarDay,
  formatScheduleDayRange,
  formatShortCalendarDay,
} from "~/app/timeline/_lib/schedule-date";
import { calendarDayDistance } from "~/app/timeline/_lib/schedule-layout";
import {
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import { formatPaidBannerBadge } from "~/shared/banner-format";
import { atlasAcademyServantUrl } from "~/shared/featured-servants";
import {
  parseServantSlugId,
  servantPath,
  servantSlug,
} from "~/shared/servant-slug";

export const revalidate = 86400;

function bannerFocusHref(bannerId: string): string {
  const withoutPrefix = bannerId.startsWith("banner:")
    ? bannerId.slice("banner:".length)
    : bannerId;
  const baseId = withoutPrefix.split(":")[0] ?? withoutPrefix;
  return `/?focus=${encodeURIComponent(`banner:${baseId}`)}`;
}

function formatBannerRowStatus(
  live: boolean,
  status: "OFFICIAL" | "CURATED" | "PROJECTED",
): {
  statusLabel: string | null;
  statusTone?: "live" | "positive" | "projected";
} {
  if (live) return { statusLabel: "Live", statusTone: "live" };
  if (status === "OFFICIAL") {
    return { statusLabel: "Official", statusTone: "positive" };
  }
  if (status === "CURATED") {
    return { statusLabel: null };
  }
  return { statusLabel: "Projected", statusTone: "projected" };
}

function formatConciseBannerDate(targetDay: string, todayDay: string): string {
  return calendarDayDistance(todayDay, targetDay) <= 330
    ? formatShortCalendarDay(targetDay)
    : formatCalendarDay(targetDay);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const id = parseServantSlugId(slug);
  if (!id) return { title: "Servant Not Found" };

  const data = await loadServantPageData(id);
  if (!data) return { title: "Servant Not Found" };

  const { servant } = data;
  const { nextStandardBanner, isLiveNow } = servant;
  const canonical = servantPath(servant.id, servant.name);
  const title = `${servant.name} - FGO NA Banners & SQ Forecast`;

  let description = `Upcoming FGO Global (NA) banners for ${servant.name} (${servant.rarity ?? "?"}★ ${servant.className}), with dates and estimated Saint Quartz you can save beforehand.`;
  if (nextStandardBanner && isLiveNow) {
    description = `${servant.name} is live on FGO NA now (${formatScheduleDayRange(nextStandardBanner, "UTC")}).`;
  } else if (nextStandardBanner) {
    description = `Next NA banner: ${formatMonthYearUtc(nextStandardBanner.startsAt)} · Est. ${data.estimatedSq.toLocaleString("en-NZ")} SQ and ${data.estimatedTickets.toLocaleString("en-NZ")} tickets saved before launch.`;
  }

  return buildPageMetadata({
    title,
    description,
    path: canonical,
    ogImage: null,
  });
}

export default async function ServantBannerPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const id = parseServantSlugId(slug);
  if (!id) notFound();

  const data = await loadServantPageData(id);
  if (!data) notFound();

  const expectedSlug = servantSlug(data.servant.id, data.servant.name);
  if (slug !== expectedSlug) {
    permanentRedirect(servantPath(data.servant.id, data.servant.name));
  }

  const classLabel = data.servant.className;
  const atlasUrl = atlasAcademyServantUrl(
    data.servant.id,
    data.servant.atlasNaAvailable,
  );
  const { rarity } = data.servant;
  const { liveStandardBanner, nextFutureStandardBanner } = data;
  const primaryBanner =
    liveStandardBanner ??
    nextFutureStandardBanner ??
    data.servant.pickups[0] ??
    null;
  const primaryFocusHref = primaryBanner
    ? bannerFocusHref(primaryBanner.id)
    : "/";
  const remaining = Math.max(0, summonPityThreshold - data.pulls);
  const initialTodayUtc = data.asOf.toISOString().slice(0, 10);

  const bannerRows: ServantBannerRow[] = data.servant.pickups.map((banner) => ({
    id: banner.id,
    focusHref: bannerFocusHref(banner.id),
    rotations:
      banner.rotationCount > 1
        ? banner.rotations.map(
            ({
              key,
              startsAt,
              endsAt,
              startsAtPrecision,
              endsAtPrecision,
            }) => ({
              key,
              startsAtIso: startsAt.toISOString(),
              endsAtIso: endsAt?.toISOString() ?? null,
              startsAtPrecision,
              endsAtPrecision,
            }),
          )
        : undefined,
    name: fullBannerTitle(banner) ?? banner.name,
    startsAtIso: banner.startsAt.toISOString(),
    endsAtIso: banner.endsAt ? banner.endsAt.toISOString() : null,
    startsAtPrecision: banner.startsAtPrecision,
    endsAtPrecision: banner.endsAtPrecision,
    formatLabel: banner.paid ? formatPaidBannerBadge(banner.format) : null,
    paid: banner.paid,
    live: banner.startsAt <= data.asOf,
    cumulativePulls: data.cumulativePullsByBannerId[banner.id] ?? null,
    ...formatBannerRowStatus(banner.startsAt <= data.asOf, banner.status),
  }));

  const scheduleYears = activeScheduleYears(data.asOf);
  const preferredScheduleYear = primaryBanner
    ? primaryBanner.startsAt.getUTCFullYear()
    : scheduleYears[0]!;
  const footerScheduleYear = scheduleYears.includes(preferredScheduleYear)
    ? preferredScheduleYear
    : scheduleYears[0]!;

  const totalUpcoming = data.servant.pickups.length;
  const upcomingLabel = `${totalUpcoming} upcoming ${totalUpcoming === 1 ? "banner" : "banners"}`;
  const nextStartDay = nextFutureStandardBanner
    ? (data.savingsTargetDay ??
      nextFutureStandardBanner.startsAt.toISOString().slice(0, 10))
    : null;
  const conciseNextDate = nextStartDay
    ? formatConciseBannerDate(nextStartDay, initialTodayUtc)
    : null;
  const pityCalcHref = `/pity-calculator?sq=${data.estimatedSq}&tickets=${data.estimatedTickets}`;

  return (
    <main className="content-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd(
            buildBreadcrumbJsonLd(
              [
                { name: "Home", path: "/" },
                { name: "Servants", path: "/servants" },
                {
                  name: data.servant.name,
                  path: servantPath(id, data.servant.name),
                },
              ],
              siteUrl,
            ),
          ),
        }}
      />
      <ContentAppBar href="/servants" label="Servants" />

      <div className="servant-sheet-wrap">
        <article className="servant-sheet">
          <div className="servant-top-band">
            <header className="servant-editorial-header">
              <div className="servant-header-identity">
                <ServantThumbnail
                  url={data.servant.thumbnailUrl}
                  name={data.servant.name}
                  size={74}
                />
                <div className="servant-header-titles">
                  <h1>{data.servant.name}</h1>
                  <div className="servant-header-meta">
                    <span className="servant-header-tags">
                      {data.servant.rarity != null ? (
                        <span
                          className="timeline-rarity-tag"
                          data-rarity={data.servant.rarity}
                        >
                          ★{data.servant.rarity}
                        </span>
                      ) : null}
                      <span className="servant-header-class">{classLabel}</span>
                    </span>
                    <span className="servant-header-summary">
                      {totalUpcoming === 0 ? (
                        "No upcoming NA banners in the next 2 years"
                      ) : liveStandardBanner ? (
                        `${upcomingLabel} · Live now`
                      ) : nextFutureStandardBanner && conciseNextDate ? (
                        <>
                          {upcomingLabel} · Next up {conciseNextDate} (
                          <LocalBannerCountdown
                            startsAtIso={nextFutureStandardBanner.startsAt.toISOString()}
                            startsAtPrecision={
                              nextFutureStandardBanner.startsAtPrecision
                            }
                            asOfIso={data.asOf.toISOString()}
                            compact
                          />
                          )
                        </>
                      ) : (
                        `${totalUpcoming} Paid SQ ${totalUpcoming === 1 ? "banner" : "banners"}`
                      )}
                    </span>
                  </div>
                </div>
              </div>
              <div className="servant-header-actions">
                <Link className="sheet-btn-primary" href={primaryFocusHref}>
                  Plan on timeline
                </Link>
                <ServantShareButton
                  servantId={data.servant.id}
                  servantName={data.servant.name}
                  variant="pill"
                  label="Share"
                />
                <a
                  className="sheet-btn-secondary"
                  href={atlasUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Atlas <span aria-hidden="true">↗</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>
            </header>

            {!nextFutureStandardBanner ? (
              <p className="servant-planner-nudge">
                Already have Saint Quartz saved? Add your balance in the{" "}
                <Link
                  className="schedule-planner-nudge-link"
                  href={primaryFocusHref}
                >
                  interactive planner
                </Link>{" "}
                for exact odds.
              </p>
            ) : null}
          </div>

          {liveStandardBanner ? (
            <div className="servant-live-strip">
              <p>
                <span className="schedule-badge" data-tone="live">
                  Live
                </span>{" "}
                <strong>
                  {fullBannerTitle(liveStandardBanner) ??
                    liveStandardBanner.name}
                </strong>{" "}
                (
                <LocalBannerDateRange
                  startsAtIso={liveStandardBanner.startsAt.toISOString()}
                  endsAtIso={
                    liveStandardBanner.endsAt
                      ? liveStandardBanner.endsAt.toISOString()
                      : null
                  }
                  startsAtPrecision={liveStandardBanner.startsAtPrecision}
                  endsAtPrecision={liveStandardBanner.endsAtPrecision}
                />
                )
              </p>
              <Link
                className="servant-live-plan-btn"
                href={bannerFocusHref(liveStandardBanner.id)}
              >
                Plan
              </Link>
            </div>
          ) : null}

          {nextFutureStandardBanner && conciseNextDate ? (
            <section
              className="servant-forecast-strip"
              aria-label="Pull forecast before next standard banner"
            >
              <p className="servant-forecast-line">
                <span>You can earn </span>
                <strong className="servant-forecast-pulls">
                  {pullCount(data.pulls)}
                </strong>
                <span> (</span>
                <span className="servant-forecast-resource">
                  <Image
                    src="/icons/saint-quartz.png"
                    alt=""
                    width={14}
                    height={14}
                    className="sheet-resource-icon"
                  />
                  {data.estimatedSq.toLocaleString("en-NZ")} SQ
                </span>
                <span> · </span>
                <span className="servant-forecast-resource">
                  <Image
                    src="/icons/summon-ticket.png"
                    alt=""
                    width={14}
                    height={14}
                    className="sheet-resource-icon"
                  />
                  {data.estimatedTickets.toLocaleString("en-NZ")}{" "}
                  {data.estimatedTickets === 1 ? "ticket" : "tickets"}
                </span>
                <span>) before {conciseNextDate}</span>
                {rarity === 5 && data.pulls > 0 ? (
                  <span className="servant-forecast-odds">
                    {" · "}
                    {remaining === 0
                      ? "Guaranteed NP1"
                      : `~${(standardSsrOdds(data.pulls) * 100).toFixed(1)}% for NP1`}
                  </span>
                ) : null}
                {rarity === 5 ? (
                  <>
                    {" "}
                    <span
                      className="servant-pity-badge"
                      data-tone={remaining === 0 ? "positive" : "shortfall"}
                    >
                      {remaining === 0
                        ? "Pity reached"
                        : `${remaining.toLocaleString("en-NZ")} short of pity`}
                    </span>
                  </>
                ) : null}
              </p>

              <p className="servant-forecast-sub">
                {rarity === 5 && remaining === 0 ? (
                  <>Starting from 0, you&apos;re already on track for pity. </>
                ) : rarity === 5 && data.pityReachedBannerDate ? (
                  <>
                    Starting from 0, you&apos;ll hit pity by{" "}
                    <strong className="servant-pity-milestone">
                      {formatCalendarDay(data.pityReachedBannerDate)}
                    </strong>
                    . Already have SQ saved?{" "}
                  </>
                ) : (
                  <>Starting from 0. Already have SQ saved? </>
                )}
                Track your balance in the{" "}
                <Link
                  className="schedule-planner-nudge-link"
                  href={primaryFocusHref}
                >
                  interactive planner
                </Link>
                {rarity === 5 ? (
                  <>
                    {" "}
                    or{" "}
                    <Link
                      className="schedule-planner-nudge-link"
                      href={pityCalcHref}
                    >
                      check NP1–NP6 odds
                    </Link>
                  </>
                ) : null}
                .
              </p>
            </section>
          ) : !liveStandardBanner && data.servant.pickups.length > 0 ? (
            <div className="servant-inline-note">
              <p>
                Only Paid SQ campaigns (Lucky Bag / Destiny Order) are scheduled
                for {data.servant.name} in the next two years. Browse the{" "}
                <Link className="schedule-planner-nudge-link" href="/servants">
                  Servant directory
                </Link>{" "}
                or open the{" "}
                <Link
                  className="schedule-planner-nudge-link"
                  href={primaryFocusHref}
                >
                  timeline
                </Link>
                .
              </p>
            </div>
          ) : null}

          {bannerRows.length > 0 ? (
            <ServantBannerList
              banners={bannerRows}
              initialTodayUtc={initialTodayUtc}
            />
          ) : (
            <div className="servant-inline-note">
              <p>
                No upcoming NA banners are scheduled for {data.servant.name} in
                the next two years. Browse the{" "}
                <Link className="schedule-planner-nudge-link" href="/servants">
                  Servant directory
                </Link>{" "}
                or open the{" "}
                <Link className="schedule-planner-nudge-link" href="/">
                  timeline
                </Link>
                .
              </p>
            </div>
          )}

          <footer className="servant-footer">
            <nav aria-label="Site links" className="servant-site-footer">
              <Link href="/">Planner</Link>
              <Link href={`/schedule/${footerScheduleYear}`}>
                {footerScheduleYear} schedule
              </Link>
              <Link href="/servants">Servants</Link>
              <Link href="/pity-calculator">Pity calculator</Link>
              <Link href="/methodology">Methodology</Link>
              <Link href="/privacy">Privacy</Link>
            </nav>
          </footer>
        </article>
      </div>
    </main>
  );
}
