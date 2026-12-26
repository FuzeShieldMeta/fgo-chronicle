"use client";

import Image from "next/image";
import { useState } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { normaliseServantClassName } from "~/shared/featured-servants";

function servantInitials(name?: string | null): string {
  if (!name) return "?";
  const parts = name
    .replace(/\(.*?\)/g, " ")
    .trim()
    .split(/[\s\-·]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

function ServantThumbnailFallback({ name }: { name?: string | null }) {
  const { formatServantName } = useCommunitySpellings();
  const displayName = name ? formatServantName(name) : name;
  return (
    <span className="servant-thumbnail-fallback">
      {servantInitials(displayName)}
    </span>
  );
}

export function ServantThumbnail({
  url,
  name,
  size,
  priority,
  eager = false,
  responsive = false,
}: {
  url?: string | null;
  name?: string | null;
  size: number;
  priority?: "low" | "auto";
  eager?: boolean;
  responsive?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const hasImage = Boolean(url && failedUrl !== url);
  const isLoading = hasImage && loadedUrl !== url;
  const showFallback = !hasImage;
  return (
    <span
      className="servant-thumbnail"
      data-loading={isLoading ? "true" : "false"}
      data-fallback={showFallback ? "true" : undefined}
      aria-hidden="true"
      style={responsive ? undefined : { width: size, height: size }}
    >
      {hasImage && url ? (
        <Image
          src={url}
          alt=""
          width={size}
          height={size}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={priority === "low" ? "low" : undefined}
          onLoad={() => setLoadedUrl(url)}
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <ServantThumbnailFallback name={name} />
      )}
    </span>
  );
}

export function ServantIdentity({
  name,
  className,
  rarity,
  thumbnailUrl,
  size,
  highlighted = false,
}: {
  name: string;
  className?: string;
  rarity?: number | null;
  thumbnailUrl?: string | null;
  size: number;
  highlighted?: boolean;
}) {
  const displayClassName = normaliseServantClassName(className);
  return (
    <>
      <ServantThumbnail url={thumbnailUrl} name={name} size={size} />
      <span className="timeline-servant-description">
        {highlighted ? <strong>{name}</strong> : <span>{name}</span>}
        {rarity || displayClassName ? (
          <small className="timeline-plans-servant-meta">
            {rarity ? (
              <span className="timeline-rarity-tag" data-rarity={rarity}>
                ★{rarity}
              </span>
            ) : null}
            {displayClassName ? <span>{displayClassName}</span> : null}
          </small>
        ) : null}
      </span>
    </>
  );
}
