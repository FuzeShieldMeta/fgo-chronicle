import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

import { buildIncomeLedger } from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";
import {
  formatScheduleDayRange,
  scheduleStatusNames,
} from "~/app/timeline/_lib/schedule-date";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import { bannerRouter } from "~/server/api/routers/banner";
import { timelineRouter } from "~/server/api/routers/timeline";
import { db } from "~/server/db";
import { withServantThumbnail } from "~/server/services/servant-thumbnails";
import { bannerFormatMeta, isPaidBannerFormat } from "~/shared/banner-format";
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

async function loadServantPageData(servantId: number) {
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

  const upcomingBanners = banners.filter(
    (banner) =>
      banner.timing !== "PAST" &&
      banner.startsAt.getTime() <= twoYearsOut.getTime(),
  );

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
    servant: withServantThumbnail(servant),
    upcomingBanners,
    liveFreeSqBanner,
    nextFutureFreeSqBanner,
    savingsTargetDay,
    estimatedSq,
    estimatedTickets,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const id = parseServantSlugId(slug);
  if (!id) return { title: "Servant Not Found" };

  const servant = await getServantById(id);
  if (!servant) return { title: "Servant Not Found" };

  const canonical = servantPath(servant.id, servant.name);
  const title = `${servant.name} — FGO NA Banners & SQ Forecast`;
  const description = `Upcoming FGO Global (NA) banners for ${servant.name} (${servant.rarity ?? "?"}★ ${normaliseServantClassName(servant.className)}), with dates and estimated free Saint Quartz you can save beforehand.`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { url: canonical, title, description },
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "1rem",
            marginBottom: "1rem",
          }}
        >
          {data.servant.thumbnailUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={data.servant.thumbnailUrl}
              alt={data.servant.name}
              width={64}
              height={64}
              style={{ borderRadius: "6px" }}
            />
          )}
          <div>
            <h1 style={{ margin: 0 }}>{data.servant.name}</h1>
            <p style={{ margin: "0.25rem 0 0" }}>
              {data.servant.rarity ? `${data.servant.rarity}★ ` : ""}
              {classLabel} ·{" "}
              <a href={atlasUrl} target="_blank" rel="noopener noreferrer">
                Atlas Academy DB
              </a>
            </p>
          </div>
        </div>

        {data.upcomingBanners.length > 0 ? (
          <>
            {data.liveFreeSqBanner && (
              <p className="content-lead">
                <strong>{data.liveFreeSqBanner.name}</strong> is currently live
                on NA ({formatScheduleDayRange(data.liveFreeSqBanner, "UTC")}).
              </p>
            )}
            {data.nextFutureFreeSqBanner && data.savingsTargetDay ? (
              <p className="content-lead">
                Estimated F2P savings from today until{" "}
                <strong>{data.savingsTargetDay}</strong> (
                {data.nextFutureFreeSqBanner.name}):{" "}
                <strong>{data.estimatedSq.toLocaleString("en-NZ")} SQ</strong>{" "}
                and{" "}
                <strong>
                  {data.estimatedTickets.toLocaleString("en-NZ")} Summon Tickets
                </strong>
                . <Link href="/">Open the planner</Link> or check odds in the{" "}
                <Link href="/pity-calculator">pity calculator</Link>.
              </p>
            ) : !data.liveFreeSqBanner ? (
              <p className="content-lead">
                Only Paid SQ banners (Lucky Bag / Destiny Order) are scheduled
                for {data.servant.name} in the next two years.{" "}
                <Link href="/">Open the planner</Link>.
              </p>
            ) : null}

            <h2>Upcoming NA Summoning Banners (Next 2 Years)</h2>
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
                      Banner
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "0.5rem 0.75rem",
                        borderBottom: "1px solid var(--md-outline-variant)",
                      }}
                    >
                      Type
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
                  </tr>
                </thead>
                <tbody>
                  {data.upcomingBanners.map((banner) => (
                    <tr key={banner.id}>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatScheduleDayRange(banner, "UTC")}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                        }}
                      >
                        {banner.name}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {bannerFormatMeta(banner.format).label}
                      </td>
                      <td
                        style={{
                          padding: "0.5rem 0.75rem",
                          borderBottom: "1px solid var(--md-outline-variant)",
                        }}
                      >
                        {scheduleStatusNames[banner.status]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="content-lead">
            No upcoming NA banners are scheduled for {data.servant.name} in the
            next two years. <Link href="/">Open the timeline</Link>.
          </p>
        )}
      </article>
    </main>
  );
}
