import { normaliseServantClassName } from "~/shared/featured-servants";
import { formatPoolOddsPercent } from "~/shared/banner-format";
import {
  assertCanvasReadbackUnblocked,
  drawCoverImage,
  loadExportImage,
  resolveExportFontFamily,
  truncateCanvasText as truncateText,
} from "./canvas-export-utils";

export interface DestinyOrderExportSlot {
  label: string;
  servantName: string | null;
  thumbnailUrl?: string | null;
}

export interface DestinyOrderExportOptions {
  campaignName: string;
  dateRange: string;
  slots: readonly DestinyOrderExportSlot[];
  theme: "light" | "dark";
  paidSqCost?: number;
  generatedAtLabel?: string;
}

type ExportPalette = {
  appBarNavy: string;
  appBarGold: string;
  canvasBg: string;
  surfaceL2: string;
  divider: string;
  primaryText: string;
  secondaryText: string;
  paidRail: string;
  goldTagBg: string;
  goldTagText: string;
  brandLink: string;
};

const darkPalette: ExportPalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#0c1424",
  surfaceL2: "#1a2942",
  divider: "#2a3f5f",
  primaryText: "#f1f5f9",
  secondaryText: "#94a3b8",
  paidRail: "#fbbf24",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#f3d284",
  brandLink: "#7dd3fc",
};

const lightPalette: ExportPalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#f6f7f9",
  surfaceL2: "#f8fafd",
  divider: "#cbd5e1",
  primaryText: "#0f172a",
  secondaryText: "#475569",
  paidRail: "#b45309",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#92400e",
  brandLink: "#1d3b66",
};

export function destinyOrderExportFilename(
  campaignName: string,
  year: number,
): string {
  const lower = campaignName.toLowerCase();
  const variant = lower.includes("extra")
    ? "extra-classes"
    : lower.includes("seven")
      ? "seven-classes"
      : lower.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "lineup";
  return `fgo-chronicle-destiny-order-${variant}-${year}.png`;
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
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function wrapTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  if (ctx.measureText(text).width <= maxWidth) return [text];

  const tokens = text.split(/(?<=[-\s/=])/).filter(Boolean);
  if (tokens.length > 1) {
    let line1 = "";
    let splitIdx = 0;
    for (let i = 0; i < tokens.length; i++) {
      const candidate = line1 + tokens[i]!;
      if (ctx.measureText(candidate.trimEnd()).width <= maxWidth) {
        line1 = candidate;
        splitIdx = i + 1;
      } else {
        break;
      }
    }
    if (line1.trim().length > 0 && splitIdx < tokens.length) {
      const line2 = tokens.slice(splitIdx).join("").trim();
      return [line1.trimEnd(), truncateText(ctx, line2, maxWidth)];
    }
  }

  let split = text.length;
  while (split > 1 && ctx.measureText(text.slice(0, split)).width > maxWidth) {
    split--;
  }
  return [
    text.slice(0, split).trimEnd(),
    truncateText(ctx, text.slice(split).trimStart(), maxWidth),
  ];
}

export async function exportDestinyOrderPng(
  options: DestinyOrderExportOptions,
): Promise<Blob> {
  const {
    campaignName,
    dateRange,
    slots,
    theme,
    paidSqCost = 30,
    generatedAtLabel,
  } = options;
  assertCanvasReadbackUnblocked();
  const palette = theme === "dark" ? darkPalette : lightPalette;
  const fontFamily = await resolveExportFontFamily(14);

  const width = 920;
  const padX = 28;
  const padY = 24;
  const bottomPad = 8;
  const innerW = width - padX * 2;
  const headerHeight = 56;
  const campaignHeaderHeight = 56;
  const footerHeight = 40;
  const cols = slots.length === 1 ? 1 : 2;
  const colGap = 28;
  const colW = cols === 2 ? (innerW - colGap) / 2 : innerW;
  const rowHeight = 82;
  const rows = Math.ceil(slots.length / cols);

  const height =
    headerHeight +
    padY +
    campaignHeaderHeight +
    rows * rowHeight +
    bottomPad +
    footerHeight;

  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.style.fontVariantNumeric = "tabular-nums";
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable.");
  ctx.scale(dpr, dpr);

  const [logoImg, ...portraitImages] = await Promise.all([
    loadExportImage("/chronicle-mark.svg"),
    ...slots.map((slot) =>
      slot.thumbnailUrl
        ? loadExportImage(slot.thumbnailUrl)
        : Promise.resolve(null),
    ),
  ]);

  // Canvas background
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, width, height);

  // ============================================================================
  // Top App Bar (56px, matching Pull Plan PNG)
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
  // Unboxed Swiss Campaign Header + Metadata Line
  // ============================================================================
  let cursorY = headerHeight + padY;
  const titleY = cursorY + 10;
  const metaY = cursorY + 36;
  const selectedCount = slots.filter((s) => s.servantName !== null).length;
  const oddsLabel = formatPoolOddsPercent(slots.length);

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.secondaryText;
  ctx.font = `400 13px ${fontFamily}`;
  const dateW = ctx.measureText(dateRange).width;
  ctx.textAlign = "right";
  ctx.fillText(dateRange, width - padX, titleY);

  ctx.textAlign = "left";
  ctx.fillStyle = palette.primaryText;
  ctx.font = `700 16px ${fontFamily}`;
  ctx.fillText(
    truncateText(ctx, campaignName, Math.max(120, innerW - dateW - 16)),
    padX,
    titleY,
  );

  // Compact metadata line: Paid SQ amber chip + selection & odds
  const paidChipText = `${paidSqCost} Paid SQ`;
  ctx.font = `700 11.5px ${fontFamily}`;
  const paidChipW = Math.ceil(ctx.measureText(paidChipText).width + 14);
  const paidChipH = 20;
  const paidChipY = Math.round(metaY - paidChipH / 2);
  drawRoundedRect(ctx, padX, paidChipY, paidChipW, paidChipH, 4);
  ctx.fillStyle = palette.goldTagBg;
  ctx.fill();
  ctx.fillStyle = palette.goldTagText;
  ctx.textAlign = "center";
  ctx.fillText(paidChipText, padX + paidChipW / 2, metaY);

  ctx.textAlign = "left";
  ctx.fillStyle = palette.secondaryText;
  ctx.font = `600 12.5px ${fontFamily}`;
  ctx.fillText(
    `${selectedCount} / ${slots.length} selected · 1 guaranteed · ${oddsLabel} each`,
    padX + paidChipW + 10,
    metaY,
  );
  ctx.restore();

  cursorY += campaignHeaderHeight;

  // Top hairline rule above Swiss rail grid
  ctx.fillStyle = palette.divider;
  ctx.fillRect(padX, cursorY, innerW, 1);

  // ============================================================================
  // Flat Swiss Hairline Grid (CLASS | 2px amber rail | 4px portrait + name)
  // ============================================================================
  const classRailW = 120;
  const portraitSize = 60;

  for (let row = 0; row < rows; row++) {
    const rowY = cursorY + row * rowHeight;
    const rowMidY = rowY + rowHeight / 2;
    const startIdx = row * cols;
    const itemsInRow = Math.min(cols, slots.length - startIdx);

    for (let col = 0; col < itemsInRow; col++) {
      const idx = startIdx + col;
      const slot = slots[idx]!;
      const isSingleCentered = cols === 2 && itemsInRow === 1;
      const cellX = isSingleCentered
        ? padX + (innerW - colW) / 2
        : padX + col * (colW + colGap);

      // Column 1: Class Rail (~110px, 2px solid Paid SQ amber right border)
      const railBorderX = Math.round(cellX + classRailW);
      ctx.fillStyle = palette.paidRail;
      ctx.fillRect(railBorderX, rowY + 11, 2, rowHeight - 22);

      const displayLabel = normaliseServantClassName(slot.label).toUpperCase();
      ctx.save();
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = palette.secondaryText;
      ctx.font = `600 12px ${fontFamily}`;
      ctx.fillText(
        truncateText(ctx, displayLabel, classRailW - 16),
        railBorderX - 12,
        rowMidY,
      );
      ctx.restore();

      // Column 2: Portrait (60x60, 4px radius, 1px subtle border)
      const portraitX = railBorderX + 14;
      const portraitY = Math.round(rowMidY - portraitSize / 2);
      drawRoundedRect(ctx, portraitX, portraitY, portraitSize, portraitSize, 4);
      ctx.fillStyle = palette.surfaceL2;
      ctx.fill();

      const img = portraitImages[idx];
      if (img) {
        ctx.save();
        drawRoundedRect(
          ctx,
          portraitX,
          portraitY,
          portraitSize,
          portraitSize,
          4,
        );
        ctx.clip();
        drawCoverImage(
          ctx,
          img,
          portraitX,
          portraitY,
          portraitSize,
          portraitSize,
        );
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = palette.secondaryText;
        ctx.font = `700 14px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          slot.servantName ? slot.servantName.slice(0, 2).toUpperCase() : "-",
          portraitX + portraitSize / 2,
          portraitY + portraitSize / 2,
        );
        ctx.restore();
      }

      drawRoundedRect(ctx, portraitX, portraitY, portraitSize, portraitSize, 4);
      ctx.strokeStyle = palette.divider;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Column 3: Servant Name (15px bold, up to 2 lines)
      const nameX = portraitX + portraitSize + 14;
      const nameMaxW = cellX + colW - nameX - 4;
      const nameText = slot.servantName ?? "Unselected";

      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = slot.servantName
        ? palette.primaryText
        : palette.secondaryText;
      ctx.font = slot.servantName
        ? `700 15px ${fontFamily}`
        : `500 14px ${fontFamily}`;
      const lines = wrapTwoLines(ctx, nameText, nameMaxW);
      if (lines.length === 1) {
        ctx.fillText(lines[0]!, nameX, rowMidY);
      } else {
        ctx.fillText(lines[0]!, nameX, rowMidY - 10);
        ctx.fillText(lines[1]!, nameX, rowMidY + 10);
      }
      ctx.restore();
    }

    // Internal 1px horizontal hairline divider between rows (omit closing rule above footer)
    if (row < rows - 1) {
      ctx.fillStyle = palette.divider;
      ctx.fillRect(padX, rowY + rowHeight, innerW, 1);
    }
  }

  // ============================================================================
  // Footer Bar (Height: 40px, 1px top hairline divider)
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
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode Destiny Order PNG."));
    }, "image/png");
  });
}
