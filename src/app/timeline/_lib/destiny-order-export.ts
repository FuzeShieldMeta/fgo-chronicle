import { formatPoolOddsPercent } from "~/shared/banner-format";

export interface DestinyOrderExportSlot {
  label: string;
  servantName: string | null;
  thumbnailUrl?: string | null;
}

export interface DestinyOrderExportOptions {
  campaignName: string;
  dateRange: string;
  paidSqCost: number;
  slots: readonly DestinyOrderExportSlot[];
  theme: "light" | "dark";
}

function loadImageWithTimeout(
  url: string,
  timeoutMs = 5000,
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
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

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

export async function exportDestinyOrderPng(
  options: DestinyOrderExportOptions,
): Promise<Blob> {
  const { campaignName, dateRange, paidSqCost, slots, theme } = options;
  const isDark = theme === "dark";
  const palette = isDark
    ? {
        bg: "#141e2b",
        surface: "#1c2a3c",
        surfaceLow: "#202e40",
        border: "#354357",
        text: "#e2e8f0",
        muted: "#b4bfcd",
        navy: "#162d47",
        gold: "#d6b66c",
      }
    : {
        bg: "#f4f5f7",
        surface: "#ffffff",
        surfaceLow: "#f5f5f5",
        border: "#d5d7da",
        text: "#191c20",
        muted: "#43474e",
        navy: "#24466f",
        gold: "#b88a28",
      };

  const count = slots.length;
  const cols = count === 9 ? 3 : count <= 4 ? Math.max(1, count) : 4;
  const rows = Math.ceil(count / cols);
  const pad = 28;
  const cardW = 196;
  const cardH = 112;
  const gap = 14;
  const headerH = 74;
  const summaryH = 44;
  const footerH = 40;
  const width = pad * 2 + cols * cardW + (cols - 1) * gap;
  const height =
    headerH + 2 + pad + summaryH + 16 + rows * cardH + (rows - 1) * gap + pad + footerH;

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.scale(scale, scale);

  // Background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Navy Swiss app bar + 2px gold rule
  ctx.fillStyle = palette.navy;
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = palette.gold;
  ctx.fillRect(0, headerH, width, 2);

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 20px system-ui, -apple-system, sans-serif";
  ctx.fillText(truncateText(ctx, campaignName, width - pad * 2), pad, 34);
  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.font = "500 12px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `Global schedule & summon planner · ${dateRange}`,
    pad,
    56,
  );

  // Summary strip
  const summaryY = headerH + 2 + pad;
  drawRoundedRect(ctx, pad, summaryY, width - pad * 2, summaryH, 4);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  const selectedCount = slots.filter((s) => s.servantName).length;
  const oddsText = formatPoolOddsPercent(count);
  ctx.fillStyle = palette.text;
  ctx.font = "700 13px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `${paidSqCost} Paid SQ · ${oddsText} per Servant · ${selectedCount} / ${count} slots selected`,
    pad + 14,
    summaryY + 27,
  );

  // Load portraits concurrently
  const images = await Promise.all(
    slots.map((slot) =>
      slot.thumbnailUrl
        ? loadImageWithTimeout(slot.thumbnailUrl)
        : Promise.resolve(null),
    ),
  );

  // Draw slot grid (centre last row cleanly for 7-slot 4+3 layout)
  const gridTop = summaryY + summaryH + 16;
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const itemsInRow = row === rows - 1 ? count - row * cols : cols;
    const rowWidth = itemsInRow * cardW + (itemsInRow - 1) * gap;
    const rowOffset = (width - pad * 2 - rowWidth) / 2;
    const x = pad + rowOffset + col * (cardW + gap);
    const y = gridTop + row * (cardH + gap);
    const slot = slots[i]!;

    drawRoundedRect(ctx, x, y, cardW, cardH, 4);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = slot.servantName ? palette.gold : palette.border;
    ctx.lineWidth = slot.servantName ? 1.5 : 1;
    ctx.stroke();

    // Class slot header
    ctx.fillStyle = palette.muted;
    ctx.font = "700 11px system-ui, -apple-system, sans-serif";
    ctx.fillText(truncateText(ctx, slot.label.toUpperCase(), cardW - 24), x + 12, y + 22);

    // Portrait box
    const thumbX = x + 12;
    const thumbY = y + 34;
    const thumbSize = 62;
    drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 4);
    ctx.fillStyle = palette.surfaceLow;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    const img = images[i];
    if (img) {
      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 4);
      ctx.clip();
      ctx.drawImage(img, thumbX, thumbY, thumbSize, thumbSize);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.muted;
      ctx.font = "700 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        slot.servantName ? slot.servantName.slice(0, 2).toUpperCase() : "—",
        thumbX + thumbSize / 2,
        thumbY + thumbSize / 2 + 5,
      );
      ctx.textAlign = "left";
    }

    // Servant name
    ctx.fillStyle = slot.servantName ? palette.text : palette.muted;
    ctx.font = slot.servantName
      ? "600 12px system-ui, -apple-system, sans-serif"
      : "500 12px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      truncateText(ctx, slot.servantName ?? "Unselected", cardW - 94),
      thumbX + thumbSize + 10,
      thumbY + 36,
    );
  }

  // Footer
  ctx.fillStyle = palette.muted;
  ctx.font = "500 11px system-ui, -apple-system, sans-serif";
  ctx.fillText("fgochronicle.com · Unofficial FGO Global planner", pad, height - 16);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode PNG."));
    }, "image/png");
  });
}
