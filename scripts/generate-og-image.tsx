/** @jsxRuntime automatic */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { siteName } from "~/app/_lib/site";
import {
  lightPalette as colours,
  rarityTagColours,
} from "~/app/timeline/_lib/export-palette";

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const PORTRAIT_SIZE = 72;
const SITE_HOST = "fgochronicle.com";
const OUTPUT_PATH = path.join(process.cwd(), "public", "og-image.png");

type ResourceKey = "quartz" | "fragments" | "tickets";

type ExampleBalance = {
  before: number;
  after: number;
  delta: number;
  quartzCredit?: number;
};

type ExampleGap = {
  primary: string;
  tail: string;
};

type ExamplePlanRow = {
  monthDay: string;
  year: string;
  countdown: string;
  servantName: string;
  rarity: number;
  className: string;
  bannerName: string;
  pullSummary: string;
  oddsLabel: string;
  isPity: boolean;
  portraitAsset: string;
  balances: Record<ResourceKey, ExampleBalance>;
  gapAfter?: ExampleGap;
};

const EXAMPLE_PLAN_SPAN = "Jan 2027 - May 2027";

const SUMMARY_COLUMNS: readonly {
  eyebrow: string;
  entries: readonly { key: ResourceKey; text: string }[];
}[] = [
  {
    eyebrow: "START · JAN 1, 2027",
    entries: [
      { key: "quartz", text: "390" },
      { key: "fragments", text: "210" },
      { key: "tickets", text: "40" },
    ],
  },
  {
    eyebrow: "TOTAL SPEND · 506 PULLS",
    entries: [
      { key: "quartz", text: "-990" },
      { key: "fragments", text: "-630" },
      { key: "tickets", text: "-100" },
    ],
  },
  {
    eyebrow: "AFTER FINAL · MAY 7, 2027",
    entries: [
      { key: "quartz", text: "0" },
      { key: "fragments", text: "0" },
      { key: "tickets", text: "0" },
    ],
  },
];

const EXAMPLE_ROWS: readonly ExamplePlanRow[] = [
  {
    monthDay: "Jan 1",
    year: "2027",
    countdown: "In 6d",
    servantName: "Richard I",
    rarity: 5,
    className: "Saber",
    bannerName: "New Year Campaign 2027: Richard I",
    pullSummary: "77 pulls (5m+20s)",
    oddsLabel: "~46.1% NP1",
    isPity: false,
    portraitAsset: "og-richard.png",
    balances: {
      quartz: { before: 390, after: 240, delta: -150 },
      fragments: { before: 210, after: 210, delta: 0 },
      tickets: { before: 40, after: 20, delta: -20 },
    },
    gapAfter: {
      primary: "+42d · +96 pulls",
      tail: "(+186 SQ · +126 fragments · +20 tickets)",
    },
  },
  {
    monthDay: "Feb 12",
    year: "2027",
    countdown: "In 48d",
    servantName: "Ono-no-Komachi",
    rarity: 5,
    className: "Caster",
    bannerName: "Valentine 2027: Ono no Komachi Kokensyou",
    pullSummary: "99 pulls (9m)",
    oddsLabel: "~54.9% NP1",
    isPity: false,
    portraitAsset: "og-ono-no-komachi.png",
    balances: {
      quartz: { before: 426, after: 186, delta: -240 },
      fragments: { before: 336, after: 126, delta: -210, quartzCredit: 30 },
      tickets: { before: 40, after: 40, delta: 0 },
    },
    gapAfter: {
      primary: "+84d · +211 pulls",
      tail: "(+414 SQ · +294 fragments · +40 tickets)",
    },
  },
  {
    monthDay: "May 7",
    year: "2027",
    countdown: "In 132d",
    servantName: "Lilith",
    rarity: 5,
    className: "Berserker",
    bannerName: "Trinity Metatronius: Lilith / King Ashoka",
    pullSummary: "330 pulls (22m+80s)",
    oddsLabel: "100% NP1 (Pity)",
    isPity: true,
    portraitAsset: "og-lilith.png",
    balances: {
      quartz: { before: 600, after: 0, delta: -600 },
      fragments: { before: 420, after: 0, delta: -420, quartzCredit: 60 },
      tickets: { before: 80, after: 0, delta: -80 },
    },
  },
];

type ResourceMeta = {
  key: ResourceKey;
  shortLabel: string;
  iconFile: string;
  color: string;
};

const RESOURCE_BY_KEY: Record<ResourceKey, ResourceMeta> = {
  quartz: {
    key: "quartz",
    shortLabel: "SQ",
    iconFile: "saint-quartz.png",
    color: colours.sqColor,
  },
  fragments: {
    key: "fragments",
    shortLabel: "Fragments",
    iconFile: "sq-fragment.png",
    color: colours.fragmentColor,
  },
  tickets: {
    key: "tickets",
    shortLabel: "Tickets",
    iconFile: "summon-ticket.png",
    color: colours.ticketColor,
  },
};

const RESOURCE_META: readonly ResourceMeta[] = [
  RESOURCE_BY_KEY.quartz,
  RESOURCE_BY_KEY.fragments,
  RESOURCE_BY_KEY.tickets,
];

async function readPngDataUri(filePath: string, size: number) {
  const raw = await readFile(filePath);
  const buffer = await sharp(raw)
    .resize(size, size, { fit: "cover", kernel: "lanczos3" })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

function fmt(value: number) {
  return value.toLocaleString("en-NZ");
}

function ArrowGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" style={{ flexShrink: 0 }}>
      <path
        d="M1 5H8.5M6 2.5L8.5 5L6 7.5"
        stroke={colours.secondaryText}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

function StarGlyph({ color }: { color: string }) {
  return (
    <svg width="11" height="11" viewBox="0 0 20 20" style={{ flexShrink: 0 }}>
      <path
        fill={color}
        d="M10 0 13 6.5 20 7.5 15 12.5 16 20 10 16.5 4 20 5 12.5 0 7.5 7 6.5Z"
      />
    </svg>
  );
}

async function generateOgImage() {
  const root = process.cwd();
  const [regular, bold, markBase64, icons, portraits] = await Promise.all([
    readFile(path.join(root, "src/app/_fonts/roboto-400.ttf")),
    readFile(path.join(root, "src/app/_fonts/roboto-700.ttf")),
    readFile(path.join(root, "public/chronicle-mark.svg"), "base64"),
    Promise.all(
      RESOURCE_META.map(async (res) => [
        res.key,
        await readPngDataUri(path.join(root, "public/icons", res.iconFile), 36),
      ]),
    ).then(
      (entries) => Object.fromEntries(entries) as Record<ResourceKey, string>,
    ),
    Promise.all(
      EXAMPLE_ROWS.map(async (row) => ({
        row,
        portraitUri: await readPngDataUri(
          path.join(root, "scripts/assets", row.portraitAsset),
          PORTRAIT_SIZE * 2,
        ),
      })),
    ),
  ]);

  const response = new ImageResponse(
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
          height: 62,
          padding: "0 32px",
          background: colours.appBarNavy,
          borderBottom: `3px solid ${colours.appBarGold}`,
          color: "#ffffff",
        }}
      >
        <div
          style={{
            width: 32,
            height: 32,
            backgroundImage: `url(data:image/svg+xml;base64,${markBase64})`,
            backgroundSize: "32px 32px",
          }}
        />
        <span
          style={{
            fontSize: 23,
            fontWeight: 700,
            marginLeft: 12,
            flex: 1,
          }}
        >
          {siteName}
        </span>
        <span style={{ fontSize: 16, fontWeight: 400, color: "#cbd5e1" }}>
          Global schedule &amp; summon planner
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          alignItems: "stretch",
          padding: "20px 28px",
          gap: 24,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            width: 256,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: 44,
              height: 3,
              marginBottom: 14,
              borderRadius: 2,
              background: colours.appBarGold,
            }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 33,
              fontWeight: 700,
              lineHeight: 1.15,
              color: colours.primaryText,
            }}
          >
            <span style={{ whiteSpace: "nowrap" }}>FGO NA</span>
            <span style={{ whiteSpace: "nowrap" }}>Summon Planner</span>
          </div>
          <div
            style={{
              marginTop: 14,
              fontSize: 17.5,
              fontWeight: 400,
              lineHeight: 1.48,
              color: colours.secondaryText,
            }}
          >
            Plan your summons two years ahead and see what SQ and tickets
            you&apos;ll have saved for each banner.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minWidth: 0,
            background: colours.surfaceL1,
            border: `1px solid ${colours.borderL1}`,
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              background: colours.surfaceL2,
              borderBottom: `1px solid ${colours.divider}`,
            }}
          >
            {SUMMARY_COLUMNS.map((col, colIdx) => (
              <div
                key={col.eyebrow}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  padding: "10px 18px",
                  gap: 5,
                  borderLeft:
                    colIdx > 0 ? `1px solid ${colours.divider}` : "none",
                }}
              >
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    letterSpacing: 0.5,
                    color: colours.secondaryText,
                    whiteSpace: "nowrap",
                  }}
                >
                  {col.eyebrow}
                </span>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  {col.entries.map((entry) => {
                    const meta = RESOURCE_BY_KEY[entry.key];
                    return (
                      <div
                        key={entry.key}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <div
                          style={{
                            width: 15,
                            height: 15,
                            backgroundImage: `url(${icons[entry.key]})`,
                            backgroundSize: "15px 15px",
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontSize: 15,
                            fontWeight: 700,
                            color: meta.color,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {entry.text}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 20px 8px",
              borderBottom: `1px solid ${colours.divider}`,
            }}
          >
            <span
              style={{
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: 0.7,
                color: colours.secondaryText,
              }}
            >
              PLANNED SUMMONS ({EXAMPLE_ROWS.length})
            </span>
            <span
              style={{
                fontSize: 13,
                fontWeight: 400,
                color: colours.secondaryText,
              }}
            >
              {EXAMPLE_PLAN_SPAN}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              justifyContent: "space-between",
              padding: "2px 20px 4px",
            }}
          >
            {portraits.map(({ row, portraitUri }, index) => {
              const isFirst = index === 0;
              const isLast = index === portraits.length - 1;
              const rarityStyle = rarityTagColours(row.rarity, colours);

              return (
                <div
                  key={row.servantName}
                  style={{ display: "flex", flexDirection: "column" }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "stretch",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-end",
                        width: 72,
                        flexShrink: 0,
                        paddingTop: 15,
                        paddingRight: 10,
                        paddingBottom: 14,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 16.5,
                          fontWeight: 700,
                          lineHeight: 1.15,
                          color: colours.primaryText,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {row.monthDay}
                      </span>
                      <span
                        style={{
                          marginTop: 3,
                          fontSize: 13.5,
                          fontWeight: 400,
                          lineHeight: 1.2,
                          color: colours.secondaryText,
                        }}
                      >
                        {row.year}
                      </span>
                      <span
                        style={{
                          marginTop: 2,
                          fontSize: 12.5,
                          fontWeight: 400,
                          lineHeight: 1.2,
                          color: colours.secondaryText,
                        }}
                      >
                        {row.countdown}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        position: "relative",
                        width: 17,
                        flexShrink: 0,
                        justifyContent: "center",
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",
                          top: isFirst ? 24 : 0,
                          bottom: isLast ? 14 : 0,
                          left: 7,
                          width: 3,
                          background: colours.summonRail,
                        }}
                      />
                      <div
                        style={{
                          position: "relative",
                          width: 14,
                          height: 14,
                          marginTop: 17,
                          borderRadius: 999,
                          background: colours.summonRail,
                          border: `2.5px solid ${colours.surfaceL1}`,
                        }}
                      />
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flex: 1,
                        minWidth: 0,
                        alignItems: "center",
                        padding: "13px 0 13px 12px",
                        borderBottom: isLast
                          ? "none"
                          : `1px solid ${colours.divider}`,
                      }}
                    >
                      <div
                        style={{
                          width: PORTRAIT_SIZE,
                          height: PORTRAIT_SIZE,
                          borderRadius: 6,
                          flexShrink: 0,
                          backgroundImage: `url(${portraitUri})`,
                          backgroundSize: `${PORTRAIT_SIZE}px ${PORTRAIT_SIZE}px`,
                        }}
                      />

                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "center",
                          flex: 1,
                          minWidth: 0,
                          paddingLeft: 13,
                          paddingRight: 12,
                          gap: 5,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 7,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 18.5,
                              fontWeight: 700,
                              lineHeight: 1.15,
                              color: colours.servantNavy,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {row.servantName}
                          </span>
                          <span
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 3,
                              padding: "2px 6px",
                              borderRadius: 4,
                              background: rarityStyle.bg,
                              color: rarityStyle.fg,
                              fontSize: 12.5,
                              fontWeight: 700,
                              lineHeight: 1.2,
                            }}
                          >
                            <StarGlyph color={rarityStyle.fg} />
                            <span>{row.rarity}</span>
                          </span>
                          <span
                            style={{
                              fontSize: 14.5,
                              fontWeight: 400,
                              color: colours.secondaryText,
                            }}
                          >
                            {row.className}
                          </span>
                        </div>

                        <div
                          style={{
                            fontSize: 14.5,
                            fontWeight: 400,
                            lineHeight: 1.2,
                            color: colours.secondaryText,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {row.bannerName}
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 15,
                              fontWeight: 700,
                              color: colours.primaryText,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {row.pullSummary}
                          </span>
                          <span
                            style={{
                              display: "flex",
                              alignItems: "center",
                              padding: "2px 8px",
                              borderRadius: 4,
                              background: row.isPity
                                ? colours.positiveFill
                                : colours.neutralTagBg,
                              color: row.isPity
                                ? colours.positive
                                : colours.neutralTagText,
                              fontSize: 13,
                              fontWeight: 700,
                              lineHeight: 1.2,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {row.oddsLabel}
                          </span>
                        </div>
                      </div>

                      <div
                        style={{
                          width: 1,
                          alignSelf: "stretch",
                          background: colours.divider,
                          flexShrink: 0,
                        }}
                      />

                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "center",
                          width: 266,
                          flexShrink: 0,
                          paddingLeft: 13,
                          gap: 6,
                        }}
                      >
                        {RESOURCE_META.map((res) => {
                          const balance = row.balances[res.key];
                          const isChanged = balance.delta !== 0;
                          return (
                            <div
                              key={res.key}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                fontSize: 13.5,
                                lineHeight: 1.2,
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                }}
                              >
                                <div
                                  style={{
                                    width: 15,
                                    height: 15,
                                    backgroundImage: `url(${icons[res.key]})`,
                                    backgroundSize: "15px 15px",
                                    flexShrink: 0,
                                  }}
                                />
                                <span
                                  style={{
                                    fontWeight: 400,
                                    color: res.color,
                                  }}
                                >
                                  {res.shortLabel}
                                </span>
                              </div>

                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 4,
                                }}
                              >
                                <span
                                  style={{
                                    fontWeight: 400,
                                    color: res.color,
                                  }}
                                >
                                  {fmt(balance.before)}
                                </span>
                                <ArrowGlyph />
                                <span
                                  style={{
                                    fontWeight: isChanged ? 700 : 400,
                                    color: res.color,
                                  }}
                                >
                                  {fmt(balance.after)}
                                </span>
                                {isChanged ? (
                                  balance.quartzCredit ? (
                                    <span
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        marginLeft: 2,
                                        fontSize: 12,
                                        fontWeight: 700,
                                        color: colours.secondaryText,
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      <span>({balance.delta} /</span>
                                      <span
                                        style={{
                                          marginLeft: 3,
                                          color: colours.sqColor,
                                        }}
                                      >
                                        +{balance.quartzCredit} SQ
                                      </span>
                                      <span>)</span>
                                    </span>
                                  ) : (
                                    <span
                                      style={{
                                        marginLeft: 2,
                                        fontSize: 12,
                                        fontWeight: 700,
                                        color: colours.secondaryText,
                                      }}
                                    >
                                      ({balance.delta})
                                    </span>
                                  )
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {row.gapAfter ? (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "stretch",
                        height: 36,
                      }}
                    >
                      <div style={{ width: 72, flexShrink: 0 }} />
                      <div
                        style={{
                          display: "flex",
                          position: "relative",
                          width: 17,
                          flexShrink: 0,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <div
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: 999,
                            background: colours.savingDot,
                          }}
                        />
                      </div>
                      <div
                        style={{
                          display: "flex",
                          flex: 1,
                          alignItems: "center",
                          gap: 8,
                          paddingLeft: 12,
                          borderBottom: `1px solid ${colours.divider}`,
                          lineHeight: 1.2,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 14.5,
                            fontWeight: 700,
                            color: colours.positive,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {row.gapAfter.primary}
                        </span>
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 400,
                            color: colours.secondaryText,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {row.gapAfter.tail}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 44,
          padding: "0 32px",
          background: colours.surfaceL1,
          borderTop: `1px solid ${colours.divider}`,
        }}
      >
        <span
          style={{
            fontSize: 16,
            fontWeight: 700,
            color: colours.brandLink,
          }}
        >
          {SITE_HOST}
        </span>
        <span
          style={{
            fontSize: 14,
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
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts: [
        { name: "Roboto", weight: 400, data: regular },
        { name: "Roboto", weight: 700, data: bold },
      ],
    },
  );

  const rawPng = Buffer.from(await response.arrayBuffer());
  const optimisedPng = await sharp(rawPng)
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(OUTPUT_PATH, optimisedPng);
  console.log(
    `Generated ${path.relative(root, OUTPUT_PATH)} (${OG_WIDTH}x${OG_HEIGHT}, ${optimisedPng.length.toLocaleString("en-NZ")} bytes)`,
  );
}

await generateOgImage();
