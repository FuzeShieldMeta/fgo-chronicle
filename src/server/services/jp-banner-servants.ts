import {
  servantNameIndex,
  lookupServantName,
  lookupVisuallyEquivalentKatakanaName,
  matchesJpServantClass,
  normalizeServantName as normalize,
  type ServantCatalogueEntry as Servant,
} from "./servant-name-lookup";
import { sha256Text } from "./evidence-hash";
import {
  JP_BANNER_HTML_SECTION_LIMITS,
  quotedJpServantReferences,
  type extractJpBannerSchedule,
  type JpBannerHtmlPickupSection,
  type JpServantReference,
} from "./jp-banner-schedule";

import {
  SERVANT_RARITY_BY_LABEL,
  SERVANT_CATALOGUE_LIMITS,
} from "../../shared/global-reconciliation-config";

export const JP_BANNER_SERVANT_SOURCE =
  "https://api.atlasacademy.io/export/JP/basic_servant.json";
const MAX_BYTES = 8 * 1_024 * 1_024;
const MAX_RECORDS = SERVANT_CATALOGUE_LIMITS.maxRecords;
const MAX_NAME = 200;
type Mention = JpServantReference;
export function parseJpBannerServantCatalogue(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_RECORDS)
    throw new Error("Unsupported JP servant catalogue size.");
  const servants: Servant[] = [];
  for (const item of value as unknown[]) {
    if (!item || typeof item !== "object")
      throw new Error("Unsupported JP servant catalogue record.");
    const row = item as Record<string, unknown>;
    if (row.collectionNo === 0) continue;
    if (
      typeof row.collectionNo !== "number" ||
      !Number.isSafeInteger(row.collectionNo) ||
      row.collectionNo < 1 ||
      row.collectionNo > 2_147_483_647 ||
      typeof row.rarity !== "number" ||
      !Number.isInteger(row.rarity) ||
      row.rarity < 0 ||
      row.rarity > 5 ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      row.name.length > MAX_NAME ||
      typeof row.originalName !== "string" ||
      !row.originalName.trim() ||
      row.originalName.length > MAX_NAME ||
      typeof row.className !== "string" ||
      !/^[a-zA-Z]{1,40}$/.test(row.className)
    )
      throw new Error("Unsupported JP servant catalogue fields.");
    const aliases: string[] = [];
    for (const field of ["overwriteName", "originalOverwriteName"] as const) {
      const alias = row[field];
      if (alias === undefined) continue;
      if (typeof alias !== "string" || !alias.trim() || alias.length > MAX_NAME)
        throw new Error("Unsupported JP servant catalogue alternate name.");
      if (!aliases.includes(alias.trim())) aliases.push(alias.trim());
    }
    const existing = servants.find(
      (servant) => servant.collectionNo === row.collectionNo,
    );
    if (
      existing &&
      (existing.rarity !== row.rarity || existing.className !== row.className)
    )
      throw new Error("Conflicting JP servant catalogue identity.");
    servants.push({
      collectionNo: row.collectionNo,
      name: row.name.trim(),
      originalName: row.originalName.trim(),
      ...(aliases.length ? { aliases } : {}),
      rarity: row.rarity,
      className: row.className,
    });
  }
  if (!servants.length) throw new Error("Empty JP servant identity catalogue.");
  return servants;
}

export async function fetchJpBannerServantCatalogue(
  fetchFn: typeof fetch = fetch,
  parentSignal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(15_000);
  const signal = parentSignal
    ? AbortSignal.any([timeout, parentSignal])
    : timeout;
  const response = await fetchFn(JP_BANNER_SERVANT_SOURCE, {
    signal,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  const length = Number(response.headers.get("content-length") ?? 0);
  if (
    !response.ok ||
    response.redirected ||
    !response.body ||
    response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    !Number.isSafeInteger(length) ||
    length < 0 ||
    length > MAX_BYTES
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Unsupported JP servant catalogue response.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    body = "";
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES)
        throw new Error("JP servant catalogue body limit exceeded.");
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return {
    sourceUrl: JP_BANNER_SERVANT_SOURCE,
    contentHash: sha256Text(body),
    servants: parseJpBannerServantCatalogue(JSON.parse(body) as unknown),
  };
}

function catalogueCandidates(servants: readonly Servant[]) {
  return servants.map(({ collectionNo, name, rarity, className, aliases }) => ({
    servantId: collectionNo,
    name,
    ...(aliases?.length ? { aliases } : {}),
    rarity,
    className,
  }));
}

function rarityLabelAgrees(mention: Mention) {
  return (
    !mention.rarityLabel ||
    SERVANT_RARITY_BY_LABEL[mention.rarityLabel.toLowerCase()] ===
      mention.rarity
  );
}

type JpServantArticleEvidence = {
  sourceUrl: string;
  blocks: readonly string[];
};

function jpAscensionAliases(evidence?: JpServantArticleEvidence) {
  const aliases = new Map<string, Map<string, Mention>>();
  if (!evidence) return aliases;
  function addAlias(name: string, base: Mention) {
    const key = normalize(name);
    const candidates = aliases.get(key) ?? new Map<string, Mention>();
    candidates.set(JSON.stringify([normalize(base.name), base.rarity]), base);
    aliases.set(key, candidates);
  }
  for (const block of evidence.blocks) {
    const normalized = block.normalize("NFKC").replace(/\s+/gu, "");
    for (const [claim] of normalized.matchAll(
      /※「[^「」]+」は[、,]?(?:「[^「」]+」を霊基再臨第[1-4]段階にすることで名称が|霊基再臨をおこなうことで、セイントグラフの名称が)「[^「」]+」に変化します。/gu,
    )) {
      const references = quotedJpServantReferences(claim, evidence.sourceUrl);
      const [alias, base, repeated] = references.map(
        ({ reference }) => reference,
      );
      if (!alias || !base) continue;
      if (
        references.length === 2 &&
        alias.rarity === base.rarity &&
        rarityLabelAgrees(alias) &&
        rarityLabelAgrees(base)
      ) {
        addAlias(base.name, alias);
        addAlias(`${base.name}(${alias.name})`, alias);
        continue;
      }
      if (
        !repeated ||
        (normalize(alias.name) !== normalize(repeated.name) &&
          normalize(alias.name) !==
            normalize(`${repeated.name}(${base.name})`) &&
          normalize(alias.name) !==
            normalize(`${base.name}(${repeated.name})`)) ||
        references.some(
          ({ reference }) =>
            reference.rarity !== alias.rarity || !rarityLabelAgrees(reference),
        )
      )
        continue;
      addAlias(alias.name, base);
    }
    for (const [claim, , baseName] of normalized.matchAll(
      /「([^「」]+)」は[、,]?[^。「」]*「([^「」]+)」で排出されます。/gu,
    )) {
      const references = quotedJpServantReferences(claim, evidence.sourceUrl);
      const [compound] = references.map(({ reference }) => reference);
      if (
        !compound ||
        references.length !== 1 ||
        !baseName ||
        !rarityLabelAgrees(compound) ||
        !normalize(compound.name).startsWith(`${normalize(baseName)}(`) ||
        !normalize(compound.name).endsWith(")")
      )
        continue;
      addAlias(compound.name, { ...compound, name: baseName });
    }
  }
  return aliases;
}

function compoundAscensionAlias(
  name: string,
  names: ReturnType<typeof servantNameIndex>,
  aliases: ReadonlyMap<string, ReadonlyMap<string, Mention>>,
) {
  const outerName = /^([^()]+)\([^()]+\)$/u.exec(name)?.[1];
  const candidates = aliases.get(name);
  const candidate =
    outerName && candidates?.size === 1
      ? candidates.values().next().value
      : undefined;
  return candidate &&
    (!names.has(outerName!) || normalize(candidate.name) === outerName)
    ? candidate
    : undefined;
}

export function resolveJpBannerServantMentions(
  mentions: readonly Mention[],
  catalogue: readonly Servant[],
  articleEvidence?: JpServantArticleEvidence,
) {
  if (mentions.length > MAX_RECORDS || catalogue.length > MAX_RECORDS)
    throw new Error("JP servant matching limit exceeded.");
  const names = servantNameIndex(catalogue);
  const ascensionAliases = jpAscensionAliases(articleEvidence);
  return mentions.map((mention) => {
    const validRarity = rarityLabelAgrees(mention) ? mention.rarity : null;
    const direct = lookupServantName(mention.name, names, null, validRarity);
    const alias = !direct.named.length
      ? compoundAscensionAlias(normalize(mention.name), names, ascensionAliases)
      : undefined;
    const resolvedAlias =
      alias?.rarity === mention.rarity
        ? lookupServantName(alias.name, names, null, validRarity)
        : null;
    const { named, classHint, nameParts } = resolvedAlias ?? direct;
    const candidates = named.filter(
      (servant) => servant.rarity === mention.rarity,
    );
    const status = !rarityLabelAgrees(mention)
      ? ("RARITY_MISMATCH" as const)
      : !named.length
        ? ("NOT_FOUND" as const)
        : !candidates.length
          ? ("RARITY_MISMATCH" as const)
          : candidates.length > 1
            ? ("AMBIGUOUS" as const)
            : ("MATCHED" as const);
    return {
      ...mention,
      status,
      classHint,
      // Project IDs are collection numbers, not Atlas's internal servant IDs.
      servantId: status === "MATCHED" ? candidates[0]!.collectionNo : null,
      candidates: catalogueCandidates(candidates.length ? candidates : named),
      ...(nameParts.length > 1 ? { catalogueNameParts: nameParts } : {}),
      matchingRule: resolvedAlias
        ? ("EXACT_ARTICLE_ASCENSION_ALIAS_AND_RARITY" as const)
        : nameParts.length > 1
          ? ("EXACT_CATALOGUE_NAME_COMPONENTS_AND_RARITY" as const)
          : classHint
            ? ("EXACT_NORMALIZED_JP_NAME_RARITY_AND_CLASS" as const)
            : ("EXACT_NORMALIZED_JP_NAME_AND_RARITY" as const),
      pickupMembershipConfirmed: false as const,
    };
  });
}

/** Catalogue identity evidence only: source rarity/class and banner authority stay unchanged. */
export function resolveJpBannerHtmlSectionNames(
  sections: readonly JpBannerHtmlPickupSection[],
  catalogue: readonly Servant[],
  provenance: Pick<
    Awaited<ReturnType<typeof fetchJpBannerServantCatalogue>>,
    "sourceUrl" | "contentHash"
  >,
  mentions: readonly Mention[] = [],
  articleEvidence?: JpServantArticleEvidence,
): JpBannerHtmlPickupSection[] {
  if (
    catalogue.length > MAX_RECORDS ||
    mentions.length > MAX_RECORDS ||
    sections.length > JP_BANNER_HTML_SECTION_LIMITS.maxSections ||
    sections.some(
      (section) =>
        section.names.length >
          JP_BANNER_HTML_SECTION_LIMITS.maxNamesPerSection ||
        section.names.some(
          (member) =>
            (member.detailReferences?.length ?? 0) >
            JP_BANNER_HTML_SECTION_LIMITS.maxReferencesPerMember,
        ),
    )
  )
    throw new Error("JP section identity matching limit exceeded.");
  if (!sections.length) return [];
  const names = servantNameIndex(catalogue);
  const ascensionAliases = jpAscensionAliases(articleEvidence);
  const referencesByName = new Map<string, Mention[]>();
  for (const mention of mentions) {
    const key = normalize(mention.name);
    const references = referencesByName.get(key) ?? [];
    references.push(mention);
    referencesByName.set(key, references);
  }
  return sections.map((section) => ({
    ...section,
    names: section.names.map((member) => {
      const declaredClass = member.className ?? section.pickupIndexClass;
      const exact = lookupServantName(
        member.name,
        names,
        declaredClass,
        member.rarity,
      );
      const assetClass =
        !declaredClass && !exact.named.length
          ? member.detailAssetClass?.className
          : undefined;
      const direct = assetClass
        ? lookupServantName(member.name, names, assetClass, member.rarity)
        : exact;
      const sourceClass = declaredClass ?? assetClass;
      const normalizedName = normalize(member.name);
      const kanaCandidates =
        !direct.named.length && declaredClass && member.rarity !== null
          ? lookupVisuallyEquivalentKatakanaName(
              member.name,
              names,
              declaredClass,
              member.rarity,
            )
          : undefined;
      const aliases = ascensionAliases.get(normalize(member.name));
      const alias =
        !direct.named.length && member.rarity !== null
          ? (compoundAscensionAlias(normalizedName, names, ascensionAliases) ??
            (!/[()]/u.test(normalizedName) && aliases?.size === 1
              ? aliases.values().next().value
              : undefined))
          : undefined;
      const { named, classHint, nameParts } =
        alias?.rarity === member.rarity
          ? lookupServantName(alias.name, names, declaredClass, member.rarity)
          : kanaCandidates?.length === 1
            ? { ...direct, named: kanaCandidates }
            : direct;
      const details = member.detailReferences ?? [];
      const references = [
        ...(referencesByName.get(normalize(member.name)) ?? []),
        ...details,
        ...(alias ? [alias] : []),
      ];
      const detailNames = details.map((reference) =>
        lookupServantName(
          reference.name,
          names,
          sourceClass,
          rarityLabelAgrees(reference) ? reference.rarity : null,
        ),
      );
      const qualified = named.filter(
        (candidate) =>
          (!sourceClass ||
            matchesJpServantClass(candidate.className, sourceClass)) &&
          detailNames.every((reference) =>
            reference.named.some(
              (member) => member.collectionNo === candidate.collectionNo,
            ),
          ),
      );
      const detailConflict = details.length > 0 && qualified.length === 0;
      const sourceClasses = [
        ...new Map(
          detailNames.flatMap((reference) =>
            reference.classHint
              ? [[reference.classHint.className, reference.classHint] as const]
              : [],
          ),
        ).values(),
      ];
      const resolvedClassHint =
        classHint ?? (sourceClasses.length === 1 ? sourceClasses[0]! : null);
      const rarities = [
        ...new Set([
          ...references.map((mention) => mention.rarity),
          ...(member.rarity === null ? [] : [member.rarity]),
        ]),
      ].sort((a, b) => a - b);
      const invalidReference = references.some(
        (reference) => !rarityLabelAgrees(reference),
      );
      const detailIssues = member.detailReferenceIssues ?? [];
      const needsRarityEvidence =
        member.rarity !== null ||
        details.length > 0 ||
        invalidReference ||
        named.length > 1 ||
        rarities.length > 1 ||
        (rarities.length === 1 &&
          named.length === 1 &&
          named[0]!.rarity !== rarities[0]);
      const sourceRarity =
        needsRarityEvidence && rarities.length === 1 ? rarities[0]! : null;
      const candidates =
        sourceRarity === null
          ? qualified
          : qualified.filter((servant) => servant.rarity === sourceRarity);
      const identityStatus =
        invalidReference || detailConflict || detailIssues.length
          ? ("UNRESOLVED" as const)
          : needsRarityEvidence && rarities.length > 1
            ? ("AMBIGUOUS" as const)
            : !named.length
              ? ("NOT_FOUND" as const)
              : !candidates.length
                ? ("UNRESOLVED" as const)
                : candidates.length > 1
                  ? ("AMBIGUOUS" as const)
                  : ("MATCHED" as const);
      return {
        ...member,
        ...(!member.className && sourceClasses.length === 1
          ? { className: sourceClasses[0]!.className }
          : {}),
        identityStatus,
        ...(needsRarityEvidence && rarities.length
          ? {
              rarity: sourceRarity,
              rarityEvidence: {
                scope: details.length
                  ? ("ARTICLE_AND_MEMBER_REFERENCES" as const)
                  : ("ARTICLE_PICKUP_REFERENCES" as const),
                values: rarities,
                issues: [
                  ...(invalidReference ? ["SOURCE_RARITY_LABEL_CONFLICT"] : []),
                  ...(detailConflict
                    ? ["MEMBER_DETAIL_IDENTITY_CONFLICT"]
                    : []),
                  ...detailIssues,
                ],
                mentionEvidenceHashes: references.map(
                  (reference) => reference.evidenceHash,
                ),
              },
            }
          : {}),
        catalogueIdentity: {
          servantId:
            identityStatus === "MATCHED" ? candidates[0]!.collectionNo : null,
          candidates: catalogueCandidates(
            candidates.length ? candidates : named,
          ),
          classHint: resolvedClassHint,
          ...(nameParts.length > 1 ? { catalogueNameParts: nameParts } : {}),
          matchingRule: details.length
            ? ("EXACT_MEMBER_DETAIL_REFERENCE_UNIQUE_CATALOGUE" as const)
            : kanaCandidates?.length === 1 && !alias
              ? ("VISUALLY_EQUIVALENT_KANA_AND_CLASS_AND_RARITY" as const)
              : sourceRarity !== null
                ? ("EXACT_JP_NAME_AND_ARTICLE_RARITY_UNIQUE_CATALOGUE" as const)
                : nameParts.length > 1
                  ? ("EXACT_CATALOGUE_NAME_COMPONENTS_UNIQUE_CATALOGUE" as const)
                  : classHint
                    ? ("EXACT_NORMALIZED_JP_NAME_AND_CLASS_UNIQUE_CATALOGUE" as const)
                    : ("EXACT_NORMALIZED_JP_NAME_UNIQUE_CATALOGUE" as const),
          sourceUrl: provenance.sourceUrl,
          contentHash: provenance.contentHash,
          pickupMembershipConfirmed: false as const,
        },
      };
    }),
  }));
}

/** Partial source associations only: neither a complete roster nor a publishable banner. */
export function associateJpBannerPickupEvidence(
  schedule: ReturnType<typeof extractJpBannerSchedule>,
  identities: ReturnType<typeof resolveJpBannerServantMentions>,
  kind:
    | "SUMMON_CONTENT"
    | "RESTRICTED_SUMMON_CONTENT"
    | "NOT_RELEVANT"
    | "UNRESOLVED",
) {
  const linkedMentions = new Set<string>();
  const summonPeriods = schedule.periods.filter(
    (period) =>
      period.scope === "LABELLED_SUMMON" || period.scope === "ARTICLE_ENVELOPE",
  );
  const canShareNoticeEvidence =
    summonPeriods.length === 1 &&
    !schedule.pendingEvidence.includes(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    ) &&
    !schedule.pendingEvidence.includes("IMAGE_SCHEDULE_UNINTERPRETED");
  const windows = summonPeriods.map((period) => {
    // Accept an exact named pickup, optionally prefixed by one quoted campaign label.
    // Do not strip arbitrary text or split names on punctuation used by real variants.
    const label = period.subject?.normalize("NFKC").trim() ?? "";
    const match = /^(?:「[^「」]+」\s*)?([^「」『』]+)ピックアップ召喚$/u.exec(
      label,
    );
    const quotedName =
      /^[◆◇\s]*[「『]([^「」『』]+)[」』]\s*ピックアップ召喚(?:の)?(?:開催)?期間[◆◇\s]*$/u.exec(
        period.label.normalize("NFKC"),
      );
    const names = new Set(
      [match?.[1], quotedName?.[1]].flatMap((name) =>
        name ? [normalize(name)] : [],
      ),
    );
    // A campaign-qualified title may end in an exact evidenced name after whitespace.
    // Keep every interpretation so overlapping full names remain ambiguous.
    const qualified = (quotedName ? `${quotedName[1]}ピックアップ召喚` : label)
      .normalize("NFKC")
      .replace(/\s+/gu, " ")
      .toLowerCase();
    for (const identity of identities) {
      const evidencedNames = [
        identity.name,
        ...(identity.status === "MATCHED"
          ? identity.candidates.flatMap((candidate) => [
              candidate.name,
              ...(candidate.aliases ?? []),
            ])
          : []),
      ];
      for (const name of evidencedNames) {
        const suffix = name
          .normalize("NFKC")
          .trim()
          .replace(/\s+/gu, " ")
          .toLowerCase();
        const ending = `${suffix}ピックアップ召喚`;
        if (!suffix || !qualified.endsWith(ending)) continue;
        const prefix = qualified.slice(0, -ending.length);
        const rarity = /(?:^|\s)[★☆]\s*(\d+)(?:\s*\(([^()]*)\))?\s*$/u.exec(
          prefix,
        );
        if (rarity) {
          const value = Number(rarity[1]);
          if (
            value === identity.rarity &&
            (rarity[2] === undefined ||
              SERVANT_RARITY_BY_LABEL[rarity[2]] === value)
          )
            names.add(normalize(name));
        } else if (prefix.endsWith(" ") && !/(?:^|\s)[★☆]/u.test(prefix)) {
          names.add(normalize(name));
        }
      }
    }
    const mentioned = names.size
      ? identities.filter(
          (identity) =>
            names.has(normalize(identity.name)) ||
            (identity.status === "MATCHED" &&
              identity.candidates.some((candidate) =>
                [candidate.name, ...(candidate.aliases ?? [])].some((name) =>
                  names.has(normalize(name)),
                ),
              )),
        )
      : [];
    const ids = [
      ...new Set(
        mentioned.flatMap((identity) =>
          identity.servantId === null ? [] : [identity.servantId],
        ),
      ),
    ];
    const issues = [...period.issues];
    if (!names.size) issues.push("INDIVIDUAL_PICKUP_LABEL_UNRESOLVED");
    else if (!mentioned.length)
      issues.push("PICKUP_SUBJECT_WITHOUT_NAME_EVIDENCE");
    else if (
      ids.length !== 1 ||
      mentioned.some((identity) => identity.status !== "MATCHED")
    )
      issues.push("PICKUP_SUBJECT_IDENTITY_UNRESOLVED");
    if (!period.startsAt || !period.endsAt)
      issues.push("PICKUP_TIME_UNRESOLVED");
    if (kind === "RESTRICTED_SUMMON_CONTENT")
      issues.push("RESTRICTED_SUMMON_NOTICE");
    else if (kind !== "SUMMON_CONTENT")
      issues.push("NOTICE_EVIDENCE_UNRESOLVED");
    if (schedule.pendingEvidence.includes("INCOMPLETE_ARTICLE_EVIDENCE"))
      issues.push("INCOMPLETE_ARTICLE_EVIDENCE");
    const associations: {
      servantId: number;
      mentionEvidenceHashes: string[];
      rosterListEvidenceHashes: string[];
      basis:
        | "EXACT_NAMED_PICKUP_PERIOD_AND_CATALOGUE_IDENTITY"
        | "EXPLICIT_SHARED_PICKUP_STATEMENT"
        | "EXPLICIT_PICKUP_SERVANT_LIST";
    }[] = issues.length
      ? []
      : [
          {
            servantId: ids[0]!,
            mentionEvidenceHashes: [
              ...new Set(mentioned.map((identity) => identity.evidenceHash)),
            ],
            rosterListEvidenceHashes: [],
            basis: "EXACT_NAMED_PICKUP_PERIOD_AND_CATALOGUE_IDENTITY" as const,
          },
        ];
    if (associations.length && canShareNoticeEvidence) {
      const contexts = new Set(
        mentioned
          .map((identity) => identity.context)
          .filter((context) => {
            const statement = context.normalize("NFKC").replace(/\s+/gu, "");
            // Names and quoted campaign titles are data, not role/negation wording.
            const prose = statement.replace(/[「『][^「」『』]*[」』]/gu, "");
            const roleCount = [...prose.matchAll(/サーヴァント/gu)].length;
            const joinedRoles = prose.slice(prose.indexOf("サーヴァント"));
            return (
              /をピックアップ[!。]?$/u.test(prose) &&
              (roleCount === 1 ||
                (roleCount > 1 &&
                  /^サーヴァント(?:と、?(?:期間限定|ストーリー召喚|恒常)?サーヴァント)+をピックアップ[!。]?$/u.test(
                    joinedRoles,
                  ))) &&
              [...prose.matchAll(/ピックアップ/gu)].length === 1 &&
              !/場合|一例|例として|たとえば|など|含む|ほか|別の|対象外|除く|以外|ません|ボーナス|特攻|強化|クエスト|確定|より|ではなく|のみ|だけ|代わり/u.test(
                prose,
              )
            );
          }),
      );
      for (const identity of identities) {
        if (
          identity.status !== "MATCHED" ||
          identity.servantId === null ||
          !contexts.has(identity.context)
        )
          continue;
        const existing = associations.find(
          (association) => association.servantId === identity.servantId,
        );
        if (existing) {
          if (!existing.mentionEvidenceHashes.includes(identity.evidenceHash))
            existing.mentionEvidenceHashes.push(identity.evidenceHash);
        } else
          associations.push({
            servantId: identity.servantId,
            mentionEvidenceHashes: [identity.evidenceHash],
            rosterListEvidenceHashes: [],
            basis: "EXPLICIT_SHARED_PICKUP_STATEMENT",
          });
      }
    }
    if (
      associations.length &&
      canShareNoticeEvidence &&
      schedule.pickupRosterLists.length === 1
    ) {
      const roster = schedule.pickupRosterLists[0]!;
      const members = roster.members.flatMap((member) => {
        const identity = identities.find(
          (identity) => identity.evidenceHash === member.evidenceHash,
        );
        return identity?.status === "MATCHED" && identity.servantId !== null
          ? [{ ...identity, servantId: identity.servantId }]
          : [];
      });
      if (
        !roster.issues.length &&
        members.length &&
        members.length === roster.members.length &&
        members.some((member) =>
          mentioned.some(
            (identity) => identity.evidenceHash === member.evidenceHash,
          ),
        )
      ) {
        for (const member of members) {
          const existing = associations.find(
            (association) => association.servantId === member.servantId,
          );
          if (existing) {
            if (!existing.mentionEvidenceHashes.includes(member.evidenceHash))
              existing.mentionEvidenceHashes.push(member.evidenceHash);
            if (
              !existing.rosterListEvidenceHashes.includes(roster.evidenceHash)
            )
              existing.rosterListEvidenceHashes.push(roster.evidenceHash);
          } else
            associations.push({
              servantId: member.servantId,
              mentionEvidenceHashes: [member.evidenceHash],
              rosterListEvidenceHashes: [roster.evidenceHash],
              basis: "EXPLICIT_PICKUP_SERVANT_LIST",
            });
        }
      }
    }
    for (const association of associations)
      for (const evidenceHash of association.mentionEvidenceHashes)
        linkedMentions.add(evidenceHash);
    return {
      periodEvidenceHash: period.evidenceHash,
      subject: period.subject,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      associations,
      issues: [...new Set(issues)],
      countedRosterReview: reviewCountedRoster(
        schedule,
        identities,
        issues,
        canShareNoticeEvidence,
        associations,
      ),
      rosterComplete: false as const,
      publicationAllowed: false as const,
    };
  });
  return {
    windows,
    unassociatedMentionHashes: identities
      .filter((identity) => !linkedMentions.has(identity.evidenceHash))
      .map((identity) => identity.evidenceHash),
    publicationAllowed: false as const,
  };
}

function reviewCountedRoster(
  schedule: ReturnType<typeof extractJpBannerSchedule>,
  identities: ReturnType<typeof resolveJpBannerServantMentions>,
  windowIssues: readonly string[],
  singleWindow: boolean,
  associations: readonly { servantId: number }[],
) {
  const declarations = schedule.pickupRosterDeclarations;
  const lists = schedule.pickupRosterLists;
  const declaration = declarations.length === 1 ? declarations[0] : undefined;
  const list = lists.length === 1 ? lists[0] : undefined;
  const issues = [...windowIssues];
  if (!declarations.length)
    issues.push("COUNTED_ROSTER_DECLARATION_UNAVAILABLE");
  else if (declarations.length !== 1)
    issues.push("MULTIPLE_COUNTED_ROSTER_DECLARATIONS");
  if (lists.length !== 1) issues.push("PICKUP_ROSTER_LIST_NOT_UNIQUE");
  if (!singleWindow) issues.push("SINGLE_PICKUP_WINDOW_REQUIRED");
  if (schedule.unparsedPeriods.length) issues.push("UNPARSED_PERIOD_EVIDENCE");
  issues.push(...(declaration?.issues ?? []), ...(list?.issues ?? []));
  const resolveMembers = (members: readonly { evidenceHash: string }[]) =>
    members.map((member) =>
      identities.find(
        (identity) => identity.evidenceHash === member.evidenceHash,
      ),
    );
  const declared = resolveMembers(declaration?.members ?? []);
  const listed = resolveMembers(list?.members ?? []);
  const ids = (members: typeof declared) =>
    [
      ...new Set(
        members.flatMap((member) =>
          member?.status === "MATCHED" && member.servantId !== null
            ? [member.servantId]
            : [],
        ),
      ),
    ].sort((a, b) => a - b);
  const declaredIds = ids(declared),
    listedIds = ids(listed);
  if (
    declaration &&
    (declared.length !== declaredIds.length ||
      declared.some((member) => member?.status !== "MATCHED"))
  )
    issues.push("COUNTED_ROSTER_IDENTITIES_UNRESOLVED");
  if (
    list &&
    (listed.length !== listedIds.length ||
      listed.some((member) => member?.status !== "MATCHED"))
  )
    issues.push("LIST_ROSTER_IDENTITIES_UNRESOLVED");
  if (
    declaration &&
    list &&
    (declaredIds.length !== declaration.declaredCount ||
      listedIds.length !== declaration.declaredCount ||
      JSON.stringify(declaredIds) !== JSON.stringify(listedIds))
  )
    issues.push("COUNTED_ROSTER_LIST_MISMATCH");
  if (
    declaration &&
    JSON.stringify(
      [...new Set(associations.map((member) => member.servantId))].sort(
        (a, b) => a - b,
      ),
    ) !== JSON.stringify(declaredIds)
  )
    issues.push("COUNTED_ROSTER_WINDOW_BINDING_UNRESOLVED");
  return {
    status: !declarations.length
      ? ("UNAVAILABLE" as const)
      : issues.length
        ? ("HELD" as const)
        : ("CONSISTENT_REVIEW_REQUIRED" as const),
    declaredServantCount: declaration?.declaredCount ?? null,
    declaredServantIds: declaredIds,
    listedServantIds: listedIds,
    members: declaredIds.map((servantId) => ({
      servantId,
      rarity: declared.find((member) => member?.servantId === servantId)!
        .rarity,
    })),
    declarationEvidenceHashes: declarations.map((item) => item.evidenceHash),
    listEvidenceHashes: lists.map((item) => item.evidenceHash),
    issues: [...new Set(issues)],
    rosterComplete: false as const,
    publicationAllowed: false as const,
  };
}
