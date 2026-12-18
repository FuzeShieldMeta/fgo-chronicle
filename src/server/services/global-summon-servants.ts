import { sha256Json } from "./evidence-hash";
import {
  GLOBAL_SUMMON_SECTION_LIMITS,
  SERVANT_CATALOGUE_LIMITS,
} from "../../shared/global-reconciliation-config";
import {
  servantClassKey,
  servantClassLabels,
} from "../../shared/servant-class.mjs";
import {
  lookupServantName,
  servantNameIndex,
  type ServantCatalogueEntry,
} from "./servant-name-lookup";
import type { parsePublisherAnnouncement } from "./global-announcement-parser";
import { previewStandardBannerRoster } from "./banner-roster";

type Article = ReturnType<typeof parsePublisherAnnouncement>;
type Section = NonNullable<Article["summonSections"]>[number];

export function isGlobalSummonNotice(article: Article) {
  return (
    !!article.summonFormatEvidence ||
    (article.summonSections?.length ?? 0) > 0 ||
    article.periods.some((period) => period.kind === "SUMMON") ||
    ((article.summonScheduleImageUrls?.length ?? 0) > 0 &&
      /\bsummon\b/iu.test(article.name))
  );
}

export function globalSummonFormatIssues(article: Article) {
  const evidence = article.summonFormatEvidence;
  return [
    ...(evidence?.contradictoryFormat
      ? ["CONFLICTING_SUMMON_FORMAT_CLAIMS"]
      : []),
    ...(evidence?.restricted ? ["RESTRICTED_SUMMON_UNSUPPORTED"] : []),
    ...(evidence?.rotating ? ["ROTATING_PICKUP_UNSUPPORTED"] : []),
    ...(evidence?.claimLimitExceeded ? ["SUMMON_CLAIM_LIMIT_EXCEEDED"] : []),
  ];
}

export function automaticGlobalSummonIssues(article: Article) {
  const issues = globalSummonFormatIssues(article);
  const sections = article.summonSections ?? [];
  const evidence = article.summonFormatEvidence;
  const explicitSinglePickup =
    sections.length === 1 && sections[0]?.explicitSinglePickup === true;
  if (
    !sections.length ||
    sections.some(
      (section) =>
        (!section.sourceSectionId && !explicitSinglePickup) ||
        section.issues.length ||
        !section.startsAt ||
        !section.endsAt,
    )
  )
    issues.push("EXPLICIT_PICKUP_TABLE_REQUIRED");
  if (
    article.summonScheduleImageUrls?.length &&
    issues.includes("EXPLICIT_PICKUP_TABLE_REQUIRED")
  )
    issues.push("IMAGE_SCHEDULE_UNINTERPRETED");
  if (!evidence?.standardElevenSummon || !evidence.freeQuartzAndTickets)
    issues.push("ORDINARY_SUMMON_EVIDENCE_REQUIRED");
  const counts = evidence?.declaredCounts;
  if (
    !(explicitSinglePickup && counts?.length === 0) &&
    (counts?.length !== 1 ||
      counts[0]?.pickups !== sections.length ||
      counts[0]?.servants !==
        sections.reduce(
          (total, section) => total + section.rawServants.length,
          0,
        ))
  )
    issues.push("COMPLETE_PICKUP_COUNTS_REQUIRED");
  if (article.issues.some((issue) => issue !== "UNEXTRACTED_DATE_CONTEXT"))
    issues.push("ARTICLE_REQUIRES_REVIEW");
  if (evidence?.unresolvedDates) issues.push("UNRESOLVED_PICKUP_DATE_CONTEXT");
  return issues;
}
export type GlobalSummonCatalogueEntry = {
  id: number;
  name: string;
  className: string;
  rarity: number | null;
  atlasNaAvailable: boolean | null;
  aliases?: readonly string[];
};
export type GlobalSummonCatalogue = ReadonlyMap<
  number,
  Omit<GlobalSummonCatalogueEntry, "id">
>;

export function bindGlobalSummonCatalogue(
  stored: readonly GlobalSummonCatalogueEntry[],
  source: GlobalSummonCatalogue | undefined,
) {
  return stored.map((servant) => {
    const canonical = source?.get(servant.id);
    return canonical?.aliases?.length &&
      canonical.name === servant.name &&
      servantClassKey(canonical.className) ===
        servantClassKey(servant.className) &&
      canonical.rarity === servant.rarity &&
      canonical.atlasNaAvailable === servant.atlasNaAvailable
      ? { ...servant, aliases: canonical.aliases }
      : servant;
  });
}

export function resolveGlobalSummonServants(
  sections: readonly Section[],
  catalogue: readonly GlobalSummonCatalogueEntry[],
) {
  if (
    catalogue.length > SERVANT_CATALOGUE_LIMITS.maxRecords ||
    sections.some(
      (section) =>
        section.rawServants.length > GLOBAL_SUMMON_SECTION_LIMITS.maxMembers,
    )
  )
    throw new Error("Global servant matching limit exceeded.");
  const rows = catalogue
    .map(({ id, name, className, rarity, atlasNaAvailable, aliases }) => ({
      id,
      name,
      className,
      rarity,
      atlasNaAvailable,
      ...(aliases?.length ? { aliases: [...new Set(aliases)].sort() } : {}),
    }))
    .sort((a, b) => a.id - b.id);
  const contentHash = sha256Json(rows);
  const names = servantNameIndex(
    rows.flatMap((servant) =>
      servant.rarity === null
        ? []
        : [
            {
              collectionNo: servant.id,
              name: servant.name,
              originalName: servant.name,
              className: servant.className,
              rarity: servant.rarity,
              aliases: [
                ...(servant.aliases ?? []),
                ...classQualifiedAliases(servant),
              ],
            },
          ],
    ),
  );
  const available = new Set(
    rows.filter((row) => row.atlasNaAvailable === true).map((row) => row.id),
  );
  return sections.map((section) => {
    const members = section.rawServants.map((member) => {
      const candidates = new Map<number, ServantCatalogueEntry>();
      for (const name of new Set([
        member.name,
        ...(member.ascensionNames ?? []),
      ])) {
        for (const candidate of lookupServantName(
          name,
          names,
          undefined,
          member.rarity,
        ).named)
          candidates.set(candidate.collectionNo, candidate);
      }
      const named = [...candidates.values()];
      const effectiveClassKey =
        member.className !== null
          ? servantClassKey(member.className)
          : parentheticalClassKey(member.name);
      const matchingClass = named.filter(
        (candidate) =>
          effectiveClassKey === null ||
          servantClassKey(candidate.className) === effectiveClassKey,
      );
      const matchingRarity = matchingClass.filter(
        (candidate) => candidate.rarity === member.rarity,
      );
      const status = servantMatchStatus(
        named.length,
        matchingClass.length,
        matchingRarity,
        available,
      );
      return {
        ...member,
        status,
        servantId:
          status === "MATCHED" ? matchingRarity[0]!.collectionNo : null,
        ...(status === "MATCHED" && member.className === null
          ? { catalogueClassName: matchingRarity[0]!.className }
          : {}),
        candidateIds: named
          .map((candidate) => candidate.collectionNo)
          .sort((a, b) => a - b),
      };
    });
    const ids = members.flatMap((member) =>
      member.servantId === null ? [] : [member.servantId],
    );
    const issues = [...section.issues];
    if (members.some((member) => member.status !== "MATCHED"))
      issues.push("PICKUP_CATALOGUE_UNRESOLVED");
    if (new Set(ids).size !== ids.length)
      issues.push("DUPLICATE_PICKUP_IDENTITY");
    const evidence = {
      sectionEvidenceHash: section.evidenceHash,
      catalogueContentHash: contentHash,
      members,
    };
    const roster = previewStandardBannerRoster(
      members
        .flatMap((member) =>
          member.servantId === null
            ? []
            : [
                {
                  servantId: member.servantId,
                  rarity: member.rarity,
                  className: member.className ?? member.catalogueClassName!,
                },
              ],
        )
        .sort((a, b) => a.servantId - b.servantId),
    );
    const rosterIssues = [...new Set([...issues, ...roster.issues])];
    return {
      ...section,
      catalogueResolution: {
        ...evidence,
        evidenceHash: sha256Json(evidence),
        status: issues.length ? ("HELD" as const) : ("MATCHED" as const),
        issues: [...new Set(issues)],
        publicationAllowed: false as const,
      },
      rosterProposal: {
        ...roster,
        issues: rosterIssues,
        evidenceHash: sha256Json({
          version: 1,
          sectionEvidenceHash: section.evidenceHash,
          catalogueContentHash: contentHash,
          rateRule: roster.rateRule,
          featured: roster.featured,
        }),
        status: rosterIssues.length
          ? ("HELD" as const)
          : ("REQUIRES_ROSTER_REVIEW" as const),
        publicationAllowed: false as const,
      },
    };
  });
}

function servantMatchStatus(
  nameMatches: number,
  classMatches: number,
  rarityMatches: readonly ServantCatalogueEntry[],
  available: ReadonlySet<number>,
) {
  if (nameMatches === 0) return "NOT_FOUND";
  if (classMatches === 0) return "CLASS_MISMATCH";
  const [candidate] = rarityMatches;
  if (!candidate) return "RARITY_MISMATCH";
  if (rarityMatches.length > 1) return "AMBIGUOUS";
  if (!available.has(candidate.collectionNo)) return "NA_CATALOGUE_UNVERIFIED";
  return "MATCHED";
}

const knownServantClassKeys = new Set(servantClassLabels.map(servantClassKey));

function parentheticalClassKey(name: string) {
  const matches = [...name.normalize("NFKC").matchAll(/\(([^()]+)\)/gu)]
    .map(([, group]) => servantClassKey(group!))
    .filter((key) => knownServantClassKeys.has(key));
  const unique = [...new Set(matches)];
  return unique.length === 1 ? unique[0]! : null;
}

function classQualifiedAliases(servant: GlobalSummonCatalogueEntry) {
  return [servant.name, ...(servant.aliases ?? [])].flatMap((name) => {
    const qualified = /^(.+)\(([^()]+)\)$/u.exec(name.normalize("NFKC").trim());
    return qualified &&
      servantClassKey(qualified[2]!) === servantClassKey(servant.className)
      ? [qualified[1]!.trim()]
      : [];
  });
}
