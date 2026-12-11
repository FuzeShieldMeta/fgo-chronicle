import { cache } from "react";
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
import { buildIncomeLedger } from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";
import { formatScheduleDayRange } from "~/app/timeline/_lib/schedule-date";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import {
  forecastPullBudget,
  formatMultiSingleBreakdown,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import { bannerRouter } from "~/server/api/routers/banner";
import { timelineRouter } from "~/server/api/routers/timeline";
import { db } from "~/server/db";
import {
  preferEnglishCampaignName,
  publicBannerLabel,
  weeklyJpCampaignLabel,
} from "~/server/services/banner-campaign";
import { withServantThumbnail } from "~/server/services/servant-thumbnails";
import { isPaidBannerFormat, type BannerFormat } from "~/shared/banner-format";
import {
  atlasAcademyServantUrl,
  normaliseServantClassName,
} from "~/shared/featured-servants";
import {
  parseServantSlugId,
  servantPath,
  servantSlug,
} from "~/shared/servant-slug";

export const revalidate = 3600;

const getServantById = cache(async (servantId: number) => {
  return db.servant.findUnique({
    where: { id: servantId },
    select: {
      id: true,
      name: true,
      className: true,
      rarity: true,
      faceId: true,
      thumbnailPath: true,
      atlasNaAvailable: true,
    },
  });
});

const loadServantPageData = cache(async (servantId: number) => {
  const servant = await getServantById(servantId);
  if (!servant) return null;

  const now = new Date();
  const twoYearsOut = new Date(now.getTime() + 730 * 24 * 60 * 60 * 1000);
  const bannerCaller = bannerRouter.createCaller({
    db,
    session: null,
    headers: new Headers(),
  });
  const timelineCaller = timelineRouter.createCaller({
    db,
    session: null,
    headers: new Headers(),
  });

  const { banners } = await bannerCaller.bannersForServant({
    servantId,
    asOf: now,
  });

  const upcomingBanners = banners
    .filter(
      (banner) =>
        banner.timing !== "PAST" &&
        banner.startsAt.getTime() <= twoYearsOut.getTime(),
    )
    .map((banner) => {
      const linkedCampaignName = banner.sourceIdentities?.find(
        (identity) => identity.campaign?.name,
      )?.campaign?.name;
      const campaignName =
        weeklyJpCampaignLabel(
          preferEnglishCampaignName(linkedCampaignName, banner.family?.name),
        ) ?? null;
      const featuredServants = banner.featured.map(({ servant: featured }) => ({
        name: featured.name,
        rarity: featured.rarity,
      }));
      return {
        ...banner,
        name: publicBannerLabel({ ...banner, campaignName }, featuredServants),
      };
    });

  // Skip paid-only banners (Lucky Bag / Destiny Order) when forecasting Free SQ savings.
  const freeSqBanners = upcomingBanners.filter(
    (banner) => !isPaidBannerFormat(banner.format),
  );
  const liveFreeSqBanner =
    freeSqBanners.find((banner) => banner.timing === "ACTIVE") ?? null;
  const nextFutureFreeSqBanner =
    freeSqBanners.find(
      (banner) =>
        (banner.timing === "CONFIRMED_FUTURE" ||
          banner.timing === "PROJECTED_FUTURE") &&
        banner.startsAt >= now,
    ) ?? null;

  let estimatedSq = 0;
  let estimatedTickets = 0;
  let savingsTargetDay: string | null = null;
  if (nextFutureFreeSqBanner) {
    const startDay = now.toISOString().slice(0, 10);
    const targetDay = nextFutureFreeSqBanner.startsAt
      .toISOString()
      .slice(0, 10);
    if (targetDay >= startDay) {
      savingsTargetDay = targetDay;
      const income = await timelineCaller.income({
        from: now,
        to: nextFutureFreeSqBanner.startsAt,
      });
      const days = calendarDays(startDay, targetDay);
      const profile = createDefaultPlayerForecastProfile(startDay);
      const cells = buildIncomeLedger(
        days,
        income,
        profile,
        "UTC",
        createRewardPreferences(),
      );
      for (const day of days) {
        const sqCell = cells.get(`${day}:SAINT_QUARTZ`);
        if (
          sqCell?.closingBalance !== null &&
          sqCell?.closingBalance !== undefined
        ) {
          estimatedSq = sqCell.closingBalance;
        }
        const ticketCell = cells.get(`${day}:SUMMON_TICKET`);
        if (
          ticketCell?.closingBalance !== null &&
          ticketCell?.closingBalance !== undefined
        ) {
          estimatedTickets = ticketCell.closingBalance;
        }
      }
    }
  }

  return {
    asOf: now,
    servant: withServantThumbnail(servant),
    upcomingBanners,
    liveFreeSqBanner,
    nextFutureFreeSqBanner,
    savingsTargetDay,
    estimatedSq,
    estimatedTickets,
  };
});

function formatMonthYearUtc(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatBannerRowFormat(format: BannerFormat): string | null {
  if (format === "LUCKY_BAG") return "Lucky Bag · Paid SQ";
  if (format === "DESTINY_ORDER") return "Destiny Order · Paid SQ";
  return null;
}

function formatBannerRowStatus(
  timing: "PAST" | "ACTIVE" | "CONFIRMED_FUTURE" | "PROJECTED_FUTURE",
  status: "OFFICIAL" | "CURATED" | "PROJECTED",
): { statusLabel: string; statusTone?: "live" | "positive" } {
  if (timing === "ACTIVE") return { statusLabel: "Live", statusTone: "live" };
  if (timing === "CONFIRMED_FUTURE" || status === "OFFICIAL") {
    return { statusLabel: "Confirmed", statusTone: "positive" };
  }
  return { statusLabel: "Projected" };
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

  const { servant, liveFreeSqBanner, nextFutureFreeSqBanner } = data;
  const canonical = servantPath(servant.id, servant.name);
  const title = `${servant.name} — FGO NA Banners & SQ Forecast`;

  let description = `Upcoming FGO Global (NA) banners for ${servant.name} (${servant.rarity ?? "?"}★ ${normaliseServantClassName(servant.className)}), with dates and estimated free Saint Quartz you can save beforehand.`;
  if (nextFutureFreeSqBanner) {
    const nextDateLabel = formatMonthYearUtc(nextFutureFreeSqBanner.startsAt);
    description = `Next NA banner: ${nextDateLabel} · Est. ${data.estimatedSq.toLocaleString("en-NZ")} SQ & ${data.estimatedTickets.toLocaleString("en-NZ")} Summon Tickets before launch.`;
  } else if (liveFreeSqBanner) {
    description = `${servant.name} is live on FGO NA now (${formatScheduleDayRange(liveFreeSqBanner, "UTC")}).`;
  }

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { url: canonical, title, description },
    twitter: { card: "summary", title, description },
  };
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

  const classLabel = normaliseServantClassName(data.servant.className);
  const atlasUrl = atlasAcademyServantUrl(
    data.servant.id,
    data.servant.atlasNaAvailable,
  );
  const primaryFreeSqBanner =
    data.nextFutureFreeSqBanner ?? data.liveFreeSqBanner;
  const pityCalculatorHref = data.nextFutureFreeSqBanner
    ? `/pity-calculator?sq=${data.estimatedSq}&tickets=${data.estimatedTickets}`
    : "/pity-calculator";

  const pullBudget = forecastPullBudget(
    data.estimatedSq,
    data.estimatedTickets,
    0,
  );
  const remainingPullsForPity = Math.max(
    0,
    summonPityThreshold - pullBudget.total,
  );
  const bannerRows: ServantBannerRow[] = data.upcomingBanners.map((banner) => ({
    id: banner.id,
    name: banner.name,
    startsAtIso: banner.startsAt.toISOString(),
    endsAtIso: banner.endsAt ? banner.endsAt.toISOString() : null,
    startsAtPrecision: banner.startsAtPrecision,
    endsAtPrecision: banner.endsAtPrecision,
    formatLabel: formatBannerRowFormat(banner.format),
    paid: isPaidBannerFormat(banner.format),
    ...formatBannerRowStatus(banner.timing, banner.status),
  }));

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
            <div className="sheet-header-identity">
              <span className="sheet-portrait-frame">
                <ServantThumbnail
                  url={data.servant.thumbnailUrl}
                  name={data.servant.name}
                  size={64}
                />
              </span>
              <div className="sheet-header-titles">
                <p className="sheet-eyebrow">FGO NA Banner Schedule</p>
                <h1>{data.servant.name}</h1>
                <div className="sheet-header-sub">
                  <span className="sheet-pill" data-tone="header">
                    {data.servant.rarity ? `${data.servant.rarity}★ ` : ""}
                    {classLabel}
                  </span>
                </div>
              </div>
            </div>
            <div className="sheet-header-actions">
              <ServantShareButton
                servantId={data.servant.id}
                servantName={data.servant.name}
                variant="pill"
                label="Share banners"
              />
              <a
                className="sheet-header-link"
                href={atlasUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Atlas Academy DB ↗
              </a>
            </div>
          </header>

          {data.liveFreeSqBanner ? (
            <div className="sheet-callout" data-tone="live">
              <p>
                <strong>{data.liveFreeSqBanner.name}</strong> is live on NA now
                (
                <LocalBannerDateRange
                  startsAtIso={data.liveFreeSqBanner.startsAt.toISOString()}
                  endsAtIso={
                    data.liveFreeSqBanner.endsAt
                      ? data.liveFreeSqBanner.endsAt.toISOString()
                      : null
                  }
                  startsAtPrecision={data.liveFreeSqBanner.startsAtPrecision}
                  endsAtPrecision={data.liveFreeSqBanner.endsAtPrecision}
                />
                ).
              </p>
            </div>
          ) : null}

          {primaryFreeSqBanner ? (
            <>
              <div className="sheet-kpi-strip">
                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">Next Banner</span>
                  <span className="sheet-kpi-value">
                    <LocalBannerDateRange
                      startsAtIso={primaryFreeSqBanner.startsAt.toISOString()}
                      endsAtIso={
                        primaryFreeSqBanner.endsAt
                          ? primaryFreeSqBanner.endsAt.toISOString()
                          : null
                      }
                      startsAtPrecision={primaryFreeSqBanner.startsAtPrecision}
                      endsAtPrecision={primaryFreeSqBanner.endsAtPrecision}
                    />
                  </span>
                  <span className="sheet-kpi-meta">
                    <LocalBannerCountdown
                      startsAtIso={primaryFreeSqBanner.startsAt.toISOString()}
                      startsAtPrecision={primaryFreeSqBanner.startsAtPrecision}
                      asOfIso={data.asOf.toISOString()}
                      liveOnly={Boolean(
                        data.liveFreeSqBanner && !data.nextFutureFreeSqBanner,
                      )}
                    />
                  </span>
                </div>

                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">
                    <Image
                      src="/icons/saint-quartz.png"
                      alt=""
                      width={16}
                      height={16}
                      className="sheet-resource-icon"
                    />
                    Est. F2P Saint Quartz
                  </span>
                  <span className="sheet-kpi-value">
                    {data.estimatedSq.toLocaleString("en-NZ")} SQ
                  </span>
                  <span className="sheet-kpi-meta">
                    {formatMultiSingleBreakdown(
                      Math.floor(data.estimatedSq / 30),
                      Math.floor((data.estimatedSq % 30) / 3),
                    )}
                  </span>
                </div>

                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">
                    <Image
                      src="/icons/summon-ticket.png"
                      alt=""
                      width={16}
                      height={16}
                      className="sheet-resource-icon"
                    />
                    Est. Summon Tickets
                  </span>
                  <span className="sheet-kpi-value">
                    {data.estimatedTickets.toLocaleString("en-NZ")}
                  </span>
                  <span className="sheet-kpi-meta">
                    {formatMultiSingleBreakdown(
                      Math.floor(data.estimatedTickets / 10),
                      data.estimatedTickets % 10,
                    )}
                  </span>
                </div>

                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">Est. Pulls &amp; Pity</span>
                  <span className="sheet-kpi-value">
                    {pullBudget.total.toLocaleString("en-NZ")}
                    <span
                      className="sheet-pill"
                      data-tone={
                        remainingPullsForPity === 0 ? "positive" : undefined
                      }
                    >
                      {remainingPullsForPity === 0
                        ? "Pity ready"
                        : `${remainingPullsForPity.toLocaleString("en-NZ")} ${remainingPullsForPity === 1 ? "pull" : "pulls"} short`}
                    </span>
                  </span>
                  <span className="sheet-kpi-meta">
                    {formatMultiSingleBreakdown(
                      pullBudget.multis,
                      pullBudget.singles,
                    )}
                  </span>
                </div>
              </div>

              <div className="sheet-cta-bar">
                <p className="sheet-cta-note">
                  {data.nextFutureFreeSqBanner && data.savingsTargetDay
                    ? `Based on F2P Saint Quartz and Summon Tickets from today until ${data.savingsTargetDay} (${data.nextFutureFreeSqBanner.name}).`
                    : `Track your Saint Quartz and Summon Tickets on the full two-year schedule.`}
                </p>
                <div className="sheet-cta-actions">
                  <Link className="sheet-btn-primary" href={pityCalculatorHref}>
                    Check NP1–NP6 odds →
                  </Link>
                  <Link className="sheet-btn-secondary" href="/">
                    Plan on timeline →
                  </Link>
                </div>
              </div>
            </>
          ) : data.upcomingBanners.length > 0 ? (
            <div className="sheet-callout" data-tone="warning">
              <p>
                Only Paid SQ banners (Lucky Bag / Destiny Order) are scheduled
                for {data.servant.name} in the next two years.
              </p>
              <Link className="sheet-btn-secondary" href="/">
                Plan on timeline →
              </Link>
            </div>
          ) : null}

          {bannerRows.length > 0 ? (
            <ServantBannerList banners={bannerRows} />
          ) : (
            <div className="sheet-callout">
              <p>
                No upcoming NA banners are scheduled for {data.servant.name} in
                the next two years.
              </p>
              <Link className="sheet-btn-secondary" href="/">
                Open timeline →
              </Link>
            </div>
          )}
        </article>
      </div>
    </main>
  );
}
