import {
  assertCanvasReadbackUnblocked,
  drawCoverImage,
  loadExportImage,
  resolveExportFontFamily,
  truncateCanvasText as truncateText,
} from "./canvas-export-utils";
import { formatCalendarDay } from "./schedule-date";
import { forecastPullBudget, summonPityThreshold } from "./summon-cost";
import type { WishlistItem } from "./wishlist";

export type ResourceSnapshot = {
  quartz: number;
  tickets: number;
  fragments: number;
};

export type RoadmapWishlistItem = WishlistItem & {
  isPaid?: boolean;
  paidSqCost?: number | null;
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
  shortfallTickets?: number;
  shortfallFragments?: number;
  earliestAffordableDay?: string | null;
  reserveWarning?: { reservePulls: number; remainingPulls: number };
  status: "Pity ready" | "Shortfall" | "Odds";
};

export type RoadmapExportPayload = {
  theme: "dark" | "light";
  items: readonly RoadmapExportItem[];
  wishlist: readonly RoadmapWishlistItem[];
  beforeFirst: ResourceSnapshot;
  beforeFirstDay?: string;
  expenses: ResourceSnapshot;
  totalPlannedPulls?: number;
  totalPlannedMultis: number;
  totalPlannedSingles: number;
  afterFinal: ResourceSnapshot;
  afterFinalDay?: string;
  referenceDay?: string;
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
  servantNavy: string;
  summonRail: string;
  summonGold: string;
  sqColor: string;
  fragmentColor: string;
  ticketColor: string;
  positive: string;
  positiveFill: string;
  savingDot: string;
  reserveWarning: string;
  reserveFill: string;
  shortfall: string;
  shortfallFill: string;
  neutralTagBg: string;
  neutralTagText: string;
  maybeTagBg: string;
  maybeTagText: string;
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
  servantNavy: "#93c5fd",
  summonRail: "#60a5fa",
  summonGold: "#d4a94e",
  sqColor: "#38bdf8",
  fragmentColor: "#c084fc",
  ticketColor: "#fbbf24",
  positive: "#34d399",
  positiveFill: "rgba(52, 211, 153, 0.14)",
  savingDot: "#34d399",
  reserveWarning: "#fbbf24",
  reserveFill: "rgba(251, 191, 36, 0.14)",
  shortfall: "#f87171",
  shortfallFill: "rgba(248, 113, 113, 0.15)",
  neutralTagBg: "#203250",
  neutralTagText: "#cbd5e1",
  maybeTagBg: "rgba(147, 197, 253, 0.14)",
  maybeTagText: "#93c5fd",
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
  divider: "#e2e8f0",
  primaryText: "#0f172a",
  secondaryText: "#475569",
  servantNavy: "#1d3b66",
  summonRail: "#1d3b66",
  summonGold: "#c49334",
  sqColor: "#0369a1",
  fragmentColor: "#7e22ce",
  ticketColor: "#b45309",
  positive: "#065f46",
  positiveFill: "rgba(22, 163, 74, 0.12)",
  savingDot: "#16a34a",
  reserveWarning: "#b45309",
  reserveFill: "rgba(180, 83, 9, 0.12)",
  shortfall: "#b91c1c",
  shortfallFill: "rgba(185, 28, 28, 0.1)",
  neutralTagBg: "#e2e8f0",
  neutralTagText: "#334155",
  maybeTagBg: "rgba(29, 59, 102, 0.1)",
  maybeTagText: "#1d3b66",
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

function drawPill(
  ctx: CanvasRenderingContext2D,
  {
    x,
    centerY,
    width,
    height,
    text,
    font,
    bg,
    fg,
    radius = 4,
    opticalShiftY = -0.5,
  }: {
    x: number;
    centerY: number;
    width: number;
    height: number;
    text: string;
    font: string;
    bg: string;
    fg: string;
    radius?: number;
    opticalShiftY?: number;
  },
) {
  const y = Math.round(centerY - height / 2 + opticalShiftY);
  drawRoundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.fillText(text, x + width / 2, y + height / 2 - opticalShiftY);
  ctx.textAlign = "left";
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

function drawHaloedDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fillColor: string,
  haloColor: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
  ctx.fillStyle = haloColor;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();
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

function fmt(n: number) {
  return n.toLocaleString("en-NZ");
}

function plural(n: number, singular: string, pluralForm = `${singular}s`) {
  return n === 1 ? singular : pluralForm;
}

function formatCompactPullSummary(
  totalPulls: number,
  multis: number,
  singles: number,
) {
  const breakdown =
    multis > 0 && singles > 0
      ? `${fmt(multis)}m+${fmt(singles)}s`
      : multis > 0
        ? `${fmt(multis)}m`
        : singles > 0
          ? `${fmt(singles)}s`
          : "";
  const base = `${fmt(totalPulls)} ${plural(totalPulls, "pull")}`;
  return breakdown ? `${base} (${breakdown})` : base;
}

function formatPullVolumeUpper(multis: number, singles: number) {
  const parts: string[] = [];
  if (multis > 0) parts.push(`${fmt(multis)}M`);
  if (singles > 0) parts.push(`${fmt(singles)}S`);
  return parts.length > 0 ? parts.join("+") : "0 PULLS";
}

function formatUtcDate(day: string, options: Intl.DateTimeFormatOptions) {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m) return day;
  const date = new Date(Date.UTC(y, m - 1, d && d > 0 ? d : 1));
  return new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: "UTC",
  }).format(date);
}

function formatPlanSpan(items: readonly RoadmapExportItem[]) {
  if (items.length === 0) return "";
  const opts: Intl.DateTimeFormatOptions = { month: "short", year: "numeric" };
  const first = formatUtcDate(items[0]!.day, opts);
  const last = formatUtcDate(items[items.length - 1]!.day, opts);
  return first === last ? first : `${first} - ${last}`;
}

function signedCalendarDayDiff(fromDay: string, toDay: string): number | null {
  const [fy, fm, fd] = fromDay.split("-").map(Number);
  const [ty, tm, td] = toDay.split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return null;
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.round((end - start) / 86_400_000);
}

function formatRelativeCountdown(
  day: string,
  referenceDay?: string,
): string | null {
  if (!referenceDay) return null;
  const delta = signedCalendarDayDiff(referenceDay, day);
  if (delta === null) return null;
  if (delta < 0) return "Ended";
  if (delta === 0) return "Today";
  return `In ${fmt(delta)}d`;
}

function localDateFilename() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `fgo-chronicle-pull-plan-${y}-${m}-${d}.png`;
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

function buildConnectorInfo(
  prev: RoadmapExportItem,
  next: RoadmapExportItem,
): { primary: string; tail: string; muted: boolean } {
  const days = Math.max(0, signedCalendarDayDiff(prev.day, next.day) ?? 0);
  if (days === 0) {
    return { primary: "Same day", tail: "", muted: true };
  }

  let earnedPulls = 0;
  const resourceParts: string[] = [];
  if (prev.after && next.before) {
    const netSq = Math.max(0, next.before.quartz - prev.after.quartz);
    const netFragments = Math.max(
      0,
      next.before.fragments - prev.after.fragments,
    );
    const netTickets = Math.max(0, next.before.tickets - prev.after.tickets);

    if (prev.status === "Shortfall") {
      earnedPulls = forecastPullBudget(netSq, netTickets, netFragments).total;
    } else {
      const prevAfterPulls = forecastPullBudget(
        prev.after.quartz,
        prev.after.tickets,
        prev.after.fragments,
      ).total;
      const nextBeforePulls = forecastPullBudget(
        next.before.quartz,
        next.before.tickets,
        next.before.fragments,
      ).total;
      earnedPulls = Math.max(0, nextBeforePulls - prevAfterPulls);
    }

    if (netSq > 0) resourceParts.push(`+${fmt(netSq)} SQ`);
    if (netFragments > 0) {
      resourceParts.push(
        `+${fmt(netFragments)} ${plural(netFragments, "fragment")}`,
      );
    }
    if (netTickets > 0) {
      resourceParts.push(`+${fmt(netTickets)} ${plural(netTickets, "ticket")}`);
    }
  }

  const primary =
    earnedPulls > 0
      ? `+${fmt(days)}d · +${fmt(earnedPulls)} ${plural(earnedPulls, "pull")}`
      : `+${fmt(days)}d`;
  const tail = resourceParts.length > 0 ? `(${resourceParts.join(" · ")})` : "";
  return { primary, tail, muted: false };
}

function resolveShortfallAmount(
  afterValue: number | undefined,
  explicitValue: number | undefined,
) {
  return afterValue !== undefined && afterValue < 0
    ? Math.abs(afterValue)
    : (explicitValue ?? 0);
}

function buildShortfallLabel(item: RoadmapExportItem): string {
  const sqShort = resolveShortfallAmount(
    item.after?.quartz,
    item.shortfallQuartz,
  );
  const fragShort = resolveShortfallAmount(
    item.after?.fragments,
    item.shortfallFragments,
  );
  const ticketShort = resolveShortfallAmount(
    item.after?.tickets,
    item.shortfallTickets,
  );

  const parts: string[] = [];
  if (sqShort > 0) parts.push(`-${fmt(sqShort)} SQ`);
  if (fragShort > 0) {
    parts.push(`-${fmt(fragShort)} ${plural(fragShort, "fragment")}`);
  }
  if (ticketShort > 0) {
    parts.push(`-${fmt(ticketShort)} ${plural(ticketShort, "ticket")}`);
  }
  return parts.length > 0 ? `Shortfall (${parts.join(", ")})` : "Shortfall";
}

function buildInlineCallout(item: RoadmapExportItem): {
  kind: "shortfall" | "reserve";
  pillText: string;
  suffixText: string;
} | null {
  if (item.status === "Shortfall") {
    return {
      kind: "shortfall",
      pillText: buildShortfallLabel(item),
      suffixText: item.earliestAffordableDay
        ? `Affordable ${formatCalendarDay(item.earliestAffordableDay)}`
        : "",
    };
  }
  if (item.reserveWarning) {
    const { reservePulls, remainingPulls } = item.reserveWarning;
    return {
      kind: "reserve",
      pillText: `Below ${fmt(reservePulls)}-pull reserve`,
      suffixText: `${fmt(remainingPulls)} ${plural(remainingPulls, "pull")} left`,
    };
  }
  return null;
}

function wishlistPaidLabel(item: RoadmapWishlistItem): string {
  if (!item.isPaid) return "";
  return item.paidSqCost ? `${item.paidSqCost} Paid SQ` : "Paid SQ";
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
    referenceDay,
    generatedAtLabel,
  } = payload;

  const palette = theme === "light" ? lightPalette : darkPalette;
  assertCanvasReadbackUnblocked();
  const fontFamily = await resolveExportFontFamily();

  const width = 920;
  const padX = 24;
  const padY = 20;
  const innerW = width - padX * 2;
  const headerHeight = 56;
  const summaryHeight = 64;
  const footerHeight = 40;

  const gridGap = 14;
  const colDateW = 96;
  const colPortraitW = 72;
  const colLedgerW = 228;
  const colSummaryW =
    innerW - colDateW - colPortraitW - colLedgerW - gridGap * 3;
  const contentDividerW = innerW - colDateW - gridGap;

  const colDateX = padX;
  // Half-pixel centre keeps the 3px spine bar on integer CSS coordinates while bisecting dots dead-centre.
  const spineCenterX = colDateX + colDateW - 1.5;
  const spineLeftX = spineCenterX - 1.5;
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

  const resources = [
    {
      key: "quartz" as const,
      label: "SQ",
      icon: sqIcon,
      color: palette.sqColor,
    },
    {
      key: "fragments" as const,
      label: "Fragments",
      icon: fragmentIcon,
      color: palette.fragmentColor,
    },
    {
      key: "tickets" as const,
      label: "Tickets",
      icon: ticketIcon,
      color: palette.ticketColor,
    },
  ];

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");

  const dayCounts = new Map<string, number>();
  for (const item of items) {
    dayCounts.set(item.day, (dayCounts.get(item.day) ?? 0) + 1);
  }
  const daySeen = new Map<string, number>();
  const sameDayMeta = items.map((item) => {
    const totalForDay = dayCounts.get(item.day) ?? 1;
    const seq = (daySeen.get(item.day) ?? 0) + 1;
    daySeen.set(item.day, seq);
    return {
      indexLabel: totalForDay > 1 ? `#${seq}` : null,
      isRepeatedDate: seq > 1,
    };
  });

  const calloutsByItem = items.map((item) => buildInlineCallout(item));
  const rowContentHeights = calloutsByItem.map((callout) =>
    callout ? 84 : 64,
  );
  const rowHeights = rowContentHeights.map((contentH) => contentH + 24);

  const connectorHeight = 28;
  const sessionsHeaderHeight = 24;
  const sessionsBlockHeight =
    items.length > 0
      ? sessionsHeaderHeight +
        rowHeights.reduce((sum, h) => sum + h, 0) +
        Math.max(0, items.length - 1) * connectorHeight
      : 0;

  const wishlistCols = wishlist.length >= 2 ? 2 : 1;
  const wishlistGap = 12;
  const wishlistHalfW = (innerW - wishlistGap) / 2;
  const wishlistRowHeight = 52;
  const wishlistRows =
    wishlist.length > 0 ? Math.ceil(wishlist.length / wishlistCols) : 0;

  const wishlistCardWidthForIndex = (idx: number) =>
    wishlistCols === 1 ||
    (wishlist.length % 2 === 1 && idx === wishlist.length - 1)
      ? innerW
      : wishlistHalfW;

  const wishlistModels = wishlist.map((item, idx) => {
    const isMustPull = item.tier === "MUST_PULL";
    const tagLabel = isMustPull ? "Must-Pull" : "Maybe";
    const paidLabel = wishlistPaidLabel(item);
    const day = item.startsAtIso.slice(0, 10);
    const rel = formatRelativeCountdown(day, referenceDay);
    const dateStr = rel
      ? `${formatCalendarDay(day)} · ${rel}`
      : formatCalendarDay(day);

    let title = item.name;
    if (measureCtx) {
      const cardW = wishlistCardWidthForIndex(idx);
      measureCtx.font = `600 11px ${fontFamily}`;
      const tagW = Math.ceil(measureCtx.measureText(tagLabel).width + 26);
      const paidW = paidLabel
        ? Math.ceil(measureCtx.measureText(paidLabel).width + 14) + 8
        : 0;
      const titleMaxW = Math.max(100, cardW - 24 - tagW - paidW - 10);
      measureCtx.font = `500 13px ${fontFamily}`;
      title = truncateText(measureCtx, item.name, titleMaxW);
    }

    return { isMustPull, tagLabel, paidLabel, title, dateStr };
  });

  const wishlistBlockHeight =
    wishlistRows > 0
      ? 24 +
        wishlistRows * wishlistRowHeight +
        Math.max(0, wishlistRows - 1) * wishlistGap
      : 0;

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

  const drawContentDivider = (y: number) => {
    ctx.fillStyle = palette.divider;
    ctx.fillRect(colPortraitX, y, contentDividerW, 1);
  };

  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, width, height);

  // Top app bar
  ctx.fillStyle = palette.appBarNavy;
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.fillStyle = palette.appBarGold;
  ctx.fillRect(0, headerHeight - 2, width, 2);

  const appBarMidY = (headerHeight - 2) / 2;
  const logoSize = 32;
  if (logoImg) {
    ctx.drawImage(
      logoImg,
      padX,
      Math.round(appBarMidY - logoSize / 2),
      logoSize,
      logoSize,
    );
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

  // Forecast summary strip
  let cursorY = headerHeight + padY;
  drawSurface(ctx, palette, padX, cursorY, innerW, summaryHeight, 4);

  const summaryColW = innerW / 3;
  ctx.fillStyle = palette.divider;
  ctx.fillRect(Math.round(padX + summaryColW), cursorY, 1, summaryHeight);
  ctx.fillRect(Math.round(padX + summaryColW * 2), cursorY, 1, summaryHeight);

  const summaryEyebrowY = cursorY + 20;
  const summaryValuesY = cursorY + 44;
  const colTextMaxW = summaryColW - 32;
  const computedTotalPulls =
    totalPlannedPulls ?? items.reduce((sum, item) => sum + item.totalPulls, 0);
  const spendSummaryText =
    computedTotalPulls > 0
      ? `${fmt(computedTotalPulls)} ${plural(computedTotalPulls, "PULL", "PULLS")}`
      : formatPullVolumeUpper(totalPlannedMultis, totalPlannedSingles);

  const summaryColumns = [
    {
      eyebrow: beforeFirstDay
        ? `START · ${formatCalendarDay(beforeFirstDay).toUpperCase()}`
        : "STARTING BALANCE",
      entries: resources.map((r) => ({
        icon: r.icon,
        text: fmt(beforeFirst[r.key]),
        color: r.color,
      })),
    },
    {
      eyebrow: `TOTAL SPEND · ${spendSummaryText}`,
      entries: resources.map((r) => {
        const val = expenses[r.key];
        return {
          icon: r.icon,
          text: val > 0 ? `-${fmt(val)}` : "0",
          color: val > 0 ? r.color : palette.secondaryText,
        };
      }),
    },
    {
      eyebrow: afterFinalDay
        ? `AFTER FINAL · ${formatCalendarDay(afterFinalDay).toUpperCase()}`
        : "PROJECTED BALANCE",
      entries: resources.map((r) => {
        const val = afterFinal[r.key];
        return {
          icon: r.icon,
          text: fmt(val),
          color: val < 0 ? palette.shortfall : r.color,
        };
      }),
    },
  ];

  summaryColumns.forEach((col, colIdx) => {
    const x = Math.round(padX + summaryColW * colIdx) + 16;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.fillStyle = palette.secondaryText;
    ctx.font = `600 11px ${fontFamily}`;
    ctx.fillText(
      truncateText(ctx, col.eyebrow, colTextMaxW),
      x,
      summaryEyebrowY,
    );
    ctx.restore();

    ctx.font = `600 14px ${fontFamily}`;
    drawInlineCurrencyRow(
      ctx,
      x,
      summaryValuesY,
      colTextMaxW,
      col.entries,
      fontFamily,
    );
  });

  cursorY += summaryHeight;

  // Planned summons spine list
  if (items.length > 0) {
    cursorY += padY;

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
    drawContentDivider(cursorY);

    items.forEach((item, index) => {
      const rowY = cursorY;
      const rowH = rowHeights[index]!;
      const contentH = rowContentHeights[index]!;
      const contentTopY = rowY + 12;
      const callout = calloutsByItem[index];
      const portraitSize = 64;
      const portraitY = contentTopY + Math.round((contentH - portraitSize) / 2);
      const portraitCenterY = portraitY + portraitSize / 2;
      const line1Y = callout ? contentTopY + 10 : portraitCenterY - 20;
      const line2Y = callout ? contentTopY + 29 : portraitCenterY;
      const line3Y = callout ? contentTopY + 49 : portraitCenterY + 20;
      const line4Y = contentTopY + 72;
      const spineColor =
        item.status === "Shortfall"
          ? palette.shortfall
          : item.reserveWarning
            ? palette.reserveWarning
            : palette.summonRail;
      const dayMeta = sameDayMeta[index]!;

      const spineTopY = index === 0 ? line1Y : rowY;
      const spineBottomY =
        index === items.length - 1 ? rowY + rowH - 12 : rowY + rowH;
      if (spineBottomY > spineTopY) {
        ctx.fillStyle = spineColor;
        ctx.fillRect(spineLeftX, spineTopY, 3, spineBottomY - spineTopY);
      }
      drawHaloedDot(ctx, spineCenterX, line1Y, 4, spineColor, palette.canvasBg);

      ctx.save();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const dateTextX = spineCenterX - 13;
      if (dayMeta.isRepeatedDate) {
        ctx.globalAlpha = 0.45;
      }
      ctx.fillStyle = dayMeta.isRepeatedDate
        ? palette.secondaryText
        : palette.primaryText;
      ctx.font = `700 13.5px ${fontFamily}`;
      ctx.fillText(
        formatUtcDate(item.day, { month: "short", day: "numeric" }),
        dateTextX,
        line1Y,
      );
      ctx.fillStyle = palette.secondaryText;
      ctx.font = `500 11.5px ${fontFamily}`;
      ctx.fillText(item.day.slice(0, 4), dateTextX, line1Y + 16);
      const relCountdown = dayMeta.isRepeatedDate
        ? null
        : formatRelativeCountdown(item.day, referenceDay);
      if (relCountdown) {
        ctx.font = `500 10.5px ${fontFamily}`;
        ctx.fillText(relCountdown, dateTextX, line1Y + 31);
      }
      ctx.restore();

      const portraitX =
        colPortraitX + Math.round((colPortraitW - portraitSize) / 2);
      const portrait = portraits[index];
      if (portrait) {
        ctx.save();
        drawRoundedRect(
          ctx,
          portraitX,
          portraitY,
          portraitSize,
          portraitSize,
          6,
        );
        ctx.clip();
        drawCoverImage(
          ctx,
          portrait,
          portraitX,
          portraitY,
          portraitSize,
          portraitSize,
        );
        ctx.restore();
      } else {
        drawRoundedRect(
          ctx,
          portraitX,
          portraitY,
          portraitSize,
          portraitSize,
          6,
        );
        ctx.fillStyle = palette.surfaceL2;
        ctx.fill();
        ctx.strokeStyle = palette.borderL1;
        ctx.lineWidth = 1;
        ctx.stroke();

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

      ctx.save();
      ctx.textBaseline = "middle";
      const indexText = dayMeta.indexLabel ?? "";
      let indexW = 0;
      if (indexText) {
        ctx.font = `600 12px ${fontFamily}`;
        indexW = ctx.measureText(indexText).width + 6;
      }
      const rarityBadgeText = item.targetRarity ? `★${item.targetRarity}` : "";
      let rarityBadgeW = 0;
      if (rarityBadgeText) {
        ctx.font = `700 11px ${fontFamily}`;
        rarityBadgeW = Math.ceil(ctx.measureText(rarityBadgeText).width + 10);
      }
      const classText = item.servantClass ?? "";
      let classW = 0;
      if (classText) {
        ctx.font = `400 12.5px ${fontFamily}`;
        classW = ctx.measureText(classText).width + 6;
      }
      const trailingMetaW =
        indexW +
        (rarityBadgeW > 0 ? rarityBadgeW + 8 : 0) +
        (classW > 0 ? classW + (rarityBadgeW > 0 ? 0 : 2) : 0);

      ctx.font = `700 15.5px ${fontFamily}`;
      const renderedName = truncateText(
        ctx,
        item.targetName,
        Math.max(110, colSummaryW - trailingMetaW),
      );
      ctx.fillStyle = palette.servantNavy;
      ctx.fillText(renderedName, colSummaryX, line1Y);

      let metaX = colSummaryX + ctx.measureText(renderedName).width + 6;
      if (indexText) {
        ctx.fillStyle = palette.secondaryText;
        ctx.font = `600 12px ${fontFamily}`;
        ctx.fillText(indexText, metaX, line1Y);
        metaX += indexW;
      }

      if (rarityBadgeText) {
        metaX += 2;
        const tagColours = rarityTagColours(item.targetRarity, palette);
        drawPill(ctx, {
          x: metaX,
          centerY: line1Y,
          width: rarityBadgeW,
          height: 17,
          text: rarityBadgeText,
          font: `700 11px ${fontFamily}`,
          bg: tagColours.bg,
          fg: tagColours.fg,
        });
        metaX += rarityBadgeW + 6;
      }

      if (classText) {
        ctx.fillStyle = palette.secondaryText;
        ctx.font = `400 12.5px ${fontFamily}`;
        ctx.fillText(classText, metaX, line1Y + 0.5);
      }

      ctx.fillStyle = palette.secondaryText;
      ctx.font = `400 12.5px ${fontFamily}`;
      ctx.fillText(
        truncateText(ctx, item.bannerName, colSummaryW),
        colSummaryX,
        line2Y,
      );

      const pityCount = Math.floor(item.totalPulls / summonPityThreshold);
      const isPity = item.status === "Pity ready" || item.np1OddsPercent >= 100;
      const oddsPillText =
        isPity && pityCount >= 2
          ? `Pity ×${pityCount}`
          : isPity
            ? "100% NP1 (Pity)"
            : `~${item.np1OddsPercent}% NP${item.targetNextNp ?? 1}`;

      const pillFont = `600 11.5px ${fontFamily}`;
      ctx.font = pillFont;
      const oddsPillW = Math.ceil(ctx.measureText(oddsPillText).width + 14);
      const pillH = 18;

      ctx.fillStyle = palette.primaryText;
      ctx.font = `600 13px ${fontFamily}`;
      const volumeText = truncateText(
        ctx,
        formatCompactPullSummary(item.totalPulls, item.multis, item.singles),
        Math.max(60, colSummaryW - oddsPillW - 8),
      );
      ctx.fillText(volumeText, colSummaryX, line3Y);

      const oddsPillX = Math.min(
        colSummaryX + colSummaryW - oddsPillW,
        colSummaryX + ctx.measureText(volumeText).width + 8,
      );
      const highlightPity = isPity && item.status !== "Shortfall";
      drawPill(ctx, {
        x: oddsPillX,
        centerY: line3Y,
        width: oddsPillW,
        height: pillH,
        text: oddsPillText,
        font: pillFont,
        bg: highlightPity ? palette.positiveFill : palette.neutralTagBg,
        fg: highlightPity ? palette.positive : palette.neutralTagText,
      });

      if (callout) {
        const isShortfallCallout = callout.kind === "shortfall";
        ctx.font = pillFont;
        const maxPillW = callout.suffixText
          ? Math.min(colSummaryW * 0.62, colSummaryW)
          : colSummaryW;
        const renderedPillText = truncateText(
          ctx,
          callout.pillText,
          Math.max(60, maxPillW - 14),
        );
        const calloutPillW = Math.ceil(
          ctx.measureText(renderedPillText).width + 14,
        );
        drawPill(ctx, {
          x: colSummaryX,
          centerY: line4Y,
          width: calloutPillW,
          height: pillH,
          text: renderedPillText,
          font: pillFont,
          bg: isShortfallCallout ? palette.shortfallFill : palette.reserveFill,
          fg: isShortfallCallout ? palette.shortfall : palette.reserveWarning,
        });

        if (callout.suffixText) {
          const suffixX = colSummaryX + calloutPillW + 8;
          const availSuffixW = colSummaryX + colSummaryW - suffixX;
          if (availSuffixW > 30) {
            ctx.fillStyle = palette.secondaryText;
            ctx.font = `500 11.5px ${fontFamily}`;
            ctx.fillText(
              truncateText(ctx, `· ${callout.suffixText}`, availSuffixW),
              suffixX,
              line4Y,
            );
          }
        }
      }
      ctx.restore();

      ctx.fillStyle = palette.divider;
      ctx.fillRect(colLedgerX, rowY + 12, 1, rowH - 24);

      const ledgerInnerX = colLedgerX + 14;
      const ledgerRightX = colLedgerX + colLedgerW;
      const ledgerRowYs = [
        portraitCenterY - 20,
        portraitCenterY,
        portraitCenterY + 20,
      ];
      const spentByKey: Record<keyof ResourceSnapshot, number> = {
        quartz: item.quartzSpent,
        fragments: item.fragmentsConverted,
        tickets: item.ticketsSpent,
      };

      ctx.save();
      ctx.textBaseline = "middle";
      resources.forEach((res, rowIdx) => {
        const cy = ledgerRowYs[rowIdx]!;
        const before = item.before?.[res.key];
        const after = item.after?.[res.key];
        const delta =
          before !== undefined && after !== undefined
            ? after - before
            : -spentByKey[res.key];
        const isChanged = delta !== 0;
        const rowShortfall = after !== undefined && after < 0;

        if (res.icon) {
          ctx.drawImage(res.icon, ledgerInnerX, Math.round(cy - 7), 14, 14);
        }

        ctx.font = `500 11.5px ${fontFamily}`;
        ctx.fillStyle = res.color;
        ctx.fillText(res.label, ledgerInnerX + 18, cy);
        const labelRightX =
          ledgerInnerX + 18 + ctx.measureText(res.label).width + 6;
        const maxValuesW = Math.max(40, ledgerRightX - labelRightX);

        const hasFragmentCredit =
          res.key === "fragments" &&
          Boolean(item.quartzFromFragments && item.quartzFromFragments > 0) &&
          delta < 0;
        const deltaStr = isChanged
          ? hasFragmentCredit
            ? `(-${fmt(Math.abs(delta))} / +${fmt(item.quartzFromFragments!)} SQ)`
            : delta < 0
              ? `(-${fmt(Math.abs(delta))})`
              : `(+${fmt(delta)})`
          : "";
        const hasRange = before !== undefined && after !== undefined;
        const afterStr = hasRange
          ? rowShortfall
            ? `! ${fmt(after)}`
            : fmt(after)
          : "";
        const beforeStr = hasRange ? fmt(before) : "";
        const arrowW = 10;
        const arrowGap = 4;

        let valFontSize = 11.5;
        let deltaFontSize = 10.5;
        const measureValuesWidth = (vSize: number, dSize: number) => {
          let total = 0;
          if (isChanged) {
            ctx.font = `600 ${dSize}px ${fontFamily}`;
            total += ctx.measureText(deltaStr).width + (hasRange ? 5 : 0);
          }
          if (hasRange) {
            ctx.font = `${isChanged || rowShortfall ? "700" : "400"} ${vSize}px ${fontFamily}`;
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

        let rightCursor = ledgerRightX;

        if (isChanged) {
          ctx.font = `600 ${deltaFontSize}px ${fontFamily}`;
          if (hasFragmentCredit) {
            const segments = [
              {
                text: `(-${fmt(Math.abs(delta))}`,
                color: rowShortfall ? palette.shortfall : palette.secondaryText,
              },
              { text: " / ", color: palette.secondaryText },
              {
                text: `+${fmt(item.quartzFromFragments!)} SQ`,
                color: palette.sqColor,
              },
              { text: ")", color: palette.secondaryText },
            ];
            const widths = segments.map((s) => ctx.measureText(s.text).width);
            const totalW = widths.reduce((sum, w) => sum + w, 0);
            let segX = rightCursor - totalW;
            segments.forEach((seg, segIdx) => {
              ctx.fillStyle = seg.color;
              ctx.fillText(seg.text, segX, cy);
              segX += widths[segIdx]!;
            });
            rightCursor -= totalW + 5;
          } else {
            ctx.fillStyle = rowShortfall
              ? palette.shortfall
              : delta > 0
                ? palette.positive
                : palette.secondaryText;
            const deltaW = ctx.measureText(deltaStr).width;
            ctx.fillText(deltaStr, rightCursor - deltaW, cy);
            rightCursor -= deltaW + 5;
          }
        }

        if (hasRange) {
          ctx.font = `${isChanged || rowShortfall ? "700" : "400"} ${valFontSize}px ${fontFamily}`;
          const afterW = ctx.measureText(afterStr).width;
          ctx.fillStyle = rowShortfall ? palette.shortfall : res.color;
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
          ctx.fillStyle = res.color;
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

      if (index < items.length - 1) {
        const nextItem = items[index + 1]!;
        const connectorMidY = cursorY + connectorHeight / 2;
        drawContentDivider(cursorY);

        const connectorInfo = buildConnectorInfo(item, nextItem);
        drawHaloedDot(
          ctx,
          spineCenterX,
          connectorMidY,
          3,
          connectorInfo.muted ? palette.secondaryText : palette.savingDot,
          palette.canvasBg,
        );

        ctx.save();
        ctx.textBaseline = "middle";
        ctx.font = `600 12px ${fontFamily}`;
        ctx.fillStyle = connectorInfo.muted
          ? palette.secondaryText
          : palette.positive;
        const renderedPrimary = truncateText(
          ctx,
          connectorInfo.primary,
          contentDividerW,
        );
        ctx.fillText(renderedPrimary, colPortraitX, connectorMidY);

        if (connectorInfo.tail) {
          const tailX =
            colPortraitX + ctx.measureText(renderedPrimary).width + 7;
          const tailMaxW = colPortraitX + contentDividerW - tailX;
          if (tailMaxW > 40) {
            ctx.font = `400 11.5px ${fontFamily}`;
            ctx.fillStyle = palette.secondaryText;
            ctx.fillText(
              truncateText(ctx, connectorInfo.tail, tailMaxW),
              tailX,
              connectorMidY,
            );
          }
        }
        ctx.restore();

        cursorY += connectorHeight;
        drawContentDivider(cursorY);
      } else {
        drawContentDivider(cursorY);
      }
    });
  }

  // Wishlist grid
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
      for (let c = 0; c < wishlistCols; c += 1) {
        const idx = r * wishlistCols + c;
        const model = wishlistModels[idx];
        if (!model) continue;

        const cardW = wishlistCardWidthForIndex(idx);
        const x = padX + c * (wishlistHalfW + wishlistGap);
        drawSurface(ctx, palette, x, wlY, cardW, wishlistRowHeight, 4);

        ctx.font = `600 11px ${fontFamily}`;
        const tagW = Math.ceil(ctx.measureText(model.tagLabel).width + 26);
        const tagH = 20;
        const tagX = x + 12;
        const topRowCenterY = wlY + 18;
        const tagY = Math.round(topRowCenterY - tagH / 2);

        drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 4);
        ctx.fillStyle = model.isMustPull
          ? palette.goldTagBg
          : palette.maybeTagBg;
        ctx.fill();

        const tagColor = model.isMustPull
          ? palette.goldTagText
          : palette.maybeTagText;
        drawStar(
          ctx,
          tagX + 10,
          topRowCenterY,
          4.1,
          model.isMustPull,
          tagColor,
        );

        ctx.save();
        ctx.textBaseline = "middle";
        ctx.fillStyle = tagColor;
        ctx.fillText(model.tagLabel, tagX + 18, topRowCenterY);

        if (model.paidLabel) {
          const paidFont = `600 11px ${fontFamily}`;
          ctx.font = paidFont;
          const paidPillW = Math.ceil(
            ctx.measureText(model.paidLabel).width + 14,
          );
          drawPill(ctx, {
            x: x + cardW - 12 - paidPillW,
            centerY: topRowCenterY,
            width: paidPillW,
            height: tagH,
            text: model.paidLabel,
            font: paidFont,
            bg: palette.goldTagBg,
            fg: palette.goldTagText,
            opticalShiftY: 0,
          });
        }

        ctx.fillStyle = palette.primaryText;
        ctx.font = `500 13px ${fontFamily}`;
        ctx.fillText(model.title, tagX + tagW + 10, topRowCenterY);

        ctx.font = `400 11.5px ${fontFamily}`;
        ctx.fillStyle = palette.secondaryText;
        ctx.fillText(
          truncateText(ctx, model.dateStr, cardW - 24),
          tagX,
          wlY + wishlistRowHeight - 14,
        );
        ctx.restore();
      }
      wlY += wishlistRowHeight + wishlistGap;
    }
    cursorY = wlY - wishlistGap;
  }

  // Footer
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
