import type { MetadataRoute } from "next";

import { servantForecasts } from "./servants/servant-forecast";
import { siteUrl } from "~/app/_lib/site-url";
import { activeScheduleYears } from "~/app/timeline/_lib/schedule-date";
import { servantPath } from "~/shared/servant-slug";

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const activeYears = activeScheduleYears(now);

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: new URL("/", siteUrl).toString(),
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: new URL("/servants", siteUrl).toString(),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: new URL("/pity-calculator", siteUrl).toString(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: new URL("/methodology", siteUrl).toString(),
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: new URL("/privacy", siteUrl).toString(),
      changeFrequency: "monthly",
      priority: 0.4,
    },
    ...activeYears.map((year) => ({
      url: new URL(`/schedule/${year}`, siteUrl).toString(),
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
  ];

  const servants = await servantForecasts()
    .then((list) => list.filter((s) => s.nextAnyBanner))
    .catch((error: unknown) => {
      if (process.env.SKIP_ENV_VALIDATION === "1") return [];
      throw error;
    });

  return [
    ...staticRoutes,
    ...servants.map((servant) => ({
      url: new URL(servantPath(servant.id, servant.name), siteUrl).toString(),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
