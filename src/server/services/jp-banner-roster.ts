import { bannerCampaignKeySchema } from "./banner-campaign";
import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import { z } from "zod";
import { GLOBAL_BANNER_PUBLICATION_LIMITS } from "~/shared/global-reconciliation-config";
import { isJpBannerPickupUrl } from "./jp-banner-source-url";
import { bannerWindowFromEventStart } from "./banner-family-timing-reference";
import {
  previewJpBannerProjection,
  projectJpNoticeWindow,
} from "./jp-banner-projection";
import {
  bannerImportFields,
  bannerImportFieldSelectionSchema,
  type BannerImportCampaign,
  type BannerImportLineupWindow,
  type BannerImportValues,
} from "./banner-import-engine";

import { sha256Json } from "./evidence-hash";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import {
  isJpSummonMaintenanceNotice,
  jpScheduleInstant,
} from "./jp-banner-schedule";
import { matchesJpServantClass } from "./servant-name-lookup";
import { servantClassKey } from "~/shared/servant-class.mjs";
import { previewStandardBannerRoster } from "./banner-roster";

type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
type Inspection = NonNullable<Report["articles"][number]["inspection"]>;
const standardServantClasses = new Set([
  "saber",
  "archer",
  "lancer",
  "rider",
  "caster",
  "assassin",
  "berserker",
]);

const normalizeClaim = (value: string) =>
  value.normalize("NFKC").replace(/\s+/gu, "");
const pickupDateChange =
  /召喚(?:(?:の)?(?:期間(?!限定)|日時|日程)[^。]*|を)(?:変更|訂正|延長)/u;
const eventEssenceNote =
  /^また、期間限定イベント「[^」]+」終了の\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}以降も、本召喚から期間限定概念礼装を入手可能ですが、イベント期間限定効果は発揮されませんのでご注意ください。$/u;
const craftEssenceScheduleNotes = [
  /^下記の概念礼装の出現確率はアップしておりません。$/u,
  /^(?:(?:また、)?開催中の)?「[^」]+召喚」や(?:(?:\d{1,2}\/\d{1,2}\([月火水木金土日]\)に開催する)?「[^」]+召喚」)でも先行登場し、\d{4}年\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}よりストーリー召喚に追加されます。$/u,
  /^また、\d{4}年\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}より、?ストーリー召喚に追加されます。$/u,
  /^下記の概念礼装は、開催中の「[^」]+召喚」や\d{1,2}\/\d{1,2}\([月火水木金土日]\)に開催する「[^」]+召喚」でも先行登場し、排出対象となります。$/u,
];

function isCraftEssenceScheduleNote(text: string) {
  const heading = /^[◆◇]*概念礼装に関するご注意[◆◇]/u;
  if (
    !heading.test(text) ||
    text.includes("サーヴァント") ||
    pickupDateChange.test(text)
  )
    return false;
  const notes = text
    .replace(heading, "")
    .replace(/\(\d{1,2}\/\d{1,2}\d{1,2}:\d{2}追記\)/gu, "")
    .split("※")
    .map((note) =>
      note.replace(/・★[1-5]\([^)]{1,5}\)[^。・]+/gu, (item) =>
        /召喚|期間|日程|開始|終了|\d+[年月日:/]/u.test(item) ? item : "",
      ),
    );
  return notes.every((note) =>
    (note.match(/[^。]+。?/gu) ?? []).every(
      (sentence) =>
        craftEssenceScheduleNotes.some((pattern) => pattern.test(sentence)) ||
        (!/サーヴァント|ピックアップ召喚|召喚(?:の)?期間|(?:開催|実施)(?:期間|日時)|スケジュール|\d+[年月日:/]/u.test(
          sentence,
        ) &&
          !pickupDateChange.test(sentence)),
    ),
  );
}

const pickupExtension =
  /^(?:【\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}追記(?:・画像更新)?】)?(?:(?:\d{4}年\d{1,2}月\d{1,2}日\([月火水木金土日]\)(?:に予定している「[^」]+」の開幕に(?:先駆けて|向けて)|\d{1,2}:\d{2}に開催された『[^』。]+』にあわせて)|「[^」。]+」の開幕にあわせて)、)?本召喚の期間を「(?<year>\d{4})年(?<month>\d{1,2})月(?<day>\d{1,2})日\([月火水木金土日]\)(?<hour>\d{1,2}):(?<minute>\d{2})」まで延長(?:いたしました|いたします|させていただきました)。/u;
const appPeriodUpdateNote =
  /^なお、「Fate\/GrandOrder」アプリ内での終了期間については後日修正をおこなわせていただきます。ご不便をおかけいたしますが、お待ちいただけますようお願い申し上げます。$/u;

function corroboratesPickupExtension(text: string, inspection?: Inspection) {
  const match = pickupExtension.exec(text);
  if (!match?.groups || !inspection) return false;
  const windows = inspection.schedule.periods.filter(
    (period) =>
      period.scope === "ARTICLE_ENVELOPE" || period.scope === "LABELLED_SUMMON",
  );
  const [period] = windows;
  if (windows.length !== 1 || !period?.endsAt || period.issues.length)
    return false;
  const { year, month, day, hour, minute } = match.groups;
  const end = jpScheduleInstant(
    Number(year),
    Number(month),
    Number(day),
    Number(hour),
    Number(minute),
  );
  const remainder = text.slice(match[0].length);
  return (
    end === period.endsAt &&
    (!remainder ||
      eventEssenceNote.test(remainder) ||
      appPeriodUpdateNote.test(remainder))
  );
}

export function nonRosterPeriodReason(
  context: string,
  inspection?: Inspection,
) {
  const text = normalizeClaim(context).replace(
    /^【\d+月\d+日\([月火水木金土日]\)\d+:\d+文章(?:調整|更新)】/u,
    "",
  );
  if (eventEssenceNote.test(text) || isCraftEssenceScheduleNote(text))
    return "CRAFT_ESSENCE_NOTES" as const;
  if (corroboratesPickupExtension(text, inspection))
    return "CORROBORATED_PICKUP_EXTENSION" as const;
  if (isJpSummonMaintenanceNotice(text))
    return "MAINTENANCE_OVERLAP_NOTICE" as const;
  if (inspection?.schedule.recurringSchedule?.scope === "CLASS_ROTATION") {
    if (
      /^召喚画面では現在の日程にあわせて黄色い文字で「[^」]+」と確定召喚の期間が表示されますが、この期間に召喚をおこなった回数は、全\d+回開催される同名ピックアップ召喚に引き継がれます。そのため、全\d+回の開催期間中の召喚回数の合算が330回になった際に確定召喚がおこなわれます。$/u.test(
        text,
      )
    )
      return "RECURRING_COUNTER_EXAMPLE" as const;
    const otherSummon =
      /^本召喚でピックアップされる以下のサーヴァントは、\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}[~〜]\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}までの期間で開催している『([^』]+ピックアップ召喚)』の排出対象となります。/u.exec(
        text,
      );
    if (
      otherSummon &&
      !normalizeClaim(inspection.title ?? "").includes(otherSummon[1]!) &&
      !pickupDateChange.test(text) &&
      !/\d+(?:年|月|日|:\d)/u.test(text.slice(otherSummon[0].length))
    )
      return "OTHER_SUMMON_POOL_NOTICE" as const;
    const friendPointPool =
      /※下記のサーヴァントは通常のフレンドポイント召喚および\d{4}年\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}[~〜]\d{1,2}月\d{1,2}日\([月火水木金土日]\)\d{1,2}:\d{2}まで開催中の期間限定フレンドポイント召喚からは排出されませんのでご注意ください。/u;
    if (
      text.startsWith("◆サーヴァントに関するご注意◆") &&
      friendPointPool.test(text) &&
      !pickupDateChange.test(text) &&
      !/\d+(?:年|月|日|:\d)/u.test(text.replace(friendPointPool, ""))
    )
      return "FRIEND_POINT_POOL_NOTICE" as const;
  }
  if (
    /\d+種類の召喚が期間毎に切り替わり/u.test(text) &&
    !/\d+(?:年|月|日|[:：])/u.test(text)
  )
    return "PICKUP_ROTATION_SUMMARY" as const;
  if (
    /^[◆◇]*概念礼装に関するご注意[◆◇]/u.test(text) &&
    !pickupDateChange.test(text) &&
    !/サーヴァント|ピックアップ召喚|召喚(?:の)?期間|(?:開催|実施)(?:期間|日時)|スケジュール/u.test(
      text,
    )
  )
    return "CRAFT_ESSENCE_NOTES" as const;
  const prose = text.replace(/期間限定|ピックアップ期間中/gu, "");
  if (
    text.startsWith("期間限定イベント") &&
    text.includes("ピックアップ") &&
    !/\d+(?:年|月|日|時|分|秒|[:：/／-])|期間|日時|日程|開催日|開始|終了|締切|翌日|明日|当日|毎日|後日|本日|正午|午前|午後|週|スケジュール|予定/u.test(
      prose,
    )
  )
    return "NO_SCHEDULE_EXPRESSION" as const;
  return null;
}

export function hasJpOrdinarySummonEvidence(
  inspection: Pick<Inspection, "evidenceBlocks">,
) {
  return inspection.evidenceBlocks.some((block) =>
    /聖晶石召喚\(有償[、,・]無償問わず\)/u.test(
      block.normalize("NFKC").replace(/\s+/gu, ""),
    ),
  );
}

export function completeJpHtmlPickupWindows(inspection: Inspection) {
  const counts = [
    ...new Set(
      inspection.schedule.summonGroupEvidence.map((group) => group.pickupCount),
    ),
  ];
  const sections = inspection.htmlPickupSections.sections.filter(
    (section) => section.names.length && section.period,
  );
  const hasMatchingCount = counts.length === 1 && sections.length === counts[0];
  const envelopes = inspection.schedule.periods.filter(
    (period) => period.scope === "ARTICLE_ENVELOPE",
  );
  const envelope = envelopes.length === 1 ? envelopes[0] : undefined;
  const sectionStarts = sections
    .map((section) => section.period?.startsAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  const sectionEnds = sections
    .map((section) => section.period?.endsAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  const spansSingleEnvelope =
    counts.length === 0 &&
    sections.length >= 2 &&
    !inspection.htmlPickupSections.issues.length &&
    !inspection.schedule.scheduleImageCandidates.some((image) =>
      /\/info_pulist_\d+\.(?:png|jpe?g|webp)$/iu.test(image.url),
    ) &&
    Boolean(
      envelope &&
      !envelope.issues.length &&
      envelope.startsAt &&
      envelope.endsAt &&
      sectionStarts.length === sections.length &&
      sectionEnds.length === sections.length &&
      sectionStarts[0] === envelope.startsAt &&
      sectionEnds.at(-1) === envelope.endsAt,
    );
  if (
    (!hasMatchingCount && !spansSingleEnvelope) ||
    sections.some(
      (section) =>
        section.issues.length ||
        section.period?.issues.some(
          (issue) => issue !== "SUBJECT_LABEL_MISSING",
        ),
    ) ||
    inspection.htmlPickupSections.sections.some(
      (section) =>
        !sections.includes(section) && (section.names.length || section.period),
    ) ||
    inspection.schedule.unparsedPeriods.some(
      (period) => !nonRosterPeriodReason(period.context, inspection),
    )
  )
    return null;
  return sections;
}

export function completeJpHtmlPickupSections(inspection: Inspection) {
  const sections = completeJpHtmlPickupWindows(inspection);
  return sections?.every((section) =>
    section.names.every((member) => member.identityStatus === "MATCHED"),
  ) && !jpHtmlPickupServantCountMismatch(inspection, sections)
    ? sections
    : null;
}

export function completeJpRecurringPickupSections(inspection: Inspection) {
  if (inspection.schedule.recurringSchedule?.scope !== "SIMULTANEOUS_PICKUPS")
    return null;
  const sections = inspection.htmlPickupSections.sections.filter(
    (section) => section.names.length,
  );
  const group = inspection.schedule.summonGroupEvidence;
  return !inspection.htmlPickupSections.issues.length &&
    group.length === 1 &&
    sections.length === group[0]?.pickupCount &&
    inspection.htmlPickupSections.sections.every(
      (section) => !section.period,
    ) &&
    !jpHtmlPickupServantCountMismatch(inspection, sections) &&
    sections.every(
      (section) =>
        section.issues.length === 1 &&
        section.issues[0] === "RECURRING_PICKUP_REQUIRES_LINEUPS" &&
        section.names.every((member) => member.identityStatus === "MATCHED"),
    )
    ? sections
    : null;
}

export function jpClassRotationEvidenceHash(inspection: Inspection) {
  const schedule = inspection.schedule.recurringSchedule;
  const { sections, issues } = inspection.htmlPickupSections;
  if (
    schedule?.scope !== "CLASS_ROTATION" ||
    inspection.kind !== "SUMMON_CONTENT" ||
    !sections.length ||
    issues.length ||
    sections.some(
      (section) =>
        section.period !== null ||
        section.issues.length !== 1 ||
        section.issues[0] !== "CLASS_ROTATION_PICKUP_DATES_UNBOUND" ||
        !section.names.length ||
        section.names.some(
          ({ identityStatus }) => identityStatus !== "MATCHED",
        ),
    ) ||
    inspection.schedule.scheduleImageCandidates.length ||
    inspection.schedule.unparsedPeriods.some(
      ({ context }) => !nonRosterPeriodReason(context, inspection),
    ) ||
    inspection.schedule.periods.some(
      (period) =>
        period.scope !== "OTHER_PERIOD" &&
        !nonRosterPeriodReason(period.context, inspection) &&
        !schedule.windows.some(
          (window) =>
            period.startsAt === window.startsAt &&
            period.endsAt === window.endsAt,
        ),
    )
  )
    return null;
  return sha256Json({
    articleContentHash: inspection.contentHash,
    schedule,
    sections: sections.map(({ evidenceHash, names }) => ({
      evidenceHash,
      members: names.map(({ catalogueIdentity }) => ({
        servantId: catalogueIdentity?.servantId,
        catalogueContentHash: catalogueIdentity?.contentHash,
      })),
    })),
  });
}

export function jpHtmlPickupServantCountMismatch(
  inspection: Inspection,
  sections: Inspection["htmlPickupSections"]["sections"],
) {
  const identities = new Map<number, string>();
  for (const section of sections) {
    for (const member of section.names) {
      const id = member.catalogueIdentity?.servantId;
      if (member.identityStatus !== "MATCHED" || !id) return false;
      const matched = member.catalogueIdentity?.candidates.find(
        (candidate) => candidate.servantId === id,
      );
      if (!matched) return false;
      identities.set(id, matched.className);
    }
  }
  return inspection.schedule.summonGroupEvidence.some(
    ({ declaredServantCount, declaredClassCounts }) =>
      (declaredServantCount !== null &&
        declaredServantCount !== identities.size) ||
      declaredClassCounts?.some(
        ({ className, count }) =>
          [...identities.values()].filter((candidate) =>
            className === "extra"
              ? !standardServantClasses.has(servantClassKey(candidate))
              : matchesJpServantClass(candidate, className),
          ).length !== count,
      ),
  );
}

export function jpBannerRosterSourceIssues(
  inspection: Inspection | null | undefined,
) {
  const issues: string[] = [];
  if (inspection?.kind !== "SUMMON_CONTENT" || inspection?.restrictionEvidence)
    issues.push("ROSTER_SOURCE_NOT_ELIGIBLE");
  const claims = (inspection?.evidenceBlocks ?? []).map(normalizeClaim);
  if (
    claims.some((claim) =>
      /有償聖晶石(?:\d+個)?(?:でのみ|のみで|限定|専用)/u.test(claim),
    )
  )
    issues.push("RESTRICTED_SUMMON_NOTICE");
  if (
    claims.some((claim) =>
      /日替わり(?:で|に)(?:ピックアップ|切り替)|ピックアップ対象(?:は|が)日替わり|本召喚は.{0,180}ピックアップスケジュールに記載された日程で召喚内容が切り替わります/u.test(
        claim,
      ),
    )
  )
    issues.push("ROTATING_PICKUP_SCHEDULE_UNSUPPORTED");
  if (
    claims.some((claim) =>
      /複数回(?:おこなわれる|行われる)同名ピックアップ召喚は召喚回数がリセットされずに引き継がれます/u.test(
        claim,
      ),
    )
  )
    issues.push("ROTATING_SUMMON_COUNTER_CARRYOVER_UNSUPPORTED");
  if (
    claims.some(
      (claim) =>
        pickupDateChange.test(claim) &&
        !corroboratesPickupExtension(claim, inspection ?? undefined),
    )
  )
    issues.push("UNPARSED_PERIOD_EVIDENCE");
  return issues;
}

/** Source-only proposal. Standard rate rules still require explicit reviewer acceptance. */
export function previewJpBannerRoster(
  report: Report,
  inspection: Inspection | null | undefined,
  periodEvidenceHash: string,
) {
  const issues: string[] = [];
  const windows = inspection?.pickupEvidence?.windows ?? [];
  const window = windows.find(
    (row) => row.periodEvidenceHash === periodEvidenceHash,
  );
  const lists = inspection?.schedule.pickupRosterLists ?? [];
  const list = lists.length === 1 ? lists[0] : undefined;
  const period = inspection?.schedule.periods.find(
    (row) => row.evidenceHash === periodEvidenceHash,
  );
  if (
    !period ||
    /場合|一例|例として|たとえば|例えば/u.test(
      period.context + (list?.context ?? ""),
    )
  )
    issues.push("ROSTER_PICKUP_SCOPE_UNSUPPORTED");
  issues.push(...jpBannerRosterSourceIssues(inspection));
  if (windows.length !== 1 || !window)
    issues.push("SINGLE_PICKUP_WINDOW_REQUIRED");
  if (!list) issues.push("PICKUP_ROSTER_LIST_NOT_UNIQUE");
  issues.push(...(list?.issues ?? []), ...(window?.issues ?? []));
  for (const issue of inspection?.schedule.pendingEvidence ?? [])
    if (
      [
        "INCOMPLETE_ARTICLE_EVIDENCE",
        "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
        "IMAGE_SCHEDULE_UNINTERPRETED",
      ].includes(issue)
    )
      issues.push(issue);
  const nonRosterPeriodEvidence = (
    inspection?.schedule.unparsedPeriods ?? []
  ).flatMap((row) => {
    const reason = nonRosterPeriodReason(row.context, inspection ?? undefined);
    return reason ? [{ context: row.context, reason }] : [];
  });
  if (
    (inspection?.schedule.unparsedPeriods.length ?? 0) !==
    nonRosterPeriodEvidence.length
  )
    issues.push("UNPARSED_PERIOD_EVIDENCE");
  if (
    report.servantCatalogue?.status !== "SUCCEEDED" ||
    !report.servantCatalogue?.contentHash
  )
    issues.push("ROSTER_CATALOGUE_UNAVAILABLE");

  const members = (list?.members ?? [])
    .flatMap((member) => {
      const associations =
        window?.associations.filter(
          (row) =>
            row.mentionEvidenceHashes.includes(member.evidenceHash) &&
            row.rosterListEvidenceHashes.includes(list!.evidenceHash),
        ) ?? [];
      if (associations.length !== 1) {
        issues.push("ROSTER_LIST_MEMBER_NOT_BOUND_TO_PICKUP");
        return [];
      }
      const association = associations[0]!;
      const identity = inspection?.servantIdentities?.find(
        (row) => row.evidenceHash === member.evidenceHash,
      );
      const candidate = identity?.candidates.find(
        (row) => row.servantId === association.servantId,
      );
      if (
        identity?.status !== "MATCHED" ||
        identity.servantId !== association.servantId ||
        candidate?.rarity !== member.rarity
      ) {
        issues.push("ROSTER_CATALOGUE_IDENTITY_UNRESOLVED");
        return [];
      }
      return [
        {
          servantId: association.servantId,
          rarity: member.rarity,
          className: candidate.className,
        },
      ];
    })
    .sort((a, b) => a.servantId - b.servantId);
  if (!members.length) issues.push("EMPTY_PICKUP_ROSTER");
  if (
    new Set(members.map((member) => member.servantId)).size !== members.length
  )
    issues.push("DUPLICATE_ROSTER_IDENTITY");
  if (
    JSON.stringify(members.map((member) => member.servantId)) !==
    JSON.stringify(
      [...(window?.associations.map((member) => member.servantId) ?? [])].sort(
        (a, b) => a - b,
      ),
    )
  )
    issues.push("ROSTER_LIST_WINDOW_MEMBERS_DIFFER");
  // An independently parsed declaration must agree; never ignore contradictory totals.
  if (
    inspection?.schedule.pickupRosterDeclarations.length &&
    window?.countedRosterReview.status !== "CONSISTENT_REVIEW_REQUIRED"
  )
    issues.push("COUNTED_ROSTER_EVIDENCE_CONFLICT");
  const roster = previewStandardBannerRoster(members);
  issues.push(...roster.issues);
  const { featured, rateRule } = roster;
  const evidenceHash = sha256Json({
    version: 1,
    articleContentHash: inspection?.contentHash ?? null,
    periodEvidenceHash,
    listEvidenceHash: list?.evidenceHash ?? null,
    catalogueContentHash: report.servantCatalogue?.contentHash ?? null,
    rateRule,
    featured,
  });
  return {
    status: issues.length
      ? ("HELD" as const)
      : ("REQUIRES_ROSTER_REVIEW" as const),
    issues: [...new Set(issues)],
    evidenceHash,
    listEvidenceHash: list?.evidenceHash ?? null,
    catalogueContentHash: report.servantCatalogue?.contentHash ?? null,
    nonRosterPeriodEvidence,
    rateRule,
    featured,
    publicationAllowed: false as const,
  };
}

export function jpBannerPickupSelections(inspection: Inspection) {
  const sections =
    completeJpHtmlPickupSections(inspection) ??
    completeJpRecurringPickupSections(inspection) ??
    inspection.htmlPickupSections.sections;
  if (sections.length)
    return sections.map((section) => ({
      sectionId: section.sectionId,
      evidenceHash: section.evidenceHash,
    }));
  const periods = inspection.schedule.periods.filter((period) =>
    ["ARTICLE_ENVELOPE", "LABELLED_SUMMON"].includes(period.scope),
  );
  return periods.length === 1
    ? [{ sectionId: undefined, evidenceHash: periods[0]!.evidenceHash }]
    : [];
}

export function previewJpPickupRoster(
  report: Report,
  inspection: Inspection | null | undefined,
  selection: { sectionId?: string; evidenceHash: string },
) {
  if (!selection.sectionId)
    return previewJpBannerRoster(report, inspection, selection.evidenceHash);
  const section = inspection?.htmlPickupSections.sections.find(
    (section) => section.sectionId === selection.sectionId,
  );
  const issues = [
    ...jpBannerRosterSourceIssues(inspection),
    ...(section?.issues ?? ["PICKUP_SECTION_NOT_FOUND"]),
  ];
  if (section?.evidenceHash !== selection.evidenceHash)
    issues.push("PICKUP_EVIDENCE_CHANGED");
  if (
    report.servantCatalogue?.status !== "SUCCEEDED" ||
    !report.servantCatalogue.contentHash
  )
    issues.push("ROSTER_CATALOGUE_UNAVAILABLE");
  if (
    inspection?.schedule.unparsedPeriods.some(
      (period) =>
        !nonRosterPeriodReason(period.context, inspection ?? undefined),
    )
  )
    issues.push("UNPARSED_PERIOD_EVIDENCE");
  const members = (section?.names ?? []).flatMap((member) => {
    issues.push(...(member.detailReferenceIssues ?? []));
    const identity = member.catalogueIdentity;
    const candidate = identity?.candidates.find(
      (candidate) => candidate.servantId === identity.servantId,
    );
    if (member.identityStatus !== "MATCHED" || !candidate) {
      issues.push("ROSTER_CATALOGUE_IDENTITY_UNRESOLVED");
      return [];
    }
    return [
      {
        servantId: candidate.servantId,
        rarity: candidate.rarity,
        className: candidate.className,
      },
    ];
  });
  const proposal = previewStandardBannerRoster(members);
  if (
    new Set(members.map((member) => member.servantId)).size !== members.length
  )
    issues.push("DUPLICATE_ROSTER_IDENTITY");
  issues.push(
    ...proposal.issues,
    ...(inspection?.schedule.pendingEvidence.filter((issue) =>
      [
        "INCOMPLETE_ARTICLE_EVIDENCE",
        ...(inspection && completeJpHtmlPickupWindows(inspection)
          ? []
          : ["IMAGE_SCHEDULE_UNINTERPRETED"]),
      ].includes(issue),
    ) ?? []),
  );
  return { ...proposal, issues: [...new Set(issues)] };
}

const identifier = z
  .string()
  .min(1)
  .max(GLOBAL_BANNER_PUBLICATION_LIMITS.maxIdentifierCharacters);
const evidenceHash = z.string().regex(/^[a-f0-9]{64}$/u);
export const jpBannerCampaignReviewSchema = z
  .object({
    sourceKey: bannerCampaignKeySchema,
    name: z.string().trim().min(1).max(BANNER_SYNC_LIMITS.maxTextCharacters),
    familyId: identifier.nullable(),
    pickups: z
      .array(
        z
          .object({
            sourceKey: identifier.regex(
              /^publisher:JP:pickup:[a-z0-9][a-z0-9_-]*$/u,
            ),
            sourceUrl: z.url().refine(isJpBannerPickupUrl),
            articleContentHash: evidenceHash,
            periodEvidenceHash: evidenceHash,
            sectionId: identifier.optional(),
            classRotationEvidenceHash: evidenceHash.optional(),
            targetId: identifier.optional(),
            fields: bannerImportFieldSelectionSchema.optional(),
            completeRoster: z.boolean(),
            standardRates: z.boolean(),
            acknowledgeRemovedTargets: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(GLOBAL_BANNER_PUBLICATION_LIMITS.maxBindings),
  })
  .strict();
export type JpBannerCampaignReview = z.infer<
  typeof jpBannerCampaignReviewSchema
>;
export type JpBannerCampaignAnchor = {
  revision: number;
  jpResetDay: Date;
  naResetDay: Date;
  referenceStartsAt: Date;
  sourceStartsAt: Date;
  effectiveStartsAt: Date;
};

export function prepareJpBannerCampaign(
  report: Report,
  review: JpBannerCampaignReview,
  anchor: JpBannerCampaignAnchor | null,
  currentValues: ReadonlyMap<string, BannerImportValues> = new Map(),
): BannerImportCampaign {
  return {
    sourceKey: review.sourceKey,
    sourceRegion: "JP",
    name: review.name,
    pickups: review.pickups.map((selection) => {
      const article = report.articles.find(
        (article) => article.url === selection.sourceUrl,
      )?.inspection;
      const section = selection.sectionId
        ? article?.htmlPickupSections.sections.find(
            (section) => section.sectionId === selection.sectionId,
          )
        : null;
      const issues: string[] = [];
      const fields = selection.fields ?? bannerImportFields;
      const projectsTiming = fields.includes("TIMING");
      if (
        report.status !== "succeeded" ||
        report.articleFailures.length ||
        (fields.includes("ROSTER") &&
          report.servantCatalogue.status !== "SUCCEEDED")
      )
        issues.push("SOURCE_COLLECTION_INCOMPLETE");
      if (article?.contentHash !== selection.articleContentHash)
        issues.push("ARTICLE_EVIDENCE_CHANGED");
      const reviewedClassRotation = Boolean(
        article &&
        section &&
        projectsTiming &&
        fields.includes("ROSTER") &&
        selection.classRotationEvidenceHash &&
        selection.classRotationEvidenceHash ===
          jpClassRotationEvidenceHash(article),
      );
      if (selection.classRotationEvidenceHash && !reviewedClassRotation)
        issues.push("CLASS_ROTATION_EVIDENCE_CHANGED");
      const rotationHolds = [
        "ROTATING_PICKUP_SCHEDULE_UNSUPPORTED",
        "ROTATING_SUMMON_COUNTER_CARRYOVER_UNSUPPORTED",
        "CLASS_ROTATION_PICKUP_DATES_UNBOUND",
      ];
      const unresolvedRotationHold = (issue: string) =>
        !reviewedClassRotation || !rotationHolds.includes(issue);
      issues.push(
        ...jpBannerRosterSourceIssues(article).filter(unresolvedRotationHold),
      );
      const period = selection.sectionId
        ? section?.period
        : article?.schedule.periods.find(
            (period) => period.evidenceHash === selection.periodEvidenceHash,
          );
      const evidenceHash = selection.sectionId
        ? section?.evidenceHash
        : period?.evidenceHash;
      if (evidenceHash !== selection.periodEvidenceHash)
        issues.push("PICKUP_EVIDENCE_CHANGED");
      const { featured: roster, issues: rosterIssues } = previewJpPickupRoster(
        report,
        article,
        {
          sectionId: selection.sectionId,
          evidenceHash: selection.periodEvidenceHash,
        },
      );
      const recurring =
        projectsTiming &&
        fields.includes("ROSTER") &&
        article &&
        section &&
        (reviewedClassRotation ||
          completeJpRecurringPickupSections(article)?.includes(section))
          ? article.schedule.recurringSchedule
          : null;
      if (fields.includes("ROSTER"))
        issues.push(
          ...rosterIssues.filter(
            (issue) =>
              unresolvedRotationHold(issue) &&
              (!recurring || issue !== "RECURRING_PICKUP_REQUIRES_LINEUPS"),
          ),
        );
      if (
        fields.includes("ROSTER") &&
        (!selection.completeRoster || !selection.standardRates)
      )
        issues.push("ROSTER_REVIEW_REQUIRED");
      if (
        article?.schedule.pendingEvidence.includes(
          "INCOMPLETE_ARTICLE_EVIDENCE",
        )
      )
        issues.push("INCOMPLETE_ARTICLE_EVIDENCE");
      const standalone = review.familyId === null;
      if (projectsTiming && !anchor && !standalone)
        issues.push("VERIFIED_FAMILY_PROJECTION_ANCHOR_REQUIRED");
      const projection =
        standalone && article
          ? previewJpBannerProjection(
              article.schedule,
              article.kind,
              article.htmlPickupSections.sections,
            )
          : null;
      const projected = selection.sectionId
        ? projection?.htmlSectionWindows.find(
            (window) =>
              window.sectionId === selection.sectionId &&
              window.sectionEvidenceHash === selection.periodEvidenceHash,
          )
        : projection?.windows.find(
            (window) =>
              window.periodEvidenceHash === selection.periodEvidenceHash,
          );
      const envelope = article?.schedule.periods.find(
        (period) =>
          period.evidenceHash === projection?.anchorPeriodEvidenceHash,
      );
      const sourceStartsAt =
        recurring?.windows[0]?.startsAt ?? period?.startsAt;
      const sourceEndsAt = recurring?.windows.at(-1)?.endsAt ?? period?.endsAt;
      const noticeProjection =
        standalone &&
        sourceStartsAt &&
        sourceEndsAt &&
        (recurring || (envelope?.startsAt && envelope.endsAt))
          ? {
              sourceStartsAt,
              sourceEndsAt,
              anchorStartsAt: recurring ? sourceStartsAt : envelope!.startsAt!,
              anchorEndsAt: recurring ? sourceEndsAt : envelope!.endsAt!,
            }
          : undefined;
      const noticeWindow =
        projection &&
        (recurring ||
          (!projection.issues.length &&
            projected?.status === "PROJECTED" &&
            projected.projectedStartsAt &&
            projected.projectedEndsAt))
          ? noticeProjection && projectJpNoticeWindow(noticeProjection)
          : null;
      const window = standalone
        ? noticeWindow
        : anchor && sourceStartsAt && sourceEndsAt
          ? bannerWindowFromEventStart(
              {
                sourceStartsAt: new Date(sourceStartsAt),
                sourceEndsAt: new Date(sourceEndsAt),
              },
              anchor,
              anchor.sourceStartsAt,
              anchor.effectiveStartsAt,
            )
          : null;
      const lineupWindows: BannerImportLineupWindow[] = [];
      if (recurring && projectsTiming) {
        for (const source of recurring.windows) {
          const dates = noticeProjection
            ? projectJpNoticeWindow({
                ...noticeProjection,
                sourceStartsAt: source.startsAt,
                sourceEndsAt: source.endsAt,
              })
            : anchor
              ? bannerWindowFromEventStart(
                  {
                    sourceStartsAt: new Date(source.startsAt),
                    sourceEndsAt: new Date(source.endsAt),
                  },
                  anchor,
                  anchor.sourceStartsAt,
                  anchor.effectiveStartsAt,
                )
              : null;
          if (dates?.endsAt)
            lineupWindows.push({
              sourceStartsAt: source.startsAt,
              sourceEndsAt: source.endsAt,
              startsAt: dates.startsAt.toISOString(),
              endsAt: dates.endsAt.toISOString(),
            });
        }
        if (lineupWindows.length !== recurring.windows.length)
          issues.push("LINEUP_PROJECTION_UNAVAILABLE");
      }
      const timingIssues = period?.issues.filter(
        (issue) => !(selection.sectionId && issue === "SUBJECT_LABEL_MISSING"),
      );
      if (projectsTiming && (!window?.endsAt || timingIssues?.length))
        issues.push("EXACT_PICKUP_PERIOD_REQUIRED");
      const base = currentValues.get(selection.sourceKey);
      const clocks =
        !projectsTiming && base
          ? {
              startsAt: new Date(base.startsAt),
              endsAt: base.endsAt ? new Date(base.endsAt) : null,
            }
          : window;
      const values = clocks
        ? {
            name: section
              ? `${review.name}: ${section.names.map((member) => member.name).join(" / ")}`
              : (article?.title ?? review.name),
            sourceUrl: selection.sourceUrl,
            startsAt: clocks.startsAt.toISOString(),
            endsAt: clocks.endsAt?.toISOString() ?? null,
            startsAtPrecision:
              !projectsTiming && base
                ? base.startsAtPrecision
                : ("EXACT" as const),
            endsAtPrecision:
              !projectsTiming && base
                ? base.endsAtPrecision
                : ("EXACT" as const),
            status: "PROJECTED" as const,
            sourceRegion: "JP_PROJECTED",
            familyId: review.familyId,
            featured: roster
              .map(({ servantId, soloRateUp }) => ({ servantId, soloRateUp }))
              .sort((a, b) => a.servantId - b.servantId),
          }
        : null;
      return {
        sourceKey: selection.sourceKey,
        sourceUrl: selection.sourceUrl,
        articleContentHash: selection.articleContentHash,
        periodEvidenceHash: selection.periodEvidenceHash,
        fields,
        familyId: review.familyId,
        targetId: selection.targetId,
        acknowledgeRemovedTargets: selection.acknowledgeRemovedTargets,
        values,
        roster,
        issues: [...new Set(issues)],
        ...(lineupWindows.length ? { lineupWindows } : {}),
        ...(projectsTiming && noticeProjection ? { noticeProjection } : {}),
        ...(projectsTiming &&
        review.familyId &&
        anchor &&
        sourceStartsAt &&
        sourceEndsAt
          ? {
              timing: {
                familyId: review.familyId,
                revision: anchor.revision,
                sourceStartsAt,
                sourceEndsAt,
                appliedAnchorStartsAt: anchor.effectiveStartsAt.toISOString(),
              },
            }
          : {}),
      };
    }),
  };
}
