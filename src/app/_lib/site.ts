import type { Metadata } from "next";

export const siteName = "FGO Chronicle";
export function getFeaturedScheduleYear(now = new Date()): number {
  return now.getUTCMonth() >= 10
    ? now.getUTCFullYear() + 1
    : now.getUTCFullYear();
}
export const featuredScheduleYear = getFeaturedScheduleYear();
export const siteTitle = `FGO NA ${featuredScheduleYear} Banner Schedule & SQ Planner | FGO Chronicle`;
export const siteDescription = `Plan FGO NA rolls two years ahead. Track ${featuredScheduleYear} events, Saint Quartz and ticket income, GSSR campaigns, and pity odds for your target Servants.`;
export const siteThemeColorLight = "#1d3b66";
export const siteThemeColorDark = "#0f1722";

export const defaultOgImage = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "FGO Chronicle: two-year FGO Global summon planner preview",
} as const;

export function buildPageMetadata({
  title,
  description,
  path,
  ogImage = defaultOgImage,
}: {
  title: string;
  description: string;
  path: string;
  ogImage?: {
    url: string;
    width?: number;
    height?: number;
    alt?: string;
  } | null;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName,
      url: path,
      title,
      description,
      ...(ogImage && { images: [ogImage] }),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(ogImage && { images: [ogImage.url] }),
    },
  };
}
