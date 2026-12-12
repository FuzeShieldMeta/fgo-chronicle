import {
  loadServantPageData,
  formatMonthYearUtc,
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
  formatCalendarDay,
  formatScheduleDayRange,
} from "~/app/timeline/_lib/schedule-date";
import {
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import { bannerFormatMeta } from "~/shared/banner-format";
import { atlasAcademyServantUrl } from "~/shared/featured-servants";
import {
  parseServantSlugId,
  servantPath,
  servantSlug,
} from "~/shared/servant-slug";

export const revalidate = 3600;

function formatBannerRowStatus(
  live: boolean,
  status: "OFFICIAL" | "CURATED" | "PROJECTED",
): { statusLabel: string; statusTone?: "live" | "positive" } {
  if (live) return { statusLabel: "Live", statusTone: "live" };
  if (status === "OFFICIAL") {
    return { statusLabel: "Official", statusTone: "positive" };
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

  const { servant } = data;
  const { nextStandardBanner, isLiveNow } = servant;
  const canonical = servantPath(servant.id, servant.name);
  const title = `${servant.name} — FGO NA Banners & SQ Forecast`;

  let description = `Upcoming FGO Global (NA) banners for ${servant.name} (${servant.rarity ?? "?"}★ ${servant.className}), with dates and estimated free Saint Quartz you can save beforehand.`;
  if (nextStandardBanner && isLiveNow) {
    description = `${servant.name} is live on FGO NA now (${formatScheduleDayRange(nextStandardBanner, "UTC")}).`;
  } else if (nextStandardBanner) {
    description = `Next standard NA banner: ${formatMonthYearUtc(nextStandardBanner.startsAt)} · Est. ${data.estimatedSq.toLocaleString("en-NZ")} SQ & ${data.estimatedTickets.toLocaleString("en-NZ")} Summon Tickets before launch.`;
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
  const { nextStandardBanner, isLiveNow, rarity } = data.servant;
  const remaining = Math.max(0, summonPityThreshold - data.pulls);
  const bannerRows: ServantBannerRow[] = data.servant.pickups.map((banner) => ({
    id: banner.id,
    name: banner.name,
    startsAtIso: banner.startsAt.toISOString(),
    endsAtIso: banner.endsAt ? banner.endsAt.toISOString() : null,
    startsAtPrecision: banner.startsAtPrecision,
    endsAtPrecision: banner.endsAtPrecision,
    formatLabel: banner.paid ? bannerFormatMeta(banner.format).label : null,
    paid: banner.paid,
    ...formatBannerRowStatus(banner.startsAt <= data.asOf, banner.status),
  }));

  return (
    <main className="content-page">
      <ContentAppBar href="/servants" label="← All Servants" />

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
                label="Copy link"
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

          {nextStandardBanner ? (
            <>
              <div className="sheet-kpi-strip">
                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">Next standard banner</span>
                  <span className="sheet-kpi-value">
                    <LocalBannerDateRange
                      startsAtIso={nextStandardBanner.startsAt.toISOString()}
                      endsAtIso={
                        nextStandardBanner.endsAt
                          ? nextStandardBanner.endsAt.toISOString()
                          : null
                      }
                      startsAtPrecision={nextStandardBanner.startsAtPrecision}
                      endsAtPrecision={nextStandardBanner.endsAtPrecision}
                    />
                  </span>
                  <span className="sheet-kpi-meta">
                    <LocalBannerCountdown
                      startsAtIso={nextStandardBanner.startsAt.toISOString()}
                      startsAtPrecision={nextStandardBanner.startsAtPrecision}
                      asOfIso={data.asOf.toISOString()}
                      liveOnly={isLiveNow}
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
                    {pullCount(data.sqPulls)}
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
                    {pullCount(data.ticketPulls)}
                  </span>
                </div>

                <div className="sheet-kpi-cell">
                  <span className="sheet-kpi-label">
                    {rarity === 5 ? "Est. Pulls & Pity" : "Est. Pulls"}
                  </span>
                  <span className="sheet-kpi-value">
                    {data.pulls.toLocaleString("en-NZ")}
                    {rarity === 5 && (
                      <span
                        className="sheet-pill"
                        data-tone={remaining === 0 ? "positive" : undefined}
                      >
                        {remaining === 0
                          ? "Pity ready"
                          : `${pullCount(remaining)} short`}
                      </span>
                    )}
                  </span>
                  {rarity === 5 && data.pulls > 0 && (
                    <span className="sheet-kpi-meta">
                      {remaining === 0
                        ? "Guaranteed NP1"
                        : `~${(standardSsrOdds(data.pulls) * 100).toFixed(1)}% for NP1`}
                    </span>
                  )}
                </div>
              </div>

              <div className="sheet-cta-bar">
                <p className="sheet-cta-note">
                  {data.savingsTargetDay
                    ? `Based on F2P Saint Quartz and Summon Tickets from today until ${formatCalendarDay(data.savingsTargetDay)} (${nextStandardBanner.name}).`
                    : `Track your Saint Quartz and Summon Tickets on the full two-year schedule.`}
                </p>
                <div className="sheet-cta-actions">
                  {rarity === 5 && (
                    <Link
                      className="sheet-btn-primary"
                      href={`/pity-calculator?sq=${data.estimatedSq}&tickets=${data.estimatedTickets}`}
                    >
                      Check NP1–NP6 odds →
                    </Link>
                  )}
                  <Link className="sheet-btn-secondary" href="/">
                    Plan on timeline →
                  </Link>
                </div>
              </div>
            </>
          ) : data.servant.pickups.length > 0 ? (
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
