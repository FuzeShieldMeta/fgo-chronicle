import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { siteName } from "~/app/_lib/site";
import { lightPalette as colours } from "~/app/timeline/_lib/roadmap-export";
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

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 86400;

async function portrait(url: string | null) {
  if (!url) return null;
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    const png = await readServantImageAsPng(response);
    return `data:image/png;base64,${png.toString("base64")}`;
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

function truncateBannerTitle(title: string, maxLength = 64) {
  const cleaned = title.replace(/[:：,;\-–—/\s]+$/u, "").trim();
  if (cleaned.length <= maxLength) return cleaned;
  const slice = cleaned.slice(0, maxLength);
  const boundary = slice.lastIndexOf(" ");
  const cut = boundary > maxLength * 0.6 ? slice.slice(0, boundary) : slice;
  return cut.replace(/[:：,;\-–—/\s]+$/u, "") + "…";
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
  const { servant, pulls, savingsTargetDay } = data;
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

  const pickupsPrimary =
    standardCount > 0
      ? `${standardCount} standard ${standardCount === 1 ? "pickup" : "pickups"}`
      : paidCount > 0
        ? "No standard pickups"
        : "No scheduled pickups";
  const pickupsSecondary =
    paidCount > 0
      ? `Appears in ${paidCount} Paid Quartz ${paidCount === 1 ? "pickup" : "pickups"}`
      : "Within the 2-year NA forecast window";

  const pullsEyebrow =
    standard && !isLiveNow
      ? `EST. F2P PULLS BY ${dateLabel.toUpperCase()}`
      : "EST. F2P PULLS BY THEN";
  const pullsPrimary = savingsTargetDay ? pullCount(pulls) : "—";
  const pullsBadge =
    isFiveStar && standard && !isLiveNow && pulls > 0
      ? pulls >= summonPityThreshold
        ? "Pity ready"
        : `~${(standardSsrOdds(pulls) * 100).toFixed(1)}% NP1`
      : null;
  const pullsSecondary =
    !standard || isLiveNow
      ? isLiveNow
        ? "Banner is currently live on NA"
        : "No upcoming standard banner in 2-year window"
      : isFiveStar
        ? remaining === 0
          ? "Guaranteed NP1 from F2P SQ & Tickets"
          : `${remaining.toLocaleString("en-NZ")} pulls short of ${summonPityThreshold} pity · F2P SQ & Tickets`
        : "From today's F2P Saint Quartz & Tickets";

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
          margin: "32px 44px",
          padding: "32px 36px",
          border: cardBorder,
          borderRadius: 14,
          background: colours.surfaceL1,
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flex: 1,
              minWidth: 0,
              gap: 24,
              paddingRight: 24,
            }}
          >
            <div
              style={{
                display: "flex",
                width: 3,
                height: 176,
                background: colours.summonGold,
                borderRadius: 2,
                flexShrink: 0,
              }}
            />
            <div
              style={{
                display: "flex",
                width: 176,
                height: 176,
                flexShrink: 0,
                border: cardBorder,
                borderRadius: 10,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
                background: colours.surfaceL2,
                fontSize: 72,
                fontWeight: 700,
                color: colours.summonGold,
              }}
            >
              {face ? (
                <div
                  style={{
                    width: 174,
                    height: 174,
                    backgroundImage: `url(${face})`,
                    backgroundSize: "174px 174px",
                  }}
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
                  gap: 4,
                  borderRadius: 999,
                  background: colours.goldTagBg,
                  color: colours.goldTagText,
                  fontSize: 18,
                  padding: "6px 14px",
                  fontWeight: 700,
                }}
              >
                {Array.from({ length: rarity ?? 0 }, (_, index) => (
                  <svg key={index} width="17" height="17" viewBox="0 0 20 20">
                    <path
                      fill={colours.summonGold}
                      d="M10 0 13 6.5 20 7.5 15 12.5 16 20 10 16.5 4 20 5 12.5 0 7.5 7 6.5Z"
                    />
                  </svg>
                ))}
                <span style={{ marginLeft: 8 }}>{servant.className}</span>
              </div>
              <div
                style={{
                  fontSize: name.length > 20 ? 38 : 48,
                  fontWeight: 700,
                  lineHeight: 1.08,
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
              flexDirection: "column",
              justifyContent: "center",
              width: 420,
              flexShrink: 0,
              paddingLeft: 28,
              borderLeft: hairline,
              gap: 6,
            }}
          >
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: 0.84,
                color: rightEyebrowColor,
              }}
            >
              {rightEyebrow}
            </span>
            <span
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: colours.primaryText,
                lineHeight: 1.15,
              }}
            >
              {isLiveNow ? "Live now" : dateLabel}
            </span>
            <div
              style={{
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                fontSize: 18,
                fontWeight: 400,
                color: colours.secondaryText,
                lineHeight: 1.35,
                maxHeight: 50,
              }}
            >
              {nextTitle ?? "No upcoming NA pickup in 2-year window"}
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            height: 1,
            background: "#e2e8f0",
            margin: "24px 0",
          }}
        />

        <div
          style={{
            display: "flex",
            background: colours.surfaceL2,
            border: hairline,
            borderRadius: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "20px 24px",
              borderRight: hairline,
              gap: 6,
            }}
          >
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: 0.84,
                color: colours.secondaryText,
              }}
            >
              UPCOMING NA PICKUPS
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: 28,
                fontWeight: 700,
                color: colours.primaryText,
                lineHeight: 1.2,
              }}
            >
              {pickupsPrimary}
            </div>
            <span
              style={{
                fontSize: 17,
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
              padding: "20px 24px",
              gap: 6,
            }}
          >
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: 0.84,
                color: colours.secondaryText,
              }}
            >
              {pullsEyebrow}
            </span>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                fontSize: 28,
                fontWeight: 700,
                color: colours.primaryText,
                lineHeight: 1.2,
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
                    fontSize: 16,
                    fontWeight: 700,
                    borderRadius: 8,
                    padding: "4px 10px",
                  }}
                >
                  {pullsBadge}
                </span>
              )}
            </div>
            <span
              style={{
                fontSize: 17,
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
          fgochronicle.com{servantPath(id, name)}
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
          "public, max-age=3600, s-maxage=86400, must-revalidate",
      },
    },
  );
}
