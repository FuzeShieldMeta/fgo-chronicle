import { siteUrl } from "~/app/_lib/site-url";
import {
  buildBreadcrumbJsonLd,
  buildServantJsonLd,
  serialiseJsonLd,
} from "~/app/_lib/json-ld";
import {
  loadServantPageData,
  formatMonthYearUtc,
  fullBannerTitle,
} from "../servant-forecast";
import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";

import type { Metadata } from "next";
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
import {
  ServantDisplayHeading,
  ServantDisplayName,
} from "./_components/servant-display-heading";
import { ServantForecastStrip } from "./_components/servant-forecast-strip";
import { ServantShareButton } from "~/app/timeline/_components/servant-share-button";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import { servantThumbnailSizes } from "~/app/timeline/_lib/timeline-layout-config";
import {
  activeScheduleYears,
  formatCalendarDay,
  formatScheduleDayRange,
  formatShortCalendarDay,
} from "~/app/timeline/_lib/schedule-date";
import { calendarDayDistance } from "~/app/timeline/_lib/schedule-layout";
import { buildFocusHref } from "~/app/timeline/_lib/focus-link";
import { formatPaidBannerBadge } from "~/shared/banner-format";
import { normaliseFandomWikiUrl } from "~/shared/fandom-wiki.mjs";
import {
  atlasAcademyServantUrl,
  formatDisambiguatedServantLabel,
} from "~/shared/featured-servants";
import {
  parseServantSlugId,
  servantPath,
  servantSlug,
} from "~/shared/servant-slug";
import { getServantDisplayAliases } from "~/shared/timeline-search";

export const revalidate = 86400;

function bannerFocusHref(bannerId: string): string {
  const withoutPrefix = bannerId.startsWith("banner:")
    ? bannerId.slice("banner:".length)
    : bannerId;
  const baseId = withoutPrefix.split(":")[0] ?? withoutPrefix;
  return buildFocusHref(`banner:${baseId}`);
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
  const { nextStandardBanner, nextAnyBanner, isLiveNow } = servant;
  const canonical = servantPath(servant.id, servant.name);
  const nameLength = servant.name.length;

  let title: string;
  let description: string;

  if (nextStandardBanner && isLiveNow) {
    title =
      nameLength <= 21
        ? `${servant.name} FGO NA Banner (Live)`
        : `${servant.name} Banner (Live)`;
    description = `${servant.name} is live on FGO NA now (${formatScheduleDayRange(nextStandardBanner, "UTC")}). Check banner end dates, pickup schedule, and NP1-NP6 summon odds before rate-up closes.`;
  } else if (nextStandardBanner) {
    title =
      nameLength <= 21
        ? `${servant.name} FGO NA Banners & Dates`
        : `${servant.name} Banners & Dates`;
    const monthYear = formatMonthYearUtc(nextStandardBanner.startsAt);
    description = data.savingsTargetDay
      ? `${servant.name}'s next FGO NA banner arrives in ${monthYear}. Est. ${data.estimatedSq.toLocaleString("en-NZ")} SQ and ${data.estimatedTickets.toLocaleString("en-NZ")} tickets saved by launch, plus pickup history and NP1-NP6 odds.`
      : `${servant.name}'s next FGO NA banner arrives in ${monthYear}. Check projected dates, pickup history, and NP1-NP6 summon odds.`;
  } else if (nextAnyBanner) {
    title =
      nameLength <= 10
        ? `${servant.name} FGO NA Banners & GSSR Dates`
        : nameLength <= 21
          ? `${servant.name} FGO NA GSSR Dates`
          : `${servant.name} GSSR Dates`;
    description = `Upcoming FGO NA banners for ${servant.name} (${servant.rarity != null ? `★${servant.rarity}` : "★?"} ${servant.className}): Paid SQ Lucky Bag and Destiny Order pools plus projected dates, excluded from SQ forecast.`;
  } else {
    title =
      nameLength <= 21
        ? `${servant.name} FGO NA Banners & Dates`
        : `${servant.name} Banners & Dates`;
    description = `FGO NA banner schedule for ${servant.name} (${servant.rarity != null ? `★${servant.rarity}` : "★?"} ${servant.className}). No upcoming banners in the next 2 years; view NP1-NP6 summon odds and future updates.`;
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
  const wikiUrl = normaliseFandomWikiUrl(data.servant.wikiUrl);
  const disambiguatedName = formatDisambiguatedServantLabel(
    data.servant.name,
    classLabel,
  );
  const sameAs = wikiUrl ? [atlasUrl, wikiUrl] : [atlasUrl];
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
    detailNote: banner.detailNote,
    coFeaturedNames: banner.coFeatured?.names,
    coFeaturedExtraCount: banner.coFeatured?.extraCount,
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
  const displayAliases = getServantDisplayAliases(data.servant);
  const canonicalPath = servantPath(id, data.servant.name);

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
                  path: canonicalPath,
                },
              ],
              siteUrl,
            ),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serialiseJsonLd(
            buildServantJsonLd({
              name: data.servant.name,
              url: new URL(canonicalPath, siteUrl).href,
              alternateNames: displayAliases,
              sameAs,
            }),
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
                  size={servantThumbnailSizes.profile}
                  responsive
                />
                <ServantDisplayHeading
                  officialName={data.servant.name}
                  aliases={displayAliases}
                  meta={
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
                        <span className="servant-header-class">
                          {classLabel}
                        </span>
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
                  }
                />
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
                {wikiUrl ? (
                  <a
                    className="sheet-btn-secondary btn-external-quiet"
                    href={wikiUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${disambiguatedName} - FGO Fandom Wiki (opens in a new tab)`}
                  >
                    Fandom Wiki <span aria-hidden="true">↗</span>
                  </a>
                ) : null}
                <a
                  className="sheet-btn-secondary btn-external-quiet"
                  href={atlasUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${disambiguatedName} - Atlas Academy (opens in a new tab)`}
                >
                  Atlas <span aria-hidden="true">↗</span>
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
            <ServantForecastStrip
              estimatedSq={data.estimatedSq}
              estimatedTickets={data.estimatedTickets}
              pulls={data.pulls}
              conciseNextDate={conciseNextDate}
              rarity={rarity}
              pityReachedBannerDate={data.pityReachedBannerDate}
              primaryFocusHref={primaryFocusHref}
            />
          ) : !liveStandardBanner && data.servant.pickups.length > 0 ? (
            <div className="servant-inline-note">
              <p>
                Only Paid SQ campaigns (Lucky Bag / Destiny Order) are scheduled
                for <ServantDisplayName officialName={data.servant.name} /> in
                the next two years. Browse the{" "}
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
                No upcoming NA banners are scheduled for{" "}
                <ServantDisplayName officialName={data.servant.name} /> in the
                next two years. Browse the{" "}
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
