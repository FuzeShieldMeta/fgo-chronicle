import { bannerCampaignKeySchema } from "./banner-campaign";
import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import { z } from "zod";
import { GLOBAL_BANNER_PUBLICATION_LIMITS } from "~/shared/global-reconciliation-config";
import { isJpBannerPickupUrl } from "./jp-banner-source-url";
import { bannerWindowFromEventStart } from "./banner-family-timing-reference";
import {
  bannerImportFields,
  bannerImportFieldSelectionSchema,
  type BannerImportCampaign,
  type BannerImportValues,
} from "./banner-import-engine";

import { createHash } from "node:crypto";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import { previewStandardBannerRoster } from "./banner-roster";

type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
type Inspection = NonNullable<Report["articles"][number]["inspection"]>;

/** Classify only demonstrably non-roster prose; preserve the original schedule diagnostics. */
export function nonRosterPeriodReason(context: string) {
  const text = context
    .normalize("NFKC")
    .replace(/\s+/gu, "")
    .replace(
      /^【\d+月\d+日\([月火水木金土日]\)\d+:\d+文章(?:調整|更新)】/u,
      "",
    );
  if (
    /\d+種類の召喚が期間毎に切り替わり/u.test(text) &&
    !/\d+(?:年|月|日|[:：])/u.test(text)
  )
    return "PICKUP_ROTATION_SUMMARY" as const;
  if (
    /^[◆◇]*概念礼装に関するご注意[◆◇]/u.test(text) &&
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
  if (
    counts.length !== 1 ||
    sections.length !== counts[0] ||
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
      (period) => !nonRosterPeriodReason(period.context),
    )
  )
    return null;
  return sections;
}

export function completeJpHtmlPickupSections(inspection: Inspection) {
  const sections = completeJpHtmlPickupWindows(inspection);
  return sections?.every((section) =>
    section.names.every((member) => member.identityStatus === "MATCHED"),
  )
    ? sections
    : null;
}

export function jpBannerRosterSourceIssues(
  inspection: Inspection | null | undefined,
) {
  const issues: string[] = [];
  if (inspection?.kind !== "SUMMON_CONTENT" || inspection?.restrictionEvidence)
    issues.push("ROSTER_SOURCE_NOT_ELIGIBLE");
  const claims = (inspection?.evidenceBlocks ?? []).map((block) =>
    block.normalize("NFKC").replace(/\s+/gu, ""),
  );
  if (
    claims.some((claim) =>
      /有償聖晶石(?:\d+個)?(?:でのみ|のみで|限定|専用)/u.test(claim),
    )
  )
    issues.push("RESTRICTED_SUMMON_NOTICE");
  if (
    claims.some((claim) =>
      /日替わり(?:で|に)(?:ピックアップ|切り替)|ピックアップ対象(?:は|が)日替わり/u.test(
        claim,
      ),
    )
  )
    issues.push("ROTATING_PICKUP_SCHEDULE_UNSUPPORTED");
  if (
    claims.some((claim) =>
      /召喚(?:の)?(?:期間|日時|日程).*(?:変更|訂正|延長)/u.test(claim),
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
    const reason = nonRosterPeriodReason(row.context);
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
  const evidenceHash = createHash("sha256")
    .update(
      JSON.stringify({
        version: 1,
        articleContentHash: inspection?.contentHash ?? null,
        periodEvidenceHash,
        listEvidenceHash: list?.evidenceHash ?? null,
        catalogueContentHash: report.servantCatalogue?.contentHash ?? null,
        rateRule,
        featured,
      }),
    )
    .digest("hex");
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
      (period) => !nonRosterPeriodReason(period.context),
    )
  )
    issues.push("UNPARSED_PERIOD_EVIDENCE");
  const members = (section?.names ?? []).flatMap((member) => {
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
    familyId: identifier,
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
      issues.push(...jpBannerRosterSourceIssues(article));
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
      if (fields.includes("ROSTER")) issues.push(...rosterIssues);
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
      if (projectsTiming && !anchor)
        issues.push("VERIFIED_FAMILY_PROJECTION_ANCHOR_REQUIRED");
      const window =
        anchor && period?.startsAt && period.endsAt
          ? bannerWindowFromEventStart(
              {
                sourceStartsAt: new Date(period.startsAt),
                sourceEndsAt: new Date(period.endsAt),
              },
              anchor,
              anchor.sourceStartsAt,
              anchor.effectiveStartsAt,
            )
          : null;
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
        ...(projectsTiming && anchor && period?.startsAt && period.endsAt
          ? {
              timing: {
                familyId: review.familyId,
                revision: anchor.revision,
                sourceStartsAt: period.startsAt,
                sourceEndsAt: period.endsAt,
                appliedAnchorStartsAt: anchor.effectiveStartsAt.toISOString(),
              },
            }
          : {}),
      };
    }),
  };
}
