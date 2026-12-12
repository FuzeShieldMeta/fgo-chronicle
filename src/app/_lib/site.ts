import type { Metadata } from "next";

export const siteName = "FGO Chronicle";
export const siteTitle =
  "FGO Chronicle - FGO NA Banner Schedule & Pull Calculator";
export const siteDescription =
  "2-year FGO NA / Global banner schedule and summon pull calculator. Forecast Saint Quartz & Summon Tickets, budget rolls, and check 330-pull pity odds.";
export const siteThemeColorLight = "#1d3b66";
export const siteThemeColorDark = "#0f1722";

export const defaultOgImage = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: "FGO Chronicle – two-year FGO Global summon planner preview",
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
