import "server-only";

import { env } from "~/env";

const FALLBACK_SITE_URL = "https://fgochronicle.com";

export const siteUrl = new URL(env.SITE_URL ?? FALLBACK_SITE_URL);
export const siteName = "FGO Chronicle";
export const siteTitle =
  "FGO Chronicle - FGO NA Banner Schedule & Pull Calculator";
export const siteDescription =
  "2-year FGO NA / Global banner schedule and summon pull calculator. Forecast Saint Quartz & Summon Tickets, budget rolls, and check 330-pull pity odds.";
export const siteThemeColorLight = "#1d3b66";
export const siteThemeColorDark = "#0f1722";
