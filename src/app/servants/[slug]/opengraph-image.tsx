import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { siteName } from "~/app/_lib/site";
import { siteUrl } from "~/app/_lib/site-url";
import {
  lightPalette as colours,
  rarityTagColours,
} from "~/app/timeline/_lib/export-palette";
import {
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import { readServantImageAsPng } from "~/server/services/servant-image-storage";
import { parseServantSlugId, servantPath } from "~/shared/servant-slug";
import {
  formatMonthYearUtc,
  fullBannerTitle,
  loadServantPageData,
  pullCount,
} from "../servant-forecast";

export const alt = "FGO Chronicle Servant banner schedule and SQ forecast";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 86400;

const PORTRAIT_SIZE = 180;

async function portrait(url: string | null) {
  if (!url) return null;
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    const png = await readServantImageAsPng(response);
    const crisp = await sharp(png)
      .resize(PORTRAIT_SIZE, PORTRAIT_SIZE, {
        fit: "cover",
        kernel: "lanczos3",
      })
      .sharpen({ sigma: 0.6 })
      .png()
      .toBuffer();
    return `data:image/png;base64,${crisp.toString("base64")}`;
  } catch {
    return null;
  }
}

async function loadAssets() {
  const [regular, bold, mark] = await Promise.all([
    readFile(process.cwd() + "/src/app/_fonts/roboto-400.ttf"),
    readFile(process.cwd() + "/src/app/_fonts/roboto-700.ttf"),
    readFile(process.cwd() + "/public/chronicle-mark.svg", "base64"),
  ]);
  return { regular, bold, mark };
}
let assets: ReturnType<typeof loadAssets> | undefined;

function truncateBannerTitle(title: string, maxLength = 110) {
  const cleaned = title.replace(/[:：,;\-–—~/\s]+$/u, "").trim();
  if (cleaned.length <= maxLength) return cleaned;
  const slice = cleaned.slice(0, maxLength);
  const boundary = slice.lastIndexOf(" ");
  const cut = boundary > maxLength * 0.6 ? slice.slice(0, boundary) : slice;
  return cut.replace(/[:：,;\-–—~/\s]+$/u, "") + "…";
}

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const id = parseServantSlugId((await params).slug);
  if (!id) notFound();
  const data = await loadServantPageData(id);
  if (!data) notFound();
  const { servant, pulls, estimatedSq, estimatedTickets, savingsTargetDay } =
    data;
  const {
    name,
    rarity,
    nextStandardBanner: standard,
    nextAnyBanner: first,
    standardBanners,
    paidBanners,
    isLiveNow,
  } = servant;
  const [face, { regular, bold, mark }] = await Promise.all([
    portrait(servant.thumbnailUrl),
    (assets ??= loadAssets()),
  ]);

  const next = standard ?? first;
  const dateLabel = next ? formatMonthYearUtc(next.startsAt) : "None scheduled";
  const rawNextTitle = fullBannerTitle(next);
  const nextTitle = rawNextTitle ? truncateBannerTitle(rawNextTitle) : null;
  const standardCount = standardBanners.length;
  const paidCount = paidBanners.length;
  const isFiveStar = rarity === 5;
  const rarityBadgeStyle = rarityTagColours(rarity, colours);
  const remaining = Math.max(0, summonPityThreshold - pulls);

  const rightEyebrow = isLiveNow
    ? "LIVE NOW"
    : standard
      ? "NEXT STANDARD BANNER"
      : first
        ? "NEXT PAID SQ BANNER"
        : "NEXT NA BANNER";
  const rightEyebrowColor = isLiveNow
    ? colours.positive
    : !standard && first
      ? colours.goldTagText
      : colours.secondaryText;
  const spineColor = isLiveNow
    ? colours.positive
    : standard
      ? colours.summonRail
      : first
        ? colours.summonGold
        : colours.borderL1;

  const pickupsPrimary =
    standardCount > 0
      ? `${standardCount} standard ${standardCount === 1 ? "pickup" : "pickups"}`
      : paidCount > 0
        ? "No standard pickups"
        : "No scheduled pickups";
  const pickupsSecondary =
    paidCount > 0
      ? `Also in ${paidCount} Paid SQ ${paidCount === 1 ? "banner" : "banners"}`
      : "In the next 2 years on NA";

  const pullsEyebrow =
    standard && !isLiveNow
      ? `EST. PULLS BY ${dateLabel.toUpperCase()}`
      : "EST. PULLS SAVED";
  const pullsPrimary = savingsTargetDay ? pullCount(pulls) : "-";
  const pullsBadge =
    isFiveStar && standard && !isLiveNow && pulls > 0
      ? pulls >= summonPityThreshold
        ? "Pity ready"
        : `~${(standardSsrOdds(pulls) * 100).toFixed(1)}% NP1`
      : null;
  const resourceSummary = `${estimatedSq.toLocaleString("en-NZ")} SQ · ${estimatedTickets.toLocaleString("en-NZ")} ${estimatedTickets === 1 ? "ticket" : "tickets"}`;
  const pullsSecondary =
    !standard || isLiveNow
      ? isLiveNow
        ? "Currently live on NA"
        : "No standard banner in the next 2 years"
      : isFiveStar
        ? remaining === 0
          ? `${resourceSummary} · Pity ready`
          : `${resourceSummary} · ${remaining.toLocaleString("en-NZ")} to pity`
        : `${resourceSummary} from upcoming NA rewards`;

  const hairline = "1px solid #e2e8f0";
  const cardBorder = "1px solid " + colours.borderL1;

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        background: colours.canvasBg,
        color: colours.primaryText,
        fontFamily: "Roboto",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: 76,
          padding: "0 44px",
          background: colours.appBarNavy,
          borderBottom: "2px solid " + colours.appBarGold,
          color: "#ffffff",
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            backgroundImage: `url(data:image/svg+xml;base64,${mark})`,
            backgroundSize: "34px 34px",
          }}
        />
        <span
          style={{ fontSize: 24, fontWeight: 700, marginLeft: 14, flex: 1 }}
        >
          {siteName}
        </span>
        <span style={{ fontSize: 18, fontWeight: 400, color: "#cbd5e1" }}>
          Global schedule &amp; summon planner
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          margin: "36px 44px",
          border: cardBorder,
          borderRadius: 6,
          overflow: "hidden",
          background: colours.surfaceL1,
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            flex: 1,
            padding: "28px 40px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flex: 1,
              minWidth: 0,
              gap: 28,
              paddingRight: 28,
            }}
          >
            <div
              style={{
                display: "flex",
                width: PORTRAIT_SIZE + 2,
                height: PORTRAIT_SIZE + 2,
                flexShrink: 0,
                border: cardBorder,
                borderRadius: 6,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
                background: colours.surfaceL2,
                fontSize: 76,
                fontWeight: 700,
                color: colours.summonGold,
              }}
            >
              {face ? (
                <img
                  src={face}
                  alt=""
                  width={PORTRAIT_SIZE}
                  height={PORTRAIT_SIZE}
                  style={{ display: "block" }}
                />
              ) : (
                name.charAt(0).toUpperCase()
              )}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                flex: 1,
                minWidth: 0,
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                {rarity !== null && rarity !== undefined ? (
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      borderRadius: 4,
                      background: rarityBadgeStyle.bg,
                      color: rarityBadgeStyle.fg,
                      fontSize: 19,
                      padding: "4px 10px",
                      fontWeight: 700,
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 20 20">
                      <path
                        fill={rarityBadgeStyle.fg}
                        d="M10 0 13 6.5 20 7.5 15 12.5 16 20 10 16.5 4 20 5 12.5 0 7.5 7 6.5Z"
                      />
                    </svg>
                    <span>{rarity}</span>
                  </span>
                ) : null}
                <span
                  style={{
                    fontSize: 23,
                    fontWeight: 400,
                    color: colours.secondaryText,
                  }}
                >
                  {servant.className}
                </span>
              </div>
              <div
                style={{
                  fontSize: name.length > 18 ? 42 : 56,
                  fontWeight: 700,
                  lineHeight: 1.06,
                  color: colours.primaryText,
                }}
              >
                {name}
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "stretch",
              width: 440,
              flexShrink: 0,
              gap: 18,
            }}
          >
            <div
              style={{
                display: "flex",
                position: "relative",
                width: 15,
                flexShrink: 0,
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 9,
                  bottom: 0,
                  left: 6,
                  width: 3,
                  background: spineColor,
                }}
              />
              <div
                style={{
                  position: "relative",
                  width: 13,
                  height: 13,
                  marginTop: 3,
                  borderRadius: 999,
                  background: spineColor,
                  border: "2px solid " + colours.surfaceL1,
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                flex: 1,
                minWidth: 0,
                gap: 8,
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: 0.9,
                  color: rightEyebrowColor,
                }}
              >
                {rightEyebrow}
              </span>
              <span
                style={{
                  fontSize: 40,
                  fontWeight: 700,
                  color: colours.primaryText,
                  lineHeight: 1.1,
                }}
              >
                {isLiveNow ? "Live now" : dateLabel}
              </span>
              <div
                style={{
                  display: "-webkit-box",
                  WebkitLineClamp: 3,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  fontSize: 21,
                  fontWeight: 400,
                  color: colours.secondaryText,
                  lineHeight: 1.35,
                  maxHeight: 86,
                }}
              >
                {nextTitle ?? "No upcoming NA banner in the next 2 years"}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            background: colours.surfaceL2,
            borderTop: hairline,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "30px 32px 30px 40px",
              borderRight: hairline,
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: 0.9,
                color: colours.secondaryText,
              }}
            >
              UPCOMING NA PICKUPS
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: 34,
                fontWeight: 700,
                color: colours.primaryText,
                lineHeight: 1.15,
              }}
            >
              {pickupsPrimary}
            </div>
            <span
              style={{
                fontSize: 19,
                fontWeight: 400,
                color: colours.secondaryText,
              }}
            >
              {pickupsSecondary}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "30px 40px 30px 32px",
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: 0.9,
                color: colours.secondaryText,
              }}
            >
              {pullsEyebrow}
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                fontSize: 34,
                fontWeight: 700,
                color: colours.primaryText,
                lineHeight: 1.15,
              }}
            >
              <span>{pullsPrimary}</span>
              {pullsBadge && (
                <span
                  style={{
                    color:
                      pulls >= summonPityThreshold
                        ? colours.positive
                        : colours.neutralTagText,
                    background:
                      pulls >= summonPityThreshold
                        ? colours.positiveFill
                        : colours.neutralTagBg,
                    fontSize: 18,
                    fontWeight: 700,
                    borderRadius: 4,
                    padding: "4px 12px",
                  }}
                >
                  {pullsBadge}
                </span>
              )}
            </div>
            <span
              style={{
                fontSize: 19,
                fontWeight: 400,
                color: colours.secondaryText,
              }}
            >
              {pullsSecondary}
            </span>
          </div>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 52,
          padding: "0 44px",
          background: colours.surfaceL1,
          borderTop: cardBorder,
        }}
      >
        <span
          style={{ fontSize: 17, fontWeight: 700, color: colours.brandLink }}
        >
          {siteUrl.host}
          {servantPath(id, name)}
        </span>
        <span
          style={{
            fontSize: 15,
            fontWeight: 400,
            color: colours.secondaryText,
          }}
        >
          Unofficial fan project · Not affiliated with TYPE-MOON, Aniplex, or
          Lasengle
        </span>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Roboto", weight: 400, data: regular },
        { name: "Roboto", weight: 700, data: bold },
      ],
      headers: {
        "Cache-Control":
          servant.thumbnailUrl && !face
            ? "public, max-age=60, s-maxage=120, must-revalidate"
            : "public, max-age=3600, s-maxage=86400, must-revalidate",
      },
    },
  );
}
