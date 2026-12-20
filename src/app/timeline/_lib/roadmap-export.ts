import {
  assertCanvasReadbackUnblocked,
  drawCoverImage,
  loadExportImage,
  resolveExportFontFamily,
  truncateCanvasText as truncateText,
} from "./canvas-export-utils";
import { formatCalendarDay } from "./schedule-date";
import { summonPityThreshold } from "./summon-cost";
import type { WishlistItem } from "./wishlist";

export type ResourceSnapshot = {
  quartz: number;
  tickets: number;
  fragments: number;
};

export type RoadmapExportItem = {
  day: string;
  targetName: string;
  targetRarity?: number | null;
  targetNextNp?: number;
  servantClass?: string;
  thumbnailUrl?: string | null;
  bannerName: string;
  totalPulls: number;
  multis: number;
  singles: number;
  np1OddsPercent: number;
  quartzSpent: number;
  quartzFromFragments?: number;
  ticketsSpent: number;
  fragmentsConverted: number;
  before?: ResourceSnapshot;
  after?: ResourceSnapshot;
  shortfallQuartz?: number;
  earliestAffordableDay?: string | null;
  reserveWarning?: { reservePulls: number; remainingPulls: number };
  status: "Pity ready" | "Shortfall" | "Odds";
};

export type RoadmapExportPayload = {
  theme: "dark" | "light";
  items: readonly RoadmapExportItem[];
  wishlist: readonly WishlistItem[];
  beforeFirst: ResourceSnapshot;
  beforeFirstDay?: string;
  expenses: ResourceSnapshot;
  totalPlannedPulls?: number;
  totalPlannedMultis: number;
  totalPlannedSingles: number;
  afterFinal: ResourceSnapshot;
  afterFinalDay?: string;
  generatedAtLabel?: string;
};

type ThemePalette = {
  appBarNavy: string;
  appBarGold: string;
  canvasBg: string;
  surfaceL1: string;
  borderL1: string;
  surfaceL2: string;
  divider: string;
  primaryText: string;
  secondaryText: string;
  summonRail: string;
  summonGold: string;
  positive: string;
  positiveFill: string;
  reserveWarning: string;
  shortfall: string;
  shortfallFill: string;
  neutralTagBg: string;
  neutralTagText: string;
  goldTagBg: string;
  goldTagText: string;
  blueTagBg: string;
  blueTagText: string;
  brandLink: string;
};

export const darkPalette: ThemePalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#0c1424",
  surfaceL1: "#111c30",
  borderL1: "#2a3f5f",
  surfaceL2: "#1a2942",
  divider: "#2a3f5f",
  primaryText: "#f1f5f9",
  secondaryText: "#94a3b8",
  summonRail: "#60a5fa",
  summonGold: "#d4a94e",
  positive: "#34d399",
  positiveFill: "rgba(52, 211, 153, 0.14)",
  reserveWarning: "#fbbf24",
  shortfall: "#f87171",
  shortfallFill: "rgba(248, 113, 113, 0.15)",
  neutralTagBg: "#203250",
  neutralTagText: "#cbd5e1",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#f3d284",
  blueTagBg: "#0e2538",
  blueTagText: "#38bdf8",
  brandLink: "#7dd3fc",
};

export const lightPalette: ThemePalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#f6f7f9",
  surfaceL1: "#ffffff",
  borderL1: "#cbd5e1",
  surfaceL2: "#f8fafd",
  divider: "#cbd5e1",
  primaryText: "#0f172a",
  secondaryText: "#475569",
  summonRail: "#1d3b66",
  summonGold: "#c49334",
  positive: "#166534",
  positiveFill: "rgba(22, 101, 52, 0.12)",
  reserveWarning: "#b45309",
  shortfall: "#b91c1c",
  shortfallFill: "rgba(185, 28, 28, 0.1)",
  neutralTagBg: "#e2e8f0",
  neutralTagText: "#334155",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#92400e",
  blueTagBg: "#f0f9ff",
  blueTagText: "#0369a1",
  brandLink: "#1d3b66",
};

export function rarityTagColours(
  rarity: number | null | undefined,
  palette: Pick<
    ThemePalette,
    | "goldTagBg"
    | "goldTagText"
    | "blueTagBg"
    | "blueTagText"
    | "neutralTagBg"
    | "neutralTagText"
  > = lightPalette,
): { bg: string; fg: string } {
  if (rarity === 5) {
    return { bg: palette.goldTagBg, fg: palette.goldTagText };
  }
  if (rarity === 4) {
    return { bg: palette.blueTagBg, fg: palette.blueTagText };
  }
  return { bg: palette.neutralTagBg, fg: palette.neutralTagText };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  filled: boolean,
  color: string,
) {
  const innerR = outerR * 0.44;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
}

function drawRightArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  cy: number,
  length: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x, cy);
  ctx.lineTo(x + length, cy);
  ctx.moveTo(x + length - 3, cy - 2.6);
  ctx.lineTo(x + length, cy);
  ctx.lineTo(x + length - 3, cy + 2.6);
  ctx.stroke();
  ctx.restore();
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  trackingPx: number,
) {
  if (trackingPx === 0) {
    ctx.fillText(text, x, y);
    return;
  }
  let cursor = x;
  for (const ch of text) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + trackingPx;
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      lines.push(truncateText(ctx, word, maxWidth));
      if (lines.length === maxLines) return lines;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    const consumedCount = lines.join(" ").split(/\s+/).filter(Boolean).length;
    const remainingWords = words.slice(consumedCount);
    const tail = remainingWords.length > 0 ? remainingWords.join(" ") : current;
    lines.push(truncateText(ctx, tail, maxWidth));
  }
  return lines.slice(0, maxLines);
}

function fmt(n: number) {
  return n.toLocaleString("en-NZ");
}

function formatPullVolume(multis: number, singles: number) {
  const parts: string[] = [];
  if (multis > 0) {
    parts.push(`${fmt(multis)} ${multis === 1 ? "multi" : "multis"}`);
  }
  if (singles > 0) {
    parts.push(`${fmt(singles)} ${singles === 1 ? "single" : "singles"}`);
  }
  return parts.length > 0 ? parts.join(" + ") : "0 pulls";
}

function formatMonthDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatYear(day: string) {
  const [y] = day.split("-");
  return y ?? "";
}

function formatMonthYear(day: string) {
  const [y, m] = day.split("-").map(Number);
  if (!y || !m) return day;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatPlanSpan(items: readonly RoadmapExportItem[]) {
  if (items.length === 0) return "";
  const first = formatMonthYear(items[0]!.day);
  const last = formatMonthYear(items[items.length - 1]!.day);
  return first === last ? first : `${first} – ${last}`;
}

function calendarDayDiff(fromDay: string, toDay: string) {
  const [fy, fm, fd] = fromDay.split("-").map(Number);
  const [ty, tm, td] = toDay.split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

function localDateFilename() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `fgo-chronicle-pull-plan-${y}-${m}-${d}.png`;
}

function drawSurface(
  ctx: CanvasRenderingContext2D,
  palette: ThemePalette,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 4,
) {
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.surfaceL1;
  ctx.fill();
  ctx.strokeStyle = palette.borderL1;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawInlineCurrencyRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  maxWidth: number,
  entries: { icon: HTMLImageElement | null; text: string; color: string }[],
  fontFamily: string,
) {
  let iconSize = 16;
  let iconGap = 5;
  let pairGap = 14;

  const measureTotal = (gap: number, iSize: number, iGap: number) =>
    entries.reduce((sum, entry, index) => {
      const iconW = entry.icon ? iSize + iGap : 0;
      const textW = ctx.measureText(entry.text).width;
      return sum + (index > 0 ? gap : 0) + iconW + textW;
    }, 0);

  ctx.save();
  if (measureTotal(pairGap, iconSize, iconGap) > maxWidth) {
    pairGap = 8;
  }
  if (measureTotal(pairGap, iconSize, iconGap) > maxWidth) {
    ctx.font = `600 12.5px ${fontFamily}`;
    iconSize = 14;
    iconGap = 4;
    pairGap = 7;
  }
  if (measureTotal(pairGap, iconSize, iconGap) > maxWidth) {
    ctx.font = `600 11px ${fontFamily}`;
    iconSize = 13;
    iconGap = 3;
    pairGap = 5;
  }

  let cursorX = x;
  ctx.textBaseline = "middle";
  entries.forEach((entry, index) => {
    if (index > 0) cursorX += pairGap;
    if (entry.icon) {
      ctx.drawImage(
        entry.icon,
        cursorX,
        Math.round(centerY - iconSize / 2),
        iconSize,
        iconSize,
      );
      cursorX += iconSize + iconGap;
    }
    ctx.fillStyle = entry.color;
    ctx.fillText(entry.text, cursorX, centerY);
    cursorX += ctx.measureText(entry.text).width;
  });
  ctx.restore();
}

function buildConnectorText(
  prev: RoadmapExportItem,
  next: RoadmapExportItem,
): { text: string; muted: boolean } {
  const days = calendarDayDiff(prev.day, next.day);
  const parts: string[] = [];
  if (days > 0) {
    parts.push(`+${fmt(days)} ${days === 1 ? "day" : "days"} saving`);
  }
  if (prev.after && next.before) {
    const netSq = next.before.quartz - prev.after.quartz;
    const netTickets = next.before.tickets - prev.after.tickets;
    const netFragments = next.before.fragments - prev.after.fragments;
    if (netSq > 0) parts.push(`+${fmt(netSq)} SQ`);
    if (netTickets > 0) {
      parts.push(
        `+${fmt(netTickets)} ${netTickets === 1 ? "Ticket" : "Tickets"}`,
      );
    }
    if (netFragments > 0) {
      parts.push(
        `+${fmt(netFragments)} ${netFragments === 1 ? "Fragment" : "Fragments"}`,
      );
    }
  }
  if (parts.length === 0) {
    return { text: "Same day", muted: true };
  }
  return { text: parts.join(" · "), muted: false };
}

function buildWarningStrip(item: RoadmapExportItem): {
  kind: "shortfall" | "reserve";
  text: string;
} | null {
  if (item.status === "Shortfall") {
    const base =
      item.shortfallQuartz && item.shortfallQuartz > 0
        ? `Short by ${fmt(item.shortfallQuartz)} SQ`
        : "Shortfall on planned spend";
    const earliest = item.earliestAffordableDay
      ? ` · Earliest affordable: ${formatCalendarDay(item.earliestAffordableDay)}`
      : "";
    return { kind: "shortfall", text: `${base}${earliest}` };
  }
  if (item.reserveWarning) {
    const { reservePulls, remainingPulls } = item.reserveWarning;
    return {
      kind: "reserve",
      text: `Below ${fmt(reservePulls)}-pull reserve (${fmt(remainingPulls)} ${remainingPulls === 1 ? "pull" : "pulls"} left)`,
    };
  }
  return null;
}

export async function exportPullRoadmapPng(payload: RoadmapExportPayload) {
  const {
    theme,
    items,
    wishlist,
    beforeFirst,
    beforeFirstDay,
    expenses,
    totalPlannedPulls,
    totalPlannedMultis,
    totalPlannedSingles,
    afterFinal,
    afterFinalDay,
    generatedAtLabel,
  } = payload;

  const palette = theme === "light" ? lightPalette : darkPalette;
  assertCanvasReadbackUnblocked();
  const fontFamily = await resolveExportFontFamily();

  // 1.1 Canvas Dimensions & Outer Structure
  const width = 920;
  const padX = 24;
  const padY = 20;
  const innerW = width - padX * 2; // 872px
  const headerHeight = 56;
  const summaryHeight = 64;
  const footerHeight = 40;

  // 3.2 Swiss Grid Column Geometry (96px  72px  1fr  224px, gap: 14px)
  const gridGap = 14;
  const colDateW = 96;
  const colPortraitW = 72;
  const colLedgerW = 224;
  const colSummaryW =
    innerW - colDateW - colPortraitW - colLedgerW - gridGap * 3; // 438px

  const colDateX = padX;
  const railBorderX = colDateX + colDateW - 2; // 2px right border of Date Rail
  const colPortraitX = colDateX + colDateW + gridGap;
  const colSummaryX = colPortraitX + colPortraitW + gridGap;
  const colLedgerX = colSummaryX + colSummaryW + gridGap;

  const [logoImg, sqIcon, ticketIcon, fragmentIcon, ...portraits] =
    await Promise.all([
      loadExportImage("/chronicle-mark.svg"),
      loadExportImage("/icons/saint-quartz.png"),
      loadExportImage("/icons/summon-ticket.png"),
      loadExportImage("/icons/sq-fragment.png"),
      ...items.map((item) =>
        item.thumbnailUrl
          ? loadExportImage(item.thumbnailUrl)
          : Promise.resolve(null),
      ),
    ]);

  // Measure wrapped banner and wishlist titles upfront so height auto-fits strictly
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");

  const bannerLinesByItem = items.map((item) => {
    if (!measureCtx) return [item.bannerName];
    measureCtx.font = `400 13px ${fontFamily}`;
    return wrapLines(measureCtx, item.bannerName, colSummaryW, 2);
  });

  const warningsByItem = items.map((item) => buildWarningStrip(item));

  const rowHeights = items.map((_, idx) => {
    const lineCount = bannerLinesByItem[idx]?.length ?? 1;
    const warning = warningsByItem[idx];
    // Col 3 content: Line 1 (20) + gap (3) + Line 2 (lineCount * 17) + gap (5) + Line 3 (20) + optional warning (6 + 24)
    const summaryContentH =
      20 + 3 + lineCount * 17 + 5 + 20 + (warning ? 30 : 0);
    // Minimum content height matches 66px ledger / 64px portrait
    const contentH = Math.max(66, summaryContentH);
    return contentH + 28; // 14px top + 14px bottom padding
  });

  const connectorHeight = 34;
  const sessionsHeaderHeight = 24;
  const sessionsBlockHeight =
    items.length > 0
      ? sessionsHeaderHeight +
        rowHeights.reduce((sum, h) => sum + h, 0) +
        Math.max(0, items.length - 1) * connectorHeight
      : 0;

  // Wishlist layout measurement
  const wishlistCols = wishlist.length >= 2 ? 2 : 1;
  const wishlistGap = 12;
  const wishlistHalfW = (innerW - wishlistGap) / 2;
  const wishlistRows =
    wishlist.length > 0 ? Math.ceil(wishlist.length / wishlistCols) : 0;

  const wishlistCardWidthForIndex = (idx: number) => {
    if (wishlistCols === 1) return innerW;
    // Span the final odd card full-width so the bottom-right corner stays balanced.
    if (wishlist.length % 2 === 1 && idx === wishlist.length - 1) {
      return innerW;
    }
    return wishlistHalfW;
  };

  const wishlistLinesByItem = wishlist.map((item, idx) => {
    if (!measureCtx) return [item.name];
    const cardW = wishlistCardWidthForIndex(idx);
    measureCtx.font = `600 11px ${fontFamily}`;
    const tagLabel = item.tier === "MUST_PULL" ? "Must-Pull" : "Maybe";
    const tagW = Math.ceil(measureCtx.measureText(tagLabel).width + 26);
    measureCtx.font = `400 12px ${fontFamily}`;
    const dateW = Math.ceil(
      measureCtx.measureText(formatCalendarDay(item.startsAtIso.slice(0, 10)))
        .width,
    );
    const titleMaxW = Math.max(80, cardW - 24 - tagW - dateW - 20);
    measureCtx.font = `500 13px ${fontFamily}`;
    return wrapLines(measureCtx, item.name, titleMaxW, 2);
  });

  const wishlistRowHeights: number[] = [];
  for (let r = 0; r < wishlistRows; r += 1) {
    const leftLines = wishlistLinesByItem[r * wishlistCols]?.length ?? 1;
    const rightLines =
      wishlistCols === 2
        ? (wishlistLinesByItem[r * wishlistCols + 1]?.length ?? 1)
        : 1;
    const maxLines = Math.max(leftLines, rightLines);
    wishlistRowHeights.push(maxLines > 1 ? 56 : 44);
  }

  const wishlistBlockHeight =
    wishlistRows > 0
      ? 24 +
        wishlistRowHeights.reduce((sum, h) => sum + h, 0) +
        Math.max(0, wishlistRows - 1) * wishlistGap
      : 0;

  // Strictly auto-fit height (no artificial min-height)
  const height =
    headerHeight +
    padY +
    summaryHeight +
    (sessionsBlockHeight > 0 ? padY + sessionsBlockHeight : 0) +
    (wishlistBlockHeight > 0 ? padY + wishlistBlockHeight : 0) +
    padY +
    footerHeight;

  const canvas = document.createElement("canvas");
  canvas.style.fontVariantNumeric = "tabular-nums";
  const dpr = 2;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable");
  }
  ctx.scale(dpr, dpr);

  // Canvas background
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, width, height);

  // ============================================================================
  // 1.2 Top App Bar (Height: 56px, border-radius: 0px)
  // ============================================================================
  ctx.fillStyle = palette.appBarNavy;
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.fillStyle = palette.appBarGold;
  ctx.fillRect(0, headerHeight - 2, width, 2);

  const appBarMidY = (headerHeight - 2) / 2;
  const logoSize = 32;
  const logoY = Math.round(appBarMidY - logoSize / 2);
  if (logoImg) {
    ctx.drawImage(logoImg, padX, logoY, logoSize, logoSize);
  }

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 20px ${fontFamily}`;
  ctx.fillText("FGO Chronicle", padX + logoSize + 10, appBarMidY);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = `400 13px ${fontFamily}`;
  ctx.textAlign = "right";
  ctx.fillText(
    generatedAtLabel
      ? `Global schedule & summon planner · ${generatedAtLabel}`
      : "Global schedule & summon planner",
    width - padX,
    appBarMidY,
  );
  ctx.restore();

  // ============================================================================
  // 2. Single-Baseline Forecast Summary Strip
  // ============================================================================
  let cursorY = headerHeight + padY;
  drawSurface(ctx, palette, padX, cursorY, innerW, summaryHeight, 4);

  const summaryColW = innerW / 3;
  ctx.fillStyle = palette.divider;
  ctx.fillRect(Math.round(padX + summaryColW), cursorY, 1, summaryHeight);
  ctx.fillRect(Math.round(padX + summaryColW * 2), cursorY, 1, summaryHeight);

  const summaryEyebrowY = cursorY + 20;
  const summaryValuesY = cursorY + 44;
  const colTextMaxW = summaryColW - 32;

  // Column 1: BEFORE FIRST BANNER · {FirstBannerDate}
  const c1x = padX + 16;
  const c1Eyebrow = beforeFirstDay
    ? `BEFORE FIRST BANNER · ${formatCalendarDay(beforeFirstDay).toUpperCase()}`
    : "STARTING BALANCE";
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.secondaryText;
  ctx.font = `600 11px ${fontFamily}`;
  ctx.fillText(truncateText(ctx, c1Eyebrow, colTextMaxW), c1x, summaryEyebrowY);
  ctx.restore();

  ctx.font = `600 14px ${fontFamily}`;
  drawInlineCurrencyRow(
    ctx,
    c1x,
    summaryValuesY,
    colTextMaxW,
    [
      {
        icon: sqIcon,
        text: fmt(beforeFirst.quartz),
        color: palette.primaryText,
      },
      {
        icon: ticketIcon,
        text: fmt(beforeFirst.tickets),
        color: palette.primaryText,
      },
      {
        icon: fragmentIcon,
        text: fmt(beforeFirst.fragments),
        color: palette.primaryText,
      },
    ],
    fontFamily,
  );

  // Column 2: TOTAL SPEND · {TotalPulls}
  const c2x = Math.round(padX + summaryColW) + 16;
  const computedTotalPulls =
    totalPlannedPulls ?? items.reduce((sum, item) => sum + item.totalPulls, 0);
  const spendSummaryText =
    computedTotalPulls > 0
      ? `${fmt(computedTotalPulls)} ${computedTotalPulls === 1 ? "PULL" : "PULLS"}`
      : formatPullVolume(totalPlannedMultis, totalPlannedSingles).toUpperCase();
  const c2Eyebrow = `TOTAL SPEND · ${spendSummaryText}`;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.secondaryText;
  ctx.font = `600 11px ${fontFamily}`;
  ctx.fillText(truncateText(ctx, c2Eyebrow, colTextMaxW), c2x, summaryEyebrowY);
  ctx.restore();

  ctx.font = `600 14px ${fontFamily}`;
  drawInlineCurrencyRow(
    ctx,
    c2x,
    summaryValuesY,
    colTextMaxW,
    [
      {
        icon: sqIcon,
        text: expenses.quartz > 0 ? `-${fmt(expenses.quartz)}` : "0",
        color: expenses.quartz > 0 ? palette.shortfall : palette.secondaryText,
      },
      {
        icon: ticketIcon,
        text: expenses.tickets > 0 ? `-${fmt(expenses.tickets)}` : "0",
        color: expenses.tickets > 0 ? palette.shortfall : palette.secondaryText,
      },
      {
        icon: fragmentIcon,
        text: expenses.fragments > 0 ? `-${fmt(expenses.fragments)}` : "0",
        color:
          expenses.fragments > 0 ? palette.shortfall : palette.secondaryText,
      },
    ],
    fontFamily,
  );

  // Column 3: AFTER FINAL BANNER · {FinalBannerDate}
  const c3x = Math.round(padX + summaryColW * 2) + 16;
  const c3Eyebrow = afterFinalDay
    ? `AFTER FINAL BANNER · ${formatCalendarDay(afterFinalDay).toUpperCase()}`
    : "PROJECTED BALANCE";
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.secondaryText;
  ctx.font = `600 11px ${fontFamily}`;
  ctx.fillText(truncateText(ctx, c3Eyebrow, colTextMaxW), c3x, summaryEyebrowY);
  ctx.restore();

  ctx.font = `600 14px ${fontFamily}`;
  drawInlineCurrencyRow(
    ctx,
    c3x,
    summaryValuesY,
    colTextMaxW,
    [
      {
        icon: sqIcon,
        text: fmt(afterFinal.quartz),
        color: afterFinal.quartz < 0 ? palette.shortfall : palette.primaryText,
      },
      {
        icon: ticketIcon,
        text: fmt(afterFinal.tickets),
        color: afterFinal.tickets < 0 ? palette.shortfall : palette.primaryText,
      },
      {
        icon: fragmentIcon,
        text: fmt(afterFinal.fragments),
        color:
          afterFinal.fragments < 0 ? palette.shortfall : palette.primaryText,
      },
    ],
    fontFamily,
  );

  cursorY += summaryHeight;

  // ============================================================================
  // 3. Swiss Grid + Chronological Spine (Planned Summons)
  // ============================================================================
  if (items.length > 0) {
    cursorY += padY;

    // 3.1 Section Header Row
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.fillStyle = palette.secondaryText;
    ctx.font = `600 12px ${fontFamily}`;
    drawTrackedText(
      ctx,
      `PLANNED SUMMONS (${items.length})`,
      padX,
      cursorY + 8,
      0.6,
    );
    const spanText = formatPlanSpan(items);
    if (spanText) {
      ctx.font = `400 12px ${fontFamily}`;
      ctx.textAlign = "right";
      ctx.fillText(spanText, width - padX, cursorY + 8);
    }
    ctx.restore();
    cursorY += sessionsHeaderHeight;

    // Top hairline rule above first banner row
    ctx.fillStyle = palette.divider;
    ctx.fillRect(padX, cursorY, innerW, 1);

    items.forEach((item, index) => {
      const rowY = cursorY;
      const rowH = rowHeights[index]!;
      const rowMidY = rowY + rowH / 2;
      const isShortfall = item.status === "Shortfall";

      // Column 1 — Date Rail (96px, 2px solid right border, padding-right: 12px)
      ctx.fillStyle = isShortfall ? palette.shortfall : palette.summonRail;
      ctx.fillRect(railBorderX, rowY, 2, rowH);

      ctx.save();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const dateTextX = railBorderX - 12;
      ctx.fillStyle = palette.primaryText;
      ctx.font = `700 14px ${fontFamily}`;
      ctx.fillText(formatMonthDay(item.day), dateTextX, rowMidY - 8);
      ctx.fillStyle = palette.secondaryText;
      ctx.font = `500 12px ${fontFamily}`;
      ctx.fillText(formatYear(item.day), dateTextX, rowMidY + 10);
      ctx.restore();

      // Column 2 — Servant Portrait (72px column, 64x64 portrait, 4px radius, 1px subtle border)
      const portraitSize = 64;
      const portraitX =
        colPortraitX + Math.round((colPortraitW - portraitSize) / 2);
      const portraitY = Math.round(rowMidY - portraitSize / 2);

      drawRoundedRect(ctx, portraitX, portraitY, portraitSize, portraitSize, 4);
      ctx.fillStyle = palette.surfaceL2;
      ctx.fill();
      ctx.strokeStyle = palette.borderL1;
      ctx.lineWidth = 1;
      ctx.stroke();

      const portrait = portraits[index];
      if (portrait) {
        ctx.save();
        drawRoundedRect(
          ctx,
          portraitX + 1,
          portraitY + 1,
          portraitSize - 2,
          portraitSize - 2,
          1,
        );
        ctx.clip();
        drawCoverImage(
          ctx,
          portrait,
          portraitX + 1,
          portraitY + 1,
          portraitSize - 2,
          portraitSize - 2,
        );
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = palette.secondaryText;
        ctx.font = `700 22px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          item.targetName.charAt(0).toUpperCase(),
          portraitX + portraitSize / 2,
          portraitY + portraitSize / 2,
        );
        ctx.restore();
      }

      // Column 3 — Servant, Banner & Pull Summary (1fr)
      const lines = bannerLinesByItem[index] ?? [item.bannerName];
      const warning = warningsByItem[index];
      const blockH = 20 + 3 + lines.length * 17 + 5 + 20 + (warning ? 30 : 0);
      let textY = Math.round(rowMidY - blockH / 2);

      // Line 1: Servant Name (16px, 700) + Rarity Badge + Class (13px, 400)
      ctx.save();
      ctx.textBaseline = "middle";
      const line1Y = textY + 10;
      const rarityBadgeText = item.targetRarity ? `★${item.targetRarity}` : "";
      let rarityBadgeW = 0;
      if (rarityBadgeText) {
        ctx.font = `700 11px ${fontFamily}`;
        rarityBadgeW = Math.ceil(ctx.measureText(rarityBadgeText).width + 10);
      }
      const classText = item.servantClass ?? "";
      let classW = 0;
      if (classText) {
        ctx.font = `400 13px ${fontFamily}`;
        classW = ctx.measureText(classText).width + 6;
      }
      const trailingMetaW =
        (rarityBadgeW > 0 ? rarityBadgeW + 8 : 0) +
        (classW > 0 ? classW + (rarityBadgeW > 0 ? 0 : 2) : 0);
      ctx.font = `700 16px ${fontFamily}`;
      const nameMaxW = Math.max(120, colSummaryW - trailingMetaW);
      const renderedName = truncateText(ctx, item.targetName, nameMaxW);
      ctx.fillStyle = palette.primaryText;
      ctx.fillText(renderedName, colSummaryX, line1Y);

      let metaX = colSummaryX + ctx.measureText(renderedName).width + 8;
      if (rarityBadgeText) {
        const badgeH = 18;
        const badgeY = Math.round(line1Y - badgeH / 2);
        drawRoundedRect(ctx, metaX, badgeY, rarityBadgeW, badgeH, 4);
        const tagColours = rarityTagColours(item.targetRarity, palette);
        ctx.fillStyle = tagColours.bg;
        ctx.fill();
        ctx.fillStyle = tagColours.fg;
        ctx.font = `700 11px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.fillText(rarityBadgeText, metaX + rarityBadgeW / 2, line1Y);
        ctx.textAlign = "left";
        metaX += rarityBadgeW + 6;
      }

      if (classText) {
        ctx.fillStyle = palette.secondaryText;
        ctx.font = `400 13px ${fontFamily}`;
        ctx.fillText(classText, metaX, line1Y + 1);
      }

      // Line 2: Campaign Title (13px, 400, secondary text, max 2 lines)
      textY += 23;
      ctx.fillStyle = palette.secondaryText;
      ctx.font = `400 13px ${fontFamily}`;
      lines.forEach((line) => {
        ctx.fillText(line, colSummaryX, textY + 8);
        textY += 17;
      });

      // Line 3: Pull Volume (13px, 600) + Inline Odds/Status Tag (2px radius)
      textY += 5;
      const line3Y = textY + 10;
      const rarityLabel =
        item.targetRarity === 4 ? "SR" : item.targetRarity === 3 ? "R" : "SSR";
      const pityCount = Math.floor(item.totalPulls / summonPityThreshold);
      const oddsOrPityLabel =
        item.np1OddsPercent >= 100 && pityCount >= 2
          ? `Pity ×${pityCount}`
          : item.np1OddsPercent >= 100
            ? "Pity ready"
            : `~${item.np1OddsPercent}% NP${item.targetNextNp ?? 1} ${rarityLabel}`;
      const tagText =
        item.status === "Pity ready"
          ? pityCount >= 2
            ? `Pity ×${pityCount}`
            : "Pity ready"
          : item.status === "Shortfall"
            ? "Shortfall"
            : oddsOrPityLabel;
      ctx.font = `600 11.5px ${fontFamily}`;
      const tagW = Math.ceil(ctx.measureText(tagText).width + 14);
      const tagH = 20;

      ctx.fillStyle = palette.primaryText;
      ctx.font = `600 13px ${fontFamily}`;
      const pullCountPrefix = `${fmt(item.totalPulls)} ${item.totalPulls === 1 ? "pull" : "pulls"} · `;
      const baseVolume = `${pullCountPrefix}${formatPullVolume(item.multis, item.singles)}`;
      const rawVolumeText =
        item.status === "Shortfall"
          ? `${baseVolume} · ${oddsOrPityLabel}`
          : baseVolume;
      const volumeText = truncateText(
        ctx,
        rawVolumeText,
        Math.max(60, colSummaryW - tagW - 8),
      );
      ctx.fillText(volumeText, colSummaryX, line3Y);
      const volumeW = ctx.measureText(volumeText).width;

      ctx.font = `600 11.5px ${fontFamily}`;
      const tagX = Math.min(
        colSummaryX + colSummaryW - tagW,
        colSummaryX + volumeW + 8,
      );
      const tagY = Math.round(line3Y - tagH / 2);

      drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 4);
      if (item.status === "Pity ready") {
        ctx.fillStyle = palette.positiveFill;
        ctx.fill();
        ctx.fillStyle = palette.positive;
      } else if (item.status === "Shortfall") {
        ctx.fillStyle = palette.shortfallFill;
        ctx.fill();
        ctx.fillStyle = palette.shortfall;
      } else {
        ctx.fillStyle = palette.neutralTagBg;
        ctx.fill();
        ctx.fillStyle = palette.neutralTagText;
      }
      ctx.textAlign = "center";
      ctx.fillText(tagText, tagX + tagW / 2, line3Y);
      ctx.restore();

      // Line 4: Conditional Warning Strip
      if (warning) {
        const warnY = textY + 26;
        const warnH = 24;
        const warnColor =
          warning.kind === "shortfall"
            ? palette.shortfall
            : palette.reserveWarning;
        drawRoundedRect(ctx, colSummaryX, warnY, colSummaryW, warnH, 4);
        ctx.fillStyle = palette.surfaceL2;
        ctx.fill();
        ctx.strokeStyle = warnColor;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.save();
        ctx.textBaseline = "middle";
        ctx.font = `500 12px ${fontFamily}`;
        ctx.fillStyle = warnColor;
        ctx.fillText(
          truncateText(ctx, warning.text, colSummaryW - 20),
          colSummaryX + 10,
          warnY + warnH / 2,
        );
        ctx.restore();
      }

      // Column 4 — Right Currency Ledger (224px, 1px left border, padding-left: 14px)
      ctx.fillStyle = palette.divider;
      ctx.fillRect(colLedgerX, rowY + 12, 1, rowH - 24);

      const ledgerInnerX = colLedgerX + 14;
      const ledgerRightX = colLedgerX + colLedgerW;
      const ledgerStartY = Math.round(rowMidY - 33); // 3 * 22px = 66px

      const ledgerRows = [
        {
          icon: sqIcon,
          label: "SQ",
          before: item.before?.quartz,
          after: item.after?.quartz,
          spent: item.quartzSpent,
        },
        {
          icon: ticketIcon,
          label: "Tickets",
          before: item.before?.tickets,
          after: item.after?.tickets,
          spent: item.ticketsSpent,
        },
        {
          icon: fragmentIcon,
          label: "Fragments",
          before: item.before?.fragments,
          after: item.after?.fragments,
          spent: item.fragmentsConverted,
        },
      ];

      ctx.save();
      ctx.textBaseline = "middle";
      ledgerRows.forEach((lr, rowIdx) => {
        const cy = ledgerStartY + rowIdx * 22 + 11;
        const delta =
          lr.before !== undefined && lr.after !== undefined
            ? lr.after - lr.before
            : -lr.spent;
        const isChanged = delta !== 0;
        const rowShortfall = lr.after !== undefined && lr.after < 0;

        if (lr.icon) {
          ctx.drawImage(lr.icon, ledgerInnerX, Math.round(cy - 7), 14, 14);
        }

        ctx.font = `500 11.5px ${fontFamily}`;
        ctx.fillStyle = isChanged ? palette.primaryText : palette.secondaryText;
        ctx.fillText(lr.label, ledgerInnerX + 19, cy);
        const labelRightX =
          ledgerInnerX + 19 + ctx.measureText(lr.label).width + 6;
        const maxValuesW = Math.max(40, ledgerRightX - labelRightX);

        const hasFragmentCredit =
          rowIdx === 2 &&
          Boolean(item.quartzFromFragments && item.quartzFromFragments > 0) &&
          delta < 0;
        const deltaStr = isChanged
          ? hasFragmentCredit
            ? `(-${fmt(Math.abs(delta))}, +${fmt(item.quartzFromFragments!)} SQ)`
            : delta < 0
              ? `(-${fmt(Math.abs(delta))})`
              : `(+${fmt(delta)})`
          : "";
        const hasRange = lr.before !== undefined && lr.after !== undefined;
        const afterStr = hasRange ? fmt(lr.after!) : "";
        const beforeStr = hasRange ? fmt(lr.before!) : "";
        const arrowW = 10;
        const arrowGap = 4;

        let valFontSize = 11.5;
        let deltaFontSize = 11;
        const measureValuesWidth = (vSize: number, dSize: number) => {
          let total = 0;
          if (isChanged) {
            ctx.font = `600 ${dSize}px ${fontFamily}`;
            total += ctx.measureText(deltaStr).width + (hasRange ? 6 : 0);
          }
          if (hasRange) {
            ctx.font = `${isChanged ? "600" : "400"} ${vSize}px ${fontFamily}`;
            total += ctx.measureText(afterStr).width + arrowW + arrowGap * 2;
            ctx.font = `400 ${vSize}px ${fontFamily}`;
            total += ctx.measureText(beforeStr).width;
          }
          return total;
        };
        if (measureValuesWidth(valFontSize, deltaFontSize) > maxValuesW) {
          valFontSize = 10;
          deltaFontSize = 9.5;
        }
        if (measureValuesWidth(valFontSize, deltaFontSize) > maxValuesW) {
          valFontSize = 9;
          deltaFontSize = 8.5;
        }

        // Build right-aligned flow + optional (-delta)
        let rightCursor = ledgerRightX;

        if (isChanged) {
          ctx.font = `600 ${deltaFontSize}px ${fontFamily}`;
          if (hasFragmentCredit) {
            const closePart = ")";
            const creditPart = `+${fmt(item.quartzFromFragments!)} SQ`;
            const sepPart = ", ";
            const spendPart = `(-${fmt(Math.abs(delta))}`;
            const closeW = ctx.measureText(closePart).width;
            const creditW = ctx.measureText(creditPart).width;
            const sepW = ctx.measureText(sepPart).width;
            const spendW = ctx.measureText(spendPart).width;
            const totalW = spendW + sepW + creditW + closeW;

            let segX = rightCursor - totalW;
            ctx.fillStyle = palette.shortfall;
            ctx.fillText(spendPart, segX, cy);
            segX += spendW;
            ctx.fillStyle = palette.secondaryText;
            ctx.fillText(sepPart, segX, cy);
            segX += sepW;
            ctx.fillStyle = palette.positive;
            ctx.fillText(creditPart, segX, cy);
            segX += creditW;
            ctx.fillStyle = palette.secondaryText;
            ctx.fillText(closePart, segX, cy);
            rightCursor -= totalW + 6;
          } else {
            ctx.fillStyle = delta < 0 ? palette.shortfall : palette.positive;
            const deltaW = ctx.measureText(deltaStr).width;
            ctx.fillText(deltaStr, rightCursor - deltaW, cy);
            rightCursor -= deltaW + 6;
          }
        }

        if (hasRange) {
          ctx.font = `${isChanged ? "600" : "400"} ${valFontSize}px ${fontFamily}`;
          const afterW = ctx.measureText(afterStr).width;
          ctx.fillStyle = rowShortfall
            ? palette.shortfall
            : isChanged
              ? palette.primaryText
              : palette.secondaryText;
          ctx.fillText(afterStr, rightCursor - afterW, cy);
          rightCursor -= afterW + arrowGap;

          drawRightArrow(
            ctx,
            rightCursor - arrowW,
            cy,
            arrowW,
            palette.secondaryText,
          );
          rightCursor -= arrowW + arrowGap;

          ctx.font = `400 ${valFontSize}px ${fontFamily}`;
          ctx.fillStyle = palette.secondaryText;
          const beforeW = ctx.measureText(beforeStr).width;
          ctx.fillText(beforeStr, rightCursor - beforeW, cy);
        } else if (!isChanged) {
          ctx.font = `400 ${valFontSize}px ${fontFamily}`;
          ctx.fillStyle = palette.secondaryText;
          const zeroW = ctx.measureText("0").width;
          ctx.fillText("0", rightCursor - zeroW, cy);
        }
      });
      ctx.restore();

      cursorY += rowH;

      // 3.3 Chronological Saving Spine Connector (Between Consecutive Banners)
      if (index < items.length - 1) {
        const nextItem = items[index + 1]!;
        const connectorY = cursorY;
        const connectorMidY = connectorY + connectorHeight / 2;

        // Subtle horizontal hairlines to the right of the spine
        ctx.fillStyle = palette.divider;
        ctx.fillRect(colPortraitX, connectorY, innerW - colDateW - gridGap, 1);

        // 1px vertical spine line anchored to Date Rail right edge
        const spineX = railBorderX + 1;
        ctx.fillStyle = palette.divider;
        ctx.fillRect(spineX, connectorY, 1, connectorHeight);

        // 6px Positive/Saving green dot on spine
        const connectorInfo = buildConnectorText(item, nextItem);
        ctx.beginPath();
        ctx.arc(spineX + 0.5, connectorMidY, 3, 0, Math.PI * 2);
        ctx.fillStyle = connectorInfo.muted
          ? palette.secondaryText
          : palette.positive;
        ctx.fill();

        // Connector text aligned with portrait column (extra bottom clearance so descenders like 'g' in 'saving' never clip)
        ctx.save();
        ctx.textBaseline = "middle";
        ctx.font = `500 12px ${fontFamily}`;
        ctx.fillStyle = connectorInfo.muted
          ? palette.secondaryText
          : palette.positive;
        ctx.fillText(
          truncateText(ctx, connectorInfo.text, innerW - colDateW - gridGap),
          colPortraitX,
          connectorMidY - 1,
        );
        ctx.restore();

        cursorY += connectorHeight;

        // Bottom hairline between connector and next banner
        ctx.fillStyle = palette.divider;
        ctx.fillRect(colPortraitX, cursorY, innerW - colDateW - gridGap, 1);
      } else {
        // Bottom hairline below final banner row
        ctx.fillStyle = palette.divider;
        ctx.fillRect(padX, cursorY, innerW, 1);
      }
    });
  }

  // ============================================================================
  // 4.1 Wishlist Section (Omit Completely If Wishlist Count == 0)
  // ============================================================================
  if (wishlist.length > 0) {
    cursorY += padY;

    ctx.save();
    ctx.textBaseline = "middle";
    ctx.fillStyle = palette.secondaryText;
    ctx.font = `600 12px ${fontFamily}`;
    drawTrackedText(
      ctx,
      `WISHLIST (${wishlist.length})`,
      padX,
      cursorY + 8,
      0.6,
    );
    ctx.restore();
    cursorY += 24;

    let wlY = cursorY;
    for (let r = 0; r < wishlistRows; r += 1) {
      const rowH = wishlistRowHeights[r]!;
      for (let c = 0; c < wishlistCols; c += 1) {
        const idx = r * wishlistCols + c;
        const item = wishlist[idx];
        if (!item) continue;

        const cardW = wishlistCardWidthForIndex(idx);
        const x = padX + c * (wishlistHalfW + wishlistGap);
        const midY = wlY + rowH / 2;

        drawSurface(ctx, palette, x, wlY, cardW, rowH, 4);

        // Priority Tag (border-radius: 2px, vector star + label)
        const isMustPull = item.tier === "MUST_PULL";
        const tagLabel = isMustPull ? "Must-Pull" : "Maybe";
        ctx.font = `600 11px ${fontFamily}`;
        const labelW = ctx.measureText(tagLabel).width;
        const tagW = Math.ceil(labelW + 26);
        const tagH = 22;
        const tagX = x + 12;
        const tagY = Math.round(midY - tagH / 2);

        drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 4);
        ctx.fillStyle = isMustPull ? palette.goldTagBg : palette.neutralTagBg;
        ctx.fill();

        const tagColor = isMustPull
          ? palette.goldTagText
          : palette.neutralTagText;
        drawStar(ctx, tagX + 10, midY, 4.3, isMustPull, tagColor);

        ctx.save();
        ctx.textBaseline = "middle";
        ctx.fillStyle = tagColor;
        ctx.fillText(tagLabel, tagX + 18, midY);

        // Expected Date (12px secondary text, right-aligned, nowrap)
        const dateStr = formatCalendarDay(item.startsAtIso.slice(0, 10));
        ctx.font = `400 12px ${fontFamily}`;
        ctx.fillStyle = palette.secondaryText;
        ctx.textAlign = "right";
        ctx.fillText(dateStr, x + cardW - 12, midY);

        // Campaign Title (13px primary text, up to 2 lines)
        const titleLines = wishlistLinesByItem[idx] ?? [item.name];
        const titleX = tagX + tagW + 10;
        ctx.textAlign = "left";
        ctx.fillStyle = palette.primaryText;
        ctx.font = `500 13px ${fontFamily}`;
        if (titleLines.length === 1) {
          ctx.fillText(titleLines[0]!, titleX, midY);
        } else {
          ctx.fillText(titleLines[0]!, titleX, midY - 8);
          ctx.fillText(titleLines[1]!, titleX, midY + 8);
        }
        ctx.restore();
      }
      wlY += rowH + wishlistGap;
    }
    cursorY = wlY - wishlistGap;
  }

  // ============================================================================
  // 4.2 Footer Bar (Height: 40px, border-radius: 0px)
  // ============================================================================
  const footerY = height - footerHeight;
  ctx.fillStyle = palette.divider;
  ctx.fillRect(0, footerY, width, 1);

  const footerMidY = footerY + footerHeight / 2;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.brandLink;
  ctx.font = `500 13px ${fontFamily}`;
  ctx.fillText("fgochronicle.com", padX, footerMidY);

  ctx.fillStyle = palette.secondaryText;
  ctx.font = `400 12px ${fontFamily}`;
  ctx.textAlign = "right";
  ctx.fillText(
    "Unofficial fan project · Not affiliated with TYPE-MOON, Aniplex, or Lasengle",
    width - padX,
    footerMidY,
  );
  ctx.restore();

  assertCanvasReadbackUnblocked(canvas);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) {
    throw new Error("Could not encode pull plan PNG");
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = localDateFilename();
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
