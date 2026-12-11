import type { MetadataRoute } from "next";

import { siteUrl } from "~/app/_lib/site";
import { db } from "~/server/db";
import { servantPath } from "~/shared/servant-slug";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const activeYears = [currentYear, currentYear + 1, currentYear + 2];

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: new URL("/", siteUrl).toString(),
      changeFrequency: "daily",
      priority: 1,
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
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
  ];

  try {
    const twoYearsOut = new Date(now.getTime() + 730 * 24 * 60 * 60 * 1000);
    const servants = await db.servant.findMany({
      where: {
        banners: {
          some: {
            banner: {
              hidden: false,
              startsAt: { gte: now, lte: twoYearsOut },
            },
          },
        },
      },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
    });

    return [
      ...staticRoutes,
      ...servants.map((servant) => ({
        url: new URL(servantPath(servant.id, servant.name), siteUrl).toString(),
        changeFrequency: "weekly" as const,
        priority: 0.7,
      })),
    ];
  } catch {
    return staticRoutes;
  }
}
