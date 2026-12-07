import "~/styles/globals.css";

import { type Metadata, type Viewport } from "next";
import { Geist, Roboto } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";

import { siteUrl } from "~/app/_lib/site";
import { appearanceBootstrap } from "~/app/_lib/appearance";
import { AppearanceProvider } from "~/app/_components/appearance-control";
import { TRPCReactProvider } from "~/trpc/react";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  applicationName: "FGO Chronicle",
  metadataBase: siteUrl,
  title: {
    default: "FGO Chronicle - Global Banner Schedule & SQ Planner",
    template: "%s | FGO Chronicle",
  },
  description:
    "2-year Fate/Grand Order Global banner schedule, Saint Quartz and Summon Ticket forecast, summon budgeting, and 330-pull pity odds.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "FGO Chronicle",
    title: "FGO Chronicle - Global Banner Schedule & SQ Planner",
    description:
      "Track 2 years of FGO Global banners, forecast Saint Quartz and Summon Tickets, and plan for 330-pull pity.",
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
    ],
    shortcut: "/chronicle-mark.svg",
  },
};

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-roboto",
});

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
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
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
