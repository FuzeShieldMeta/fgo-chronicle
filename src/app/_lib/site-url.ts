import "server-only";

import { env } from "~/env";

const FALLBACK_SITE_URL = "https://fgochronicle.com";

export const siteUrl = new URL(env.SITE_URL ?? FALLBACK_SITE_URL);
