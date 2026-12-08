import { normaliseServantClassName } from "~/shared/featured-servants";
import { storedServantThumbnailUrl } from "./servant-storage-config.mjs";

export function servantThumbnailUrl(
  faceId: number | null | undefined,
): string | null {
  return faceId !== null &&
    faceId !== undefined &&
    Number.isSafeInteger(faceId) &&
    faceId > 0
    ? `https://static.atlasacademy.io/JP/Faces/f_${faceId}.png`
    : null;
}

export function withServantThumbnail<
  T extends {
    faceId?: number | null;
    thumbnailPath?: string | null;
    className?: string;
  },
>(
  servant: T,
): Omit<T, "faceId" | "thumbnailPath"> & { thumbnailUrl: string | null } {
  const { faceId, thumbnailPath, ...details } = servant;
  const mirrored = storedServantThumbnailUrl(
    process.env.IMAGE_STORAGE_URL,
    thumbnailPath,
  );
  const normalised =
    typeof details.className === "string"
      ? {
          ...details,
          className: normaliseServantClassName(details.className),
        }
      : details;
  return {
    ...normalised,
    thumbnailUrl: mirrored ?? servantThumbnailUrl(faceId),
  };
}
