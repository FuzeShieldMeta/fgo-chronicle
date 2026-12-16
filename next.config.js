/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";
import {
  servantThumbnailPublicPath,
  servantStorageOrigin,
} from "./src/server/services/servant-storage-config.mjs";

const storageOrigin = servantStorageOrigin(process.env.IMAGE_STORAGE_URL);
const isProduction = process.env.NODE_ENV === "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"} https://va.vercel-scripts.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://static.atlasacademy.io${storageOrigin ? ` ${storageOrigin}` : ""}`,
  "font-src 'self' data:",
  "connect-src 'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
];

/** @type {import("next").NextConfig} */
const config = {
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    "/servants/*/opengraph-image": [
      "./src/app/_fonts/roboto-*.ttf",
      "./public/chronicle-mark.svg",
    ],
  },
  experimental: {
    staticGenerationMaxConcurrency: 1,
    cpus: 1,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
    formats: ["image/webp"],
    minimumCacheTTL: 31536000,
    remotePatterns: [
      ...(storageOrigin
        ? [
            {
              protocol: /** @type {const} */ ("https"),
              hostname: new URL(storageOrigin).hostname,
              port: "",
              pathname: `${servantThumbnailPublicPath}/faces/**`,
              search: "",
            },
          ]
        : []),
      {
        protocol: "https",
        hostname: "static.atlasacademy.io",
        port: "",
        pathname: "/JP/Faces/f_*.png",
        search: "",
      },
      {
        protocol: "https",
        hostname: "static.atlasacademy.io",
        port: "",
        pathname: "/JP/Banner/**",
        search: "",
      },
      {
        protocol: "https",
        hostname: "static.atlasacademy.io",
        port: "",
        pathname: "/NA/Banner/**",
        search: "",
      },
      {
        protocol: "https",
        hostname: "static.atlasacademy.io",
        port: "",
        pathname: "/NA/Items/**",
        search: "",
      },
    ],
  },
};

export default config;
