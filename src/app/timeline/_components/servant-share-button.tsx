"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { copyTextWithFallback } from "~/app/_lib/clipboard";
import { servantPath } from "~/shared/servant-slug";

export type ServantShareButtonProps = {
  servantId: number;
  servantName: string;
  displayName?: string;
  variant?: "icon" | "pill";
  label?: string;
  className?: string;
};

async function copyUrlWithFallback(
  url: string,
  servantName: string,
): Promise<boolean> {
  if (await copyTextWithFallback(url)) return true;

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title: `${servantName} - FGO NA Banners`,
        url,
      });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export function ServantShareButton({
  servantId,
  servantName,
  displayName,
  variant = "icon",
  label = "Share",
  className,
}: ServantShareButtonProps) {
  const { formatServantName } = useCommunitySpellings();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accessibleName = displayName ?? formatServantName(servantName);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = origin
      ? new URL(servantPath(servantId, servantName), origin).toString()
      : servantPath(servantId, servantName);

    const copied = await copyUrlWithFallback(url, accessibleName);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    setStatus(copied ? "copied" : "failed");
    timerRef.current = setTimeout(() => {
      setStatus("idle");
      timerRef.current = null;
    }, 1800);
  };

  const isCopied = status === "copied";
  const ariaLabel = isCopied
    ? `Copied ${accessibleName} banners link`
    : `Copy link to ${accessibleName} upcoming banners`;

  return (
    <>
      <button
        type="button"
        className={
          className
            ? `servant-share-button ${className}`
            : "servant-share-button"
        }
        data-variant={variant}
        data-copied={isCopied ? "true" : undefined}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={(event) => void handleClick(event)}
      >
        {isCopied ? (
          <svg
            className="servant-share-icon"
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3.25 8.5 6.5 11.75 12.75 4.75" />
          </svg>
        ) : (
          <svg
            className="servant-share-icon"
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6.75 9.25 9.25 6.75" />
            <path d="M8.75 11.25 7.25 12.75a2.5 2.5 0 0 1-3.5-3.5l1.5-1.5" />
            <path d="M7.25 4.75 8.75 3.25a2.5 2.5 0 0 1 3.5 3.5l-1.5 1.5" />
          </svg>
        )}
        {variant === "pill" ? <span>{isCopied ? "Copied" : label}</span> : null}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {isCopied
          ? `Copied ${accessibleName} banners link`
          : status === "failed"
            ? `Could not copy ${accessibleName} banners link`
            : ""}
      </span>
    </>
  );
}
