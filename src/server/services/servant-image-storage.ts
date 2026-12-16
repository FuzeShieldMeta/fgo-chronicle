import { createHash } from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import {
  servantAssets,
  isServantThumbnailPath,
} from "../../shared/servant-assets-config.mjs";
import {
  servantThumbnailBucket,
  storedServantThumbnailUrl,
  servantStorageOrigin,
} from "./servant-storage-config.mjs";

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const RIFF_SIGNATURE = Buffer.from("52494646", "hex");
const WEBP_SIGNATURE = Buffer.from("57454250", "hex");

async function readResponseBytes(response: Response): Promise<Buffer> {
  if (!response.ok || !response.body)
    throw new Error("Thumbnail download failed.");
  const declared = response.headers.get("content-length");
  if (declared && Number(declared) > servantAssets.maxBytes) {
    await response.body.cancel();
    throw new Error("Thumbnail exceeds the byte limit.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > servantAssets.maxBytes)
        throw new Error("Thumbnail exceeds the byte limit.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function isWebpSignature(bytes: Buffer): boolean {
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).equals(RIFF_SIGNATURE) &&
    bytes.subarray(8, 12).equals(WEBP_SIGNATURE)
  );
}

async function decodeValidatedImage(
  bytes: Buffer,
  allowedFormats: readonly ("png" | "webp")[],
) {
  const isPng = bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
  const isWebp = isWebpSignature(bytes);
  if (
    (!isPng || !allowedFormats.includes("png")) &&
    (!isWebp || !allowedFormats.includes("webp"))
  ) {
    throw new Error("Invalid servant PNG.");
  }
  const image = sharp(bytes, {
    limitInputPixels: servantAssets.maxDimension ** 2,
  });
  const metadata = await image.metadata();
  if (
    !metadata.format ||
    !(allowedFormats as readonly string[]).includes(metadata.format) ||
    !metadata.width ||
    !metadata.height ||
    metadata.width > servantAssets.maxDimension ||
    metadata.height > servantAssets.maxDimension ||
    (metadata.pages ?? 1) !== 1
  ) {
    throw new Error("Invalid servant PNG.");
  }
  // Decode as well as inspect the header, so corrupt/truncated files cannot be published.
  await image.raw().toBuffer();
  return { bytes, format: metadata.format as "png" | "webp" };
}

export async function readServantPng(response: Response) {
  const bytes = await readResponseBytes(response);
  await decodeValidatedImage(bytes, ["png"]);
  return bytes;
}

export async function readServantImage(response: Response) {
  const bytes = await readResponseBytes(response);
  return decodeValidatedImage(bytes, ["png", "webp"]);
}

export async function readServantImageAsPng(response: Response) {
  const { bytes, format } = await readServantImage(response);
  if (format === "png") return bytes;
  return sharp(bytes, {
    limitInputPixels: servantAssets.maxDimension ** 2,
  })
    .png()
    .toBuffer();
}

export async function encodeServantThumbnailWebp(bytes: Buffer) {
  return sharp(bytes, {
    limitInputPixels: servantAssets.maxDimension ** 2,
  })
    .resize(
      servantAssets.thumbnailDimension,
      servantAssets.thumbnailDimension,
      {
        fit: "inside",
        withoutEnlargement: true,
      },
    )
    .webp({ quality: servantAssets.webpQuality, effort: 6 })
    .toBuffer();
}

export async function downloadServantFace(faceId: number, fetcher = fetch) {
  if (!Number.isSafeInteger(faceId) || faceId <= 0)
    throw new Error("Invalid face ID.");
  return readServantPng(
    await fetcher(`https://static.atlasacademy.io/JP/Faces/f_${faceId}.png`, {
      redirect: "error",
      signal: AbortSignal.timeout(servantAssets.timeoutMs),
    }),
  );
}

export type ServantImageStore = {
  prepare?: () => Promise<void>;
  upload: (path: string, bytes: Buffer) => Promise<{ reused: boolean }>;
};

// This module belongs only to server services; clients receive public URLs, never this key.
export function createServantImageStore(
  settings: {
    IMAGE_STORAGE_URL?: string;
    IMAGE_STORAGE_SECRET_KEY?: string;
  } = {
    IMAGE_STORAGE_URL: process.env.IMAGE_STORAGE_URL,
    IMAGE_STORAGE_SECRET_KEY: process.env.IMAGE_STORAGE_SECRET_KEY,
  },
): ServantImageStore | null {
  if (!settings.IMAGE_STORAGE_URL || !settings.IMAGE_STORAGE_SECRET_KEY)
    return null;
  const origin = servantStorageOrigin(settings.IMAGE_STORAGE_URL)!;
  const timedFetch: typeof fetch = (input, init) =>
    fetch(input, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(servantAssets.timeoutMs),
    });
  const client = createClient(origin, settings.IMAGE_STORAGE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: timedFetch },
  });
  const bucket = client.storage.from(servantThumbnailBucket);
  let ready: Promise<void> | undefined;
  const prepare = () =>
    (ready ??= (async () => {
      const { data, error } = await client.storage.getBucket(
        servantThumbnailBucket,
      );
      if (error || !data?.public)
        throw new Error("Public thumbnail bucket is unavailable.");
    })());
  return {
    prepare,
    async upload(path, bytes) {
      if (!isServantThumbnailPath(path))
        throw new Error("Invalid thumbnail object path.");
      await prepare();
      const contentType = path.endsWith(".webp") ? "image/webp" : "image/png";
      const { error } = await bucket.upload(path, bytes, {
        contentType,
        cacheControl: String(servantAssets.cacheSeconds),
        upsert: false,
      });
      if (!error) return { reused: false };
      if (
        !("statusCode" in error) ||
        !["409", "400"].includes(String(error.statusCode))
      )
        throw new Error("Thumbnail Storage upload failed.");
      // A retry may find the object left by an earlier successful upload. Verify it.
      const { bytes: existing } = await readServantImage(
        await timedFetch(storedServantThumbnailUrl(origin, path)!),
      );
      if (!existing.equals(bytes))
        throw new Error("Existing thumbnail object does not match.");
      return { reused: true };
    },
  };
}

export function servantImagePath(
  faceId: number,
  bytes: Buffer,
  format: "webp" | "png" = "webp",
) {
  return `faces/${faceId}/${createHash("sha256").update(bytes).digest("hex")}.${format}`;
}
