import Link from "next/link";
import { buildBreadcrumbJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import { buildPageMetadata } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import { ContentAppBar } from "~/app/_components/content-app-bar";
import { serialiseScheduleTime } from "~/app/timeline/_lib/schedule-date";
import { ServantDirectoryClient } from "./_components/servant-directory-client";
import {
  servantStorageOrigin,
  servantThumbnailPublicPath,
} from "~/server/services/servant-storage-config.mjs";
import { servantForecasts } from "./servant-forecast";

export const revalidate = 86400;
export const metadata = buildPageMetadata({
  title: "FGO NA Upcoming Servant Banners & Dates",
  description:
    "Look up any Servant's next FGO NA banner by name, class, or rarity. Filter live pickups, standard rate-ups, and paid SQ campaigns in one table.",
  path: "/servants",
});

export default async function ServantDirectoryPage() {
  const servants = await servantForecasts().catch((error: unknown) => {
    if (process.env.SKIP_ENV_VALIDATION === "1") return [];
    throw error;
  });

  const origin = servantStorageOrigin(process.env.IMAGE_STORAGE_URL);
  const thumbnailBase = origin ? origin + servantThumbnailPublicPath : "";
  const names = new Map<string | null, number>();
  const rows = servants.map((s) => {
    const next = s.nextStandardBanner ?? s.nextAnyBanner;
    const title = next?.name ?? null;
    if (!names.has(title)) names.set(title, names.size);
    return [
      s.id,
      s.name,
      s.className,
      s.rarity,
      s.thumbnailUrl?.replace(thumbnailBase, "") ?? null,
      next
        ? serialiseScheduleTime(next.startsAt, next.startsAtPrecision)
        : null,
      names.get(title)!,
      s.standardBanners.length,
      s.paidBanners.length,
      s.isLiveNow,
    ] as const;
  });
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
              ],
              siteUrl,
            ),
          ),
        }}
      />
      <ContentAppBar href="/pity-calculator" label="Pity calculator" />
      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <h1>FGO NA Upcoming Servant Banners</h1>
            </div>
            <div className="sheet-header-actions">
              <Link
                className="sheet-header-link"
                href={`/schedule/${new Date().getUTCFullYear()}`}
              >
                Schedule
              </Link>
              <Link className="sheet-header-link" href="/">
                Open planner
              </Link>
            </div>
          </header>
          <ServantDirectoryClient
            thumbnailBase={thumbnailBase}
            bannerNames={[...names.keys()]}
            servants={rows}
          />
        </article>
      </div>
    </main>
  );
}
