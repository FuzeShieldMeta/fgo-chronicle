"use client";

import type { ReactNode } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { buildServantAliasSubtitle } from "~/shared/community-spellings";

export function ServantDisplayHeading({
  officialName,
  aliases,
  meta,
}: {
  officialName: string;
  aliases: readonly string[];
  meta: ReactNode;
}) {
  const { formatServantName } = useCommunitySpellings();
  const displayName = formatServantName(officialName);
  const subtitle = buildServantAliasSubtitle({
    officialName,
    displayName,
    aliases,
    maxAliases: 4,
  });

  return (
    <div className="servant-header-titles">
      <h1>{displayName}</h1>
      {meta}
      {subtitle ? <p className="servant-header-aliases">{subtitle}</p> : null}
    </div>
  );
}

export function ServantDisplayName({ officialName }: { officialName: string }) {
  const { formatServantName } = useCommunitySpellings();
  return <>{formatServantName(officialName)}</>;
}
