import "~/styles/globals.css";

import { type Metadata, type Viewport } from "next";
import localFont from "next/font/local";
import { Analytics } from "@vercel/analytics/next";

import { buildWebApplicationJsonLd, serialiseJsonLd } from "~/app/_lib/json-ld";
import {
  siteDescription,
  siteName,
  siteThemeColorDark,
  siteThemeColorLight,
  siteTitle,
  siteUrl,
} from "~/app/_lib/site";
import { appearanceBootstrap } from "~/app/_lib/appearance";
import { AppearanceProvider } from "~/app/_components/appearance-control";
import { TRPCReactProvider } from "~/trpc/react";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: siteThemeColorLight },
    { media: "(prefers-color-scheme: dark)", color: siteThemeColorDark },
  ],
};

export const metadata: Metadata = {
  applicationName: siteName,
  metadataBase: siteUrl,
  title: {
    default: siteTitle,
    template: `%s | ${siteName}`,
  },
  description: siteDescription,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName,
    title: siteTitle,
    description: siteDescription,
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "FGO Chronicle - 2-year FGO Global summon planner preview",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      {
        url: "/chronicle-mark.svg",
        type: "image/svg+xml",
        sizes: "any",
      },
      {
        url: "/icons/icon-192.png",
        type: "image/png",
        sizes: "192x192",
      },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
    shortcut: "/chronicle-mark.svg",
  },
};

const geist = localFont({
  src: "./_fonts/geist-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-geist-sans",
});

const roboto = localFont({
  src: "./_fonts/roboto-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-roboto",
});

const zodJitlessBootstrap =
  "(globalThis.__zod_globalConfig=globalThis.__zod_globalConfig||{}).jitless=true;";

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${roboto.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: zodJitlessBootstrap }} />
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serialiseJsonLd(
              buildWebApplicationJsonLd({
                name: siteName,
                url: siteUrl.toString(),
                description: siteDescription,
              }),
            ),
          }}
        />
      </head>
      <body>
        <AppearanceProvider>
          <TRPCReactProvider>{children}</TRPCReactProvider>
        </AppearanceProvider>
        <Analytics />
      </body>
    </html>
  );
}
