import { readFile } from "node:fs/promises";
import { darkPalette as colours } from "~/app/timeline/_lib/roadmap-export";
import { summonPityThreshold } from "~/app/timeline/_lib/summon-cost";
import { siteName } from "~/app/_lib/site";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { readServantPng } from "~/server/services/servant-image-storage";
import { parseServantSlugId, servantPath } from "~/shared/servant-slug";
import {
  loadServantPageData,
  formatMonthYearUtc,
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
    const png = await readServantPng(response);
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

function Tile({
  label,
  value,
  badge,
}: {
  label: string;
  value: string;
  badge?: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        padding: "24px",
        gap: 12,
      }}
    >
      <span
        style={{
          fontSize: 15,
          letterSpacing: 1.2,
          color: colours.secondaryText,
          fontWeight: 700,
        }}
      >
        {label}
      </span>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontWeight: 700,
          height: 40,
          fontSize: value.length > 18 ? 24 : 30,
        }}
      >
        {value && <span>{value}</span>}
        {badge && (
          <span
            style={{
              color: colours.positive,
              background: colours.positiveFill,
              fontSize: value ? 18 : 24,
              borderRadius: 24,
              padding: "5px 12px",
            }}
          >
            {badge}
          </span>
        )}
      </div>
    </div>
  );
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
  const { servant, pulls } = data;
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
  const date = next ? formatMonthYearUtc(next.startsAt) : "None scheduled";
  const border = "1px solid " + colours.borderL1;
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
          height: 84,
          padding: "0 48px",
          background: colours.appBarNavy,
          borderBottom: "2px solid " + colours.appBarGold,
          fontWeight: 700,
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            backgroundImage: `url(data:image/svg+xml;base64,${mark})`,
            backgroundSize: "36px 36px",
          }}
        />
        <span style={{ fontSize: 24, marginLeft: 14, flex: 1 }}>
          {siteName}
        </span>
        <span
          style={{
            fontSize: 14,
            letterSpacing: 1.12,
            color: colours.goldTagText,
          }}
        >
          FGO GLOBAL (NA) · 2-YEAR FORECAST
        </span>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flex: 1,
          margin: "36px 48px",
          padding: 36,
          border,
          borderRadius: 16,
          background: colours.surfaceL1,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
          <div
            style={{
              display: "flex",
              width: 184,
              height: 184,
              flexShrink: 0,
              border: "2px solid rgba(212, 169, 78, 0.75)",
              borderRadius: 12,
              overflow: "hidden",
              alignItems: "center",
              justifyContent: "center",
              background: colours.canvasBg,
              fontSize: 80,
              fontWeight: 700,
              color: colours.appBarGold,
            }}
          >
            {face ? (
              <div
                style={{
                  width: 180,
                  height: 180,
                  backgroundImage: `url(${face})`,
                  backgroundSize: "180px 180px",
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
                borderRadius: 24,
                background: colours.goldTagBg,
                color: colours.goldTagText,
                border: "1px solid rgba(212,169,78,0.35)",
                fontSize: 21,
                padding: "6px 16px",
                fontWeight: 700,
              }}
            >
              {Array.from({ length: rarity ?? 0 }, (_, index) => (
                <svg key={index} width="20" height="20" viewBox="0 0 20 20">
                  <path
                    fill={colours.appBarGold}
                    d="M10 0 13 6.5 20 7.5 15 12.5 16 20 10 16.5 4 20 5 12.5 0 7.5 7 6.5Z"
                  />
                </svg>
              ))}
              <span style={{ marginLeft: 10 }}>{servant.className}</span>
            </div>

            <div
              style={{
                fontSize: name.length > 22 ? 44 : 58,
                fontWeight: 700,
                lineHeight: 1.05,
              }}
            >
              {name}
            </div>
            <div
              style={{
                fontSize: 24,
                color: colours.secondaryText,
                width: "100%",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
                overflow: "hidden",
              }}
            >
              {standard?.name ??
                "No upcoming standard NA pickup in 2-year window"}
            </div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            background: colours.surfaceL2,
            border,
            borderRadius: 10,
            alignItems: "center",
          }}
        >
          <Tile
            label={
              !standard && first
                ? "NEXT PAID SQ BANNER"
                : "NEXT STANDARD BANNER"
            }
            value={
              isLiveNow ? "" : !standard && first ? `Paid SQ · ${date}` : date
            }
            badge={isLiveNow ? "Live now" : undefined}
          />
          <Tile
            label="UPCOMING PICKUPS"
            value={`${standardBanners.length} standard${paidBanners.length ? ` · ${paidBanners.length} paid` : ""}`}
          />
          <Tile
            label="EST. F2P PULLS"
            value={data.savingsTargetDay ? pullCount(pulls) : "—"}
            badge={
              rarity === 5 && pulls >= summonPityThreshold
                ? "Pity ready"
                : undefined
            }
          />
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          padding: "0 48px 24px",
          fontSize: 19,
          color: colours.secondaryText,
        }}
      >
        <span style={{ color: colours.brandLink }}>
          fgochronicle.com{servantPath(id, name)}
        </span>
        <span>Updated from JP 2-year schedule</span>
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
