"use client";

import {
  normaliseFandomWikiUrl,
  officialNaNoticeUrl,
} from "~/shared/fandom-wiki.mjs";

export function ExternalReferenceLinks({
  name,
  status,
  wikiUrl,
  officialSourceUrl,
  className,
}: {
  name: string;
  status: "OFFICIAL" | "CURATED" | "PROJECTED";
  wikiUrl?: string | null;
  officialSourceUrl?: string | null;
  className?: string;
}) {
  const noticeUrl =
    status === "OFFICIAL" ? officialNaNoticeUrl(officialSourceUrl) : null;
  const wiki = normaliseFandomWikiUrl(wikiUrl);

  if (!noticeUrl && !wiki) return null;

  return (
    <div
      className={`timeline-external-refs${className ? ` ${className}` : ""}`}
    >
      {noticeUrl ? (
        <a
          className="timeline-external-ref-link"
          href={noticeUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${name} - Official notice (opens in a new tab)`}
        >
          Official notice <span aria-hidden="true">↗</span>
        </a>
      ) : null}
      {wiki ? (
        <a
          className="timeline-external-ref-link"
          href={wiki}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${name} - FGO Fandom Wiki (opens in a new tab)`}
        >
          Fandom Wiki <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </div>
  );
}
