export class CanvasExportBlockedError extends Error {
  constructor(
    message = "Image export was blocked by your browser's canvas fingerprinting protection. Allow canvas image data for this site in your browser privacy settings and try again.",
  ) {
    super(message);
    this.name = "CanvasExportBlockedError";
  }
}

export function formatCanvasExportError(
  error: unknown,
  fallback: string,
): string {
  if (error instanceof CanvasExportBlockedError) {
    return error.message;
  }
  return fallback;
}

export async function resolveExportFontFamily(
  fontSizePx = 16,
): Promise<string> {
  const fallback = 'Roboto, "Noto Sans", system-ui, sans-serif';
  if (typeof window === "undefined") return fallback;
  const cssVar = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-roboto")
    .trim();
  const family = cssVar ? `${cssVar}, ${fallback}` : fallback;
  if (document.fonts) {
    const primary = cssVar || "Roboto";
    await Promise.all(
      [400, 500, 600, 700].map((weight) =>
        document.fonts
          .load(`${weight} ${fontSizePx}px ${primary}`)
          .catch(() => []),
      ),
    );
  }
  return family;
}

const PROBE_SIZE = 32;
const PROBE_TOLERANCE = 16;
const PROBE_TOP_RGBA = [29, 59, 102, 255] as const;
const PROBE_BOTTOM_RGBA = [212, 169, 78, 255] as const;

/**
 * Verifies that 2D canvas pixel readback returns the drawn pixels rather than
 * a browser anti-fingerprinting placeholder (such as vertical stripe noise).
 */
export function assertCanvasReadbackUnblocked(
  renderedCanvas?: HTMLCanvasElement,
): void {
  if (typeof document === "undefined") return;
  const probe = document.createElement("canvas");
  probe.width = PROBE_SIZE;
  probe.height = PROBE_SIZE;
  const ctx = probe.getContext("2d");
  if (!ctx || typeof ctx.getImageData !== "function") return;

  ctx.fillStyle = "#1d3b66";
  ctx.fillRect(0, 0, PROBE_SIZE, PROBE_SIZE / 2);
  ctx.fillStyle = "#d4a94e";
  ctx.fillRect(0, PROBE_SIZE / 2, PROBE_SIZE, PROBE_SIZE / 2);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, PROBE_SIZE, PROBE_SIZE).data;
  } catch {
    throw new CanvasExportBlockedError();
  }

  if (data.length < PROBE_SIZE * PROBE_SIZE * 4) return;

  const samples: ReadonlyArray<{
    x: number;
    y: number;
    expected: readonly [number, number, number, number];
  }> = [
    { x: 8, y: 8, expected: PROBE_TOP_RGBA },
    { x: 24, y: 8, expected: PROBE_TOP_RGBA },
    { x: 8, y: 24, expected: PROBE_BOTTOM_RGBA },
    { x: 24, y: 24, expected: PROBE_BOTTOM_RGBA },
  ];

  for (const { x, y, expected } of samples) {
    const offset = (y * PROBE_SIZE + x) * 4;
    for (let channel = 0; channel < 4; channel += 1) {
      const actual = data[offset + channel] ?? 0;
      if (Math.abs(actual - expected[channel]!) > PROBE_TOLERANCE) {
        throw new CanvasExportBlockedError();
      }
    }
  }

  if (renderedCanvas) {
    const renderedCtx = renderedCanvas.getContext("2d");
    if (renderedCtx && typeof renderedCtx.getImageData === "function") {
      let corner: Uint8ClampedArray;
      try {
        corner = renderedCtx.getImageData(4, 4, 1, 1).data;
      } catch {
        throw new CanvasExportBlockedError();
      }
      if (corner.length >= 4) {
        for (let channel = 0; channel < 4; channel += 1) {
          const actual = corner[channel] ?? 0;
          if (Math.abs(actual - PROBE_TOP_RGBA[channel]!) > PROBE_TOLERANCE) {
            throw new CanvasExportBlockedError();
          }
        }
      }
    }
  }
}

function isSameOriginUrl(src: string): boolean {
  if (src.startsWith("/")) return !src.startsWith("//");
  if (typeof window === "undefined") return false;
  try {
    return (
      new URL(src, window.location.origin).origin === window.location.origin
    );
  } catch {
    return false;
  }
}

function loadImageElement(
  src: string,
  crossOrigin: "" | "anonymous" | "use-credentials" | null,
  timeoutMs: number,
  onSettled?: () => void,
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      onSettled?.();
      resolve(result);
    };
    const timer = window.setTimeout(
      () => finish(null),
      Math.max(100, timeoutMs),
    );
    const img = new Image();
    if (crossOrigin !== null) {
      img.crossOrigin = crossOrigin;
    }
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

/**
 * Loads an image cleanly for untainted 2D canvas drawing:
 * - Same-origin assets include credentials so authenticated/protected preview
 *   deployments still return the brand logo and resource icons.
 * - Cross-origin Servant portraits bypass non-CORS HTTP cache entries with
 *   `cache: "no-store"` so already-viewed portraits do not fail CORS checks.
 */
export async function loadExportImage(
  src: string,
  timeoutMs = 5000,
): Promise<HTMLImageElement | null> {
  const sameOrigin = isSameOriginUrl(src);
  const startedAt = Date.now();

  if (
    typeof fetch === "function" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function"
  ) {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = window.setTimeout(() => controller?.abort(), timeoutMs);
    try {
      const response = await fetch(
        src,
        sameOrigin
          ? {
              credentials: "include",
              signal: controller?.signal,
            }
          : {
              mode: "cors",
              credentials: "omit",
              cache: "no-store",
              signal: controller?.signal,
            },
      );
      window.clearTimeout(timer);
      if (!response.ok) return null;
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const remaining = Math.max(250, timeoutMs - (Date.now() - startedAt));
      return await loadImageElement(objectUrl, null, remaining, () => {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(objectUrl);
        }
      });
    } catch {
      window.clearTimeout(timer);
      if (controller?.signal.aborted) {
        return null;
      }
      // Fall back to direct Image loading (e.g., jsdom environments without
      // relative fetch support).
    }
  }

  const remaining = Math.max(250, timeoutMs - (Date.now() - startedAt));
  return loadImageElement(
    src,
    sameOrigin ? "use-credentials" : "anonymous",
    remaining,
  );
}

export function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}…`;
}

export function drawRoundedRect(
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

export function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  errorMessage = "Could not encode PNG export.",
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(errorMessage));
    }, "image/png");
  });
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const nw = img.naturalWidth || w;
  const nh = img.naturalHeight || h;
  const scale = Math.max(w / nw, h / nh);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (nw - sw) / 2;
  const sy = (nh - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
