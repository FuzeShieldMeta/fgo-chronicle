import { isImportTransactionConflict } from "./import-progress";
import {
  bannerImportContentHash,
  bannerImportValues,
  matchAutomaticBannerTarget,
  matchBannerAggregateAliases,
  bannerMatchesWindow,
  bannerOverlapsWindow,
} from "./banner-import-engine";
import {
  hasJpOrdinarySummonEvidence,
  jpBannerPickupSelections,
  previewJpPickupRoster,
  jpBannerRosterSourceIssues,
  completeJpHtmlPickupSections,
  completeJpHtmlPickupWindows,
  completeJpRecurringPickupSections,
  jpHtmlPickupServantCountMismatch,
  prepareJpBannerCampaign,
  type JpBannerCampaignReview,
} from "./jp-banner-roster";
import { sha256Json as hash } from "./evidence-hash";
import type { PrismaClient } from "../../../generated/prisma";
import {
  GLOBAL_SOURCE_LIMITS,
  GLOBAL_BANNER_PUBLICATION_LIMITS,
} from "~/shared/global-reconciliation-config";
import { JP_BANNER_PROJECTION_RULE } from "./jp-banner-projection";
import { JP_BANNER_DISCOVERY_LIMITS } from "./jp-banner-discovery";
import {
  jpBannerOccurrences,
  bannerEventCampaignKey,
  preferEnglishCampaignName,
  publisherCampaignTitleMatchesPickup,
  pickupIntroducesPublisherEvent,
  pickupMatchesPublisherCampaign,
  weeklyJpCampaignLabel,
} from "./banner-campaign";
import {
  bannerAnchorSourceFactsHash,
  deriveBannerFamilyTimingAnchor,
  bannerWindowFromEventStart,
} from "./banner-family-timing-reference";
import { effectiveEvent, eventIsHidden } from "./effective-schedule";
import { normaliseAnnouncementName } from "./global-announcement-match";
import {
  applyBannerCampaignImport,
  previewBannerCampaignImport,
  automaticBannerImportPolicy,
} from "./banner-import-execution";
import type { BannerImportCampaign } from "./banner-import-engine";
import type { GlobalSourceAuthority } from "./global-source-authority";
import { requireSourceAuthority } from "./global-source-authority";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";

type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
export type FandomPublisherReference = {
  eventSourceKey: string;
  fandomUrl: string;
  publisherUrl: string;
  startsAt: string;
  endsAt: string;
};
const normalized = (value: string) =>
  normaliseAnnouncementName(value).replace(/\s/gu, "");
const stripKatakanaRuby = (value: string) =>
  value.replace(/[（(][\p{Script=Katakana}ー･・\s]+[)）]/gu, "");

function sourceEndMinute(value: Date | null) {
  if (!value) return null;
  const minute = new Date(value);
  minute.setUTCSeconds(0, 0);
  return minute.toISOString();
}

export async function planJpSourceCampaigns(
  database: PrismaClient,
  reports: readonly Report[],
  asOf: Date,
  fandomPublisherReferences: readonly FandomPublisherReference[] = [],
) {
  const occurrences = jpBannerOccurrences(reports);
  const articles = reports.flatMap((report) => report.articles);
  const report = {
    ...reports[0]!,
    articles,
    servantCatalogue:
      reports.find((report) => report.servantCatalogue.status === "SUCCEEDED")
        ?.servantCatalogue ?? reports[0]!.servantCatalogue,
  };
  const [families, targets, catalogue, parents] = await Promise.all([
    database.eventFamily.findMany({
      include: {
        bannerTimingAnchor: {
          include: {
            event: {
              include: {
                curation: true,
                globalBaseline: true,
                dateOverlay: true,
              },
            },
          },
        },
        events: {
          where: { sourceRegion: "JP" },
          include: { curation: true, globalBaseline: true, dateOverlay: true },
        },
      },
      orderBy: { id: "asc" },
      take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
    }),
    database.banner.findMany({
      include: {
        featured: true,
        sourceIdentities: true,
        sourcePublication: true,
        dateOverlay: true,
        summonLineups: { select: { id: true } },
      },
      orderBy: { id: "asc" },
      take: JP_BANNER_DISCOVERY_LIMITS.maxBanners + 1,
    }),
    database.servant.findMany({ select: { id: true, name: true } }),
    database.bannerCampaign.findMany({
      take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
    }),
  ]);
  if (
    parents.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords ||
    families.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords ||
    targets.length > JP_BANNER_DISCOVERY_LIMITS.maxBanners
  )
    throw Error("Source campaign inventory exceeds the collection limit.");
  type FamilyReference = {
    stored: NonNullable<(typeof families)[number]["bannerTimingAnchor"]> | null;
    proposed: BannerImportCampaign["projectionAnchor"];
  };
  const timingReferences = new Map<string, FamilyReference>(
    families.map((family) => {
      if (family.bannerTimingAnchor)
        return [
          family.id,
          { stored: family.bannerTimingAnchor, proposed: undefined },
        ] as const;
      const candidates = family.events.flatMap((event) => {
        const anchor = deriveBannerFamilyTimingAnchor(event);
        return anchor ? [{ event, anchor }] : [];
      });
      const selected = candidates.length === 1 ? candidates[0] : null;
      if (!selected)
        return [family.id, { stored: null, proposed: undefined }] as const;
      const { event, anchor } = selected;
      return [
        family.id,
        {
          proposed: anchor,
          stored: {
            ...anchor,
            jpResetDay: new Date(anchor.jpResetDay),
            naResetDay: new Date(anchor.naResetDay),
            referenceStartsAt: new Date(anchor.referenceStartsAt),
            sourceContentHash: null,
            updatedAt: event.updatedAt,
            revision: 1,
            event,
          },
        },
      ] as const;
    }),
  );
  const names = new Map(catalogue.map((servant) => [servant.id, servant.name]));
  const parentNames = new Map(
    parents.map((parent) => [parent.sourceKey, parent.name]),
  );
  const standaloneCampaignKeys = new Set(
    parents
      .filter((parent) => !parent.eventId && parent.sourceRegion === "JP")
      .map((parent) => parent.sourceKey),
  );
  const held: {
    sourceUrl: string;
    sectionId: string | null;
    issues: string[];
    candidateIds?: string[];
  }[] = [];
  const groups = new Map<string, BannerImportCampaign>();
  const through = new Date(asOf);
  through.setUTCFullYear(
    through.getUTCFullYear() + JP_BANNER_PROJECTION_RULE.projectionYears,
  );
  const notices = new Map(
    articles.flatMap((article) =>
      article.inspection ? [[article.url, article.inspection] as const] : [],
    ),
  );
  const fandomReferences = new Map<string, FandomPublisherReference>();
  for (const reference of fandomPublisherReferences) {
    const previous = fandomReferences.get(reference.eventSourceKey);
    if (previous && JSON.stringify(previous) !== JSON.stringify(reference))
      throw Error("Conflicting Fandom publisher references.");
    fandomReferences.set(reference.eventSourceKey, reference);
  }
  for (const occurrence of occurrences) {
    const article = occurrence.article;
    const hold = (issues: string[], sectionId: string | null = null) =>
      held.push({
        sourceUrl: article.url,
        sectionId,
        issues: [...new Set(issues)],
      });
    if (!occurrence.sourceUrl && !occurrence.parentUrls.length) {
      hold(occurrence.issues);
      continue;
    }
    const sourceIssues = jpBannerRosterSourceIssues(article);
    if (sourceIssues.length) {
      hold(sourceIssues);
      continue;
    }
    if (!hasJpOrdinarySummonEvidence(article)) {
      hold(["ORDINARY_SUMMON_EVIDENCE_REQUIRED"]);
      continue;
    }
    const completeWindows = completeJpHtmlPickupWindows(article);
    if (
      completeWindows &&
      jpHtmlPickupServantCountMismatch(article, completeWindows)
    ) {
      hold(["PICKUP_GROUP_SERVANT_COUNT_MISMATCH"]);
      continue;
    }
    const selections = jpBannerPickupSelections(article);
    const sourcePickups = selections.flatMap((selection) => {
      const period = selection.sectionId
        ? article.htmlPickupSections.sections.find(
            (section) => section.sectionId === selection.sectionId,
          )?.period
        : article.schedule.periods.find(
            (period) => period.evidenceHash === selection.evidenceHash,
          );
      const proposal = previewJpPickupRoster(report, article, selection);
      return !proposal.issues.length &&
        period?.startsAt &&
        period.endsAt &&
        !period.issues.some(
          (issue) =>
            !(selection.sectionId && issue === "SUBJECT_LABEL_MISSING"),
        )
        ? [
            {
              startsAt: Date.parse(period.startsAt),
              endsAt: Date.parse(period.endsAt),
              roster: proposal.featured,
            },
          ]
        : [];
    });
    const recurringSections = completeJpRecurringPickupSections(article);
    const incompleteGroup =
      article.schedule.summonGroupEvidence.some(
        ({ pickupCount }) => pickupCount > 1,
      ) &&
      !recurringSections &&
      completeWindows?.length !== sourcePickups.length;
    const aggregate =
      completeWindows &&
      sourcePickups.length > 1 &&
      sourcePickups.length === completeWindows.length
        ? {
            ids: new Set(
              sourcePickups.flatMap(({ roster }) =>
                roster.map(({ servantId }) => servantId),
              ),
            ),
            startsAt: Math.min(
              ...sourcePickups.map(({ startsAt }) => startsAt),
            ),
            endsAt: Math.max(...sourcePickups.map(({ endsAt }) => endsAt)),
          }
        : null;
    const related = new Set([article.url, ...occurrence.parentUrls]);
    const siblings = new Set(
      occurrences
        .filter((other) =>
          occurrence.sourceUrl
            ? other.sourceUrl === occurrence.sourceUrl
            : other.parentUrls.some((url) =>
                occurrence.parentUrls.includes(url),
              ),
        )
        .map((other) => other.article.url),
    );
    const sourceTargets = targets.filter(
      (target) =>
        target.sourceIdentities.some(
          (identity) => identity.sourceUrl === article.url,
        ) || target.sourceUrl === article.url,
    );
    const familyEvidenceOrder = [
      "REGISTERED_SOURCE",
      "LINKED_SOURCE",
      "PUBLISHER_CAMPAIGN_TITLE",
      "PUBLISHER_EVENT_REFERENCE",
      "NAMED_EVENT",
      "AGGREGATE_ROSTER",
      "PICKUP_ROSTER",
    ] as const;
    const familyEvidence = families.flatMap<{
      family: (typeof families)[number];
      basis: (typeof familyEvidenceOrder)[number];
    }>((family) => {
      if (sourceTargets.some((target) => target.familyId === family.id))
        return [{ family, basis: "REGISTERED_SOURCE" as const }];
      if (
        targets.some(
          (target) =>
            target.familyId === family.id &&
            target.sourceIdentities.some(
              (identity) =>
                related.has(identity.sourceUrl) ||
                siblings.has(identity.sourceUrl),
            ),
        ) ||
        family.events.some(
          (event) =>
            !eventIsHidden(event) &&
            event.sourceUrl &&
            related.has(event.sourceUrl),
        )
      )
        return [{ family, basis: "LINKED_SOURCE" as const }];
      const eventEvidence = family.events.flatMap((event) => {
        if (
          eventIsHidden(event) ||
          !event.sourceStartsAt ||
          event.sourceStartsAtPrecision !== "EXACT" ||
          !event.sourceEndsAt ||
          event.sourceEndsAtPrecision !== "EXACT"
        )
          return [];
        const reference = fandomReferences.get(event.sourceKey);
        const publisher = reference
          ? notices.get(reference.publisherUrl)
          : undefined;
        const linkedPublisher =
          reference &&
          publisher &&
          (occurrence.parentUrls.includes(reference.publisherUrl) ||
            (publisher.title &&
              !publisher.title.includes("召喚") &&
              !sourceTargets.some(
                (target) => !target.familyId && target.summonLineups.length > 0,
              ) &&
              article.linkedArticles.includes(reference.publisherUrl) &&
              article.schedule.periods.some((period) => {
                const eventEnd = sourceEndMinute(event.sourceEndsAt);
                if (
                  period.scope !== "ARTICLE_ENVELOPE" ||
                  period.issues.length ||
                  !period.startsAt ||
                  !period.endsAt ||
                  !eventEnd
                )
                  return false;
                if (
                  period.startsAt === reference.startsAt &&
                  period.endsAt === eventEnd
                )
                  return true;
                return (
                  period.startsAt >= reference.startsAt &&
                  period.endsAt <= eventEnd &&
                  Boolean(
                    article.title &&
                    publisherCampaignTitleMatchesPickup(
                      publisher.title!,
                      article.title,
                    ),
                  )
                );
              })));
        if (
          reference?.fandomUrl === event.sourceUrl &&
          reference.startsAt === event.sourceStartsAt.toISOString() &&
          reference.endsAt === event.sourceEndsAt.toISOString() &&
          linkedPublisher &&
          publisher?.schedule.periods.some(
            (period) =>
              period.startsAt === reference.startsAt &&
              period.endsAt === sourceEndMinute(event.sourceEndsAt) &&
              period.issues.every((issue) => issue === "SUBJECT_LABEL_MISSING"),
          )
        )
          return [
            occurrence.parentUrls.includes(reference.publisherUrl) &&
            publisher?.title &&
            article.title &&
            publisherCampaignTitleMatchesPickup(publisher.title, article.title)
              ? ("PUBLISHER_CAMPAIGN_TITLE" as const)
              : ("PUBLISHER_EVENT_REFERENCE" as const),
          ];
        const name = normalized(event.name);
        return name.length > 0 &&
          [...related].some((url) => {
            const notice = notices.get(url);
            const rawTitle = notice?.title ?? "";
            if (
              !notice ||
              (!normalized(rawTitle).includes(name) &&
                !normalized(stripKatakanaRuby(rawTitle)).includes(name))
            )
              return false;
            return notice.schedule.periods.some(
              (period) =>
                period.startsAt === event.sourceStartsAt!.toISOString() &&
                period.endsAt !== null &&
                period.endsAt === sourceEndMinute(event.sourceEndsAt),
            );
          })
          ? ["NAMED_EVENT" as const]
          : [];
      });
      const eventBasis = familyEvidenceOrder.find((basis) =>
        eventEvidence.some((evidence) => evidence === basis),
      );
      if (eventBasis) return [{ family, basis: eventBasis }];
      const anchor = timingReferences.get(family.id)!.stored;
      const event = anchor?.event;
      if (
        !anchor?.referenceStartsAt ||
        !event?.sourceStartsAt ||
        eventIsHidden(event)
      )
        return [];
      const sourceAnchor = event.sourceStartsAt;
      const reference = {
        ...anchor,
        referenceStartsAt: anchor.referenceStartsAt,
      };
      const effectiveStart = effectiveEvent(event).startsAt;
      const project = ({
        startsAt,
        endsAt,
      }: {
        startsAt: number;
        endsAt: number;
      }) =>
        bannerWindowFromEventStart(
          {
            sourceStartsAt: new Date(startsAt),
            sourceEndsAt: new Date(endsAt),
          },
          reference,
          sourceAnchor,
          effectiveStart,
        );
      const projectedTargets = targets.filter(
        (target) =>
          target.familyId === family.id &&
          target.sourceRegion === "JP_PROJECTED",
      );
      if (aggregate) {
        const window = project(aggregate);
        const end = window?.endsAt;
        if (
          window &&
          end &&
          projectedTargets.some(
            (target) =>
              target.status === "PROJECTED" &&
              !target.hidden &&
              !target.dateOverlay &&
              !target.summonLineups.length &&
              (!target.sourceUrl || target.sourceUrl === article.url) &&
              target.featured.length > 0 &&
              target.featured.length <= aggregate.ids.size &&
              target.featured.every(({ servantId }) =>
                aggregate.ids.has(servantId),
              ) &&
              bannerMatchesWindow(
                target,
                window.startsAt.getTime(),
                end.getTime(),
              ),
          )
        )
          return [{ family, basis: "AGGREGATE_ROSTER" as const }];
      }
      for (const pickup of sourcePickups) {
        const ids = new Set(pickup.roster.map(({ servantId }) => servantId));
        const window = project(pickup);
        const end = window?.endsAt;
        if (
          window &&
          end &&
          projectedTargets.some(
            (target) =>
              bannerOverlapsWindow(
                target,
                window.startsAt.getTime(),
                end.getTime(),
              ) &&
              target.featured.length === ids.size &&
              target.featured.every(({ servantId }) => ids.has(servantId)),
          )
        )
          return [{ family, basis: "PICKUP_ROSTER" as const }];
      }
      return [];
    });
    const strongest =
      familyEvidenceOrder
        .map((basis) => familyEvidence.filter((match) => match.basis === basis))
        .find((matches) => matches.length) ?? [];
    const familyCandidates = strongest.map((match) => match.family);
    if (familyCandidates.length > 1) {
      hold(["CAMPAIGN_FAMILY_AMBIGUOUS"]);
      continue;
    }
    const family = familyCandidates[0] ?? null;
    const reference = family ? timingReferences.get(family.id)! : null;
    const stored = reference?.stored;
    const proposed = reference?.proposed;
    const event = stored?.event;
    const parentNotice =
      !family && occurrence.parentUrls.length === 1
        ? notices.get(occurrence.parentUrls[0]!)
        : undefined;
    const verifiedParent =
      parentNotice?.title &&
      (pickupIntroducesPublisherEvent(
        parentNotice.title,
        article.evidenceBlocks,
      ) ||
        pickupMatchesPublisherCampaign(
          parentNotice.title,
          article.title,
          article.evidenceBlocks,
        ))
        ? parentNotice
        : undefined;
    if (
      !family &&
      ((!verifiedParent &&
        (occurrence.parentUrls.length ||
          occurrence.sourceUrl !== article.url)) ||
        sourceTargets.some(
          (target) =>
            Boolean(target.familyId) ||
            Boolean(target.sourcePublication?.timingAnchorFamilyId),
        ))
    ) {
      hold(["CAMPAIGN_EVENT_NOT_MATCHED"]);
      continue;
    }
    const anchor =
      stored?.referenceStartsAt &&
      event?.sourceStartsAt &&
      event.sourceStartsAtPrecision === "EXACT" &&
      effectiveEvent(event).startsAtPrecision === "EXACT" &&
      !eventIsHidden(event) &&
      stored.sourceFactsHash === bannerAnchorSourceFactsHash(event)
        ? {
            revision: stored.revision,
            jpResetDay: stored.jpResetDay,
            naResetDay: stored.naResetDay,
            referenceStartsAt: stored.referenceStartsAt,
            sourceStartsAt: event.sourceStartsAt,
            effectiveStartsAt: effectiveEvent(event).startsAt,
          }
        : null;
    if (family && !anchor) {
      hold(["EXACT_CAMPAIGN_EVENT_REFERENCE_REQUIRED"]);
      continue;
    }
    const existingEventParent = event
      ? parents.find((parent) => parent.eventId === event.id)
      : null;
    const parentMembers = family
      ? targets.filter(
          (target) =>
            target.familyId === family.id &&
            target.sourcePublication?.timingAnchorFamilyId === family.id &&
            target.sourceIdentities.some((identity) =>
              notices.has(identity.sourceUrl),
            ),
        )
      : sourceTargets;
    const existingKeys = [
      ...new Set(
        parentMembers.flatMap((target) =>
          target.sourceIdentities.flatMap((identity) =>
            identity.campaignKey ? [identity.campaignKey] : [],
          ),
        ),
      ),
    ];
    if (
      !family &&
      (existingKeys.length > 1 ||
        parents.some(
          (parent) => existingKeys.includes(parent.sourceKey) && parent.eventId,
        ))
    ) {
      hold(["CAMPAIGN_REASSOCIATION_REQUIRED"]);
      continue;
    }
    const campaignKey =
      existingEventParent?.sourceKey ??
      (existingKeys.length === 1
        ? existingKeys[0]!
        : event
          ? bannerEventCampaignKey(event.id)
          : `publisher:JP:campaign:${hash(verifiedParent?.url ?? article.url)}`);
    const rawCampaignName =
      parentNames.get(campaignKey) ??
      family?.name ??
      verifiedParent?.title ??
      article.title ??
      "";
    const campaignName = parentNames.has(campaignKey)
      ? rawCampaignName
      : (weeklyJpCampaignLabel(rawCampaignName) ?? rawCampaignName);
    if (!selections.length) {
      hold(["INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED"]);
      continue;
    }
    for (const selection of selections) {
      if (
        recurringSections &&
        !recurringSections.some(
          ({ sectionId }) => sectionId === selection.sectionId,
        )
      )
        continue;
      const registered = targets.flatMap((target) =>
        target.sourceIdentities
          .filter(
            (identity) =>
              identity.sourceUrl === article.url &&
              identity.periodEvidenceHash === selection.evidenceHash,
          )
          .map((identity) => ({ target, identity })),
      );
      if (registered.length > 1) {
        hold(["MULTIPLE_REGISTERED_IDENTITIES"], selection.sectionId);
        continue;
      }
      const binding = registered[0];
      const key =
        binding?.identity.sourceKey ??
        `publisher:JP:pickup:${hash([article.url, selection.sectionId ?? "article"])}`;
      const review: JpBannerCampaignReview = {
        sourceKey: campaignKey,
        name: campaignName,
        familyId: family?.id ?? null,
        pickups: [
          {
            sourceKey: key,
            sourceUrl: article.url,
            articleContentHash: article.contentHash,
            periodEvidenceHash: selection.evidenceHash,
            ...(selection.sectionId ? { sectionId: selection.sectionId } : {}),
            completeRoster: true,
            standardRates: true,
          },
        ],
      };
      const prepared = prepareJpBannerCampaign(report, review, anchor);
      const pickup = prepared.pickups[0]!;
      if (pickup.issues.length || !pickup.values) {
        hold(
          [
            ...pickup.issues,
            ...(!pickup.values ? ["PICKUP_VALUES_UNAVAILABLE"] : []),
          ],
          selection.sectionId,
        );
        continue;
      }
      const start = new Date(pickup.values.startsAt),
        end = pickup.values.endsAt ? new Date(pickup.values.endsAt) : null;
      if ((end && end < asOf) || start > through) continue;
      if (incompleteGroup && !binding) {
        hold(["PICKUP_GROUP_INCOMPLETE"], selection.sectionId);
        continue;
      }
      const target =
        binding?.target ?? matchAutomaticBannerTarget(pickup, targets, names);
      const promotingStandalone = Boolean(
        family &&
        event &&
        target?.familyId === null &&
        !target.sourcePublication?.timingAnchorFamilyId &&
        (!binding?.identity.campaignKey ||
          standaloneCampaignKeys.has(binding.identity.campaignKey)),
      );
      if (target) {
        pickup.targetId = target.id;
        pickup.fields = pickup.fields.filter(
          (field) =>
            field !== "NAME" ||
            target.sourcePublication?.ownedFields.includes("NAME"),
        );
        const publication = target.sourcePublication;
        if (
          !promotingStandalone &&
          publication?.ownedFields.includes("NAME") &&
          publication.sourceKey === pickup.sourceKey &&
          publication.articleContentHash === pickup.articleContentHash &&
          publication.periodEvidenceHash === pickup.periodEvidenceHash &&
          publication.publishedContentHash ===
            bannerImportContentHash(bannerImportValues(target))
        )
          pickup.values.name = target.name;
      }
      if (
        binding?.identity.campaignKey &&
        binding.identity.campaignKey !== campaignKey &&
        !promotingStandalone
      ) {
        hold(["CAMPAIGN_REASSOCIATION_REQUIRED"], selection.sectionId);
        continue;
      }
      const noticeKey = JSON.stringify([campaignKey, article.url]);
      const existing = groups.get(noticeKey);
      if (!existing) {
        groups.set(noticeKey, {
          ...prepared,
          ...(event ? { eventId: event.id } : {}),
          name: campaignName,
          projectionAnchor: proposed,
          pickups: [pickup],
        });
      } else existing.pickups = [...existing.pickups, pickup];
    }
  }
  const completeCounts = new Map(
    [...notices].flatMap(([url, article]) => {
      const sections = article.schedule.summonGroupEvidence.length
        ? completeJpHtmlPickupSections(article)
        : article.htmlPickupSections.sections;
      return sections?.length &&
        sections.every(
          (section) =>
            section.period &&
            section.period.issues.every(
              (issue) => issue === "SUBJECT_LABEL_MISSING",
            ) &&
            !section.issues.length &&
            section.names.length &&
            section.names.every(
              (member) => member.identityStatus === "MATCHED",
            ),
        )
        ? [[url, sections.length] as const]
        : [];
    }),
  );
  for (const campaign of groups.values()) {
    const matched = matchBannerAggregateAliases(
      campaign,
      targets,
      completeCounts,
    );
    if (matched.aliases.length) {
      campaign.aggregateAliases = matched.aliases;
      const [legacy] = matched.aliases;
      if (matched.aliases.length === 1 && !parentNames.has(campaign.sourceKey))
        campaign.name =
          preferEnglishCampaignName(
            campaign.name,
            targets.find(({ id }) => id === legacy!.bannerId)?.name,
          ) ?? campaign.name;
    }
    if (matched.issues.length)
      campaign.pickups = campaign.pickups.map((pickup) => ({
        ...pickup,
        issues: [...pickup.issues, ...matched.issues],
      }));
    if (!parentNames.has(campaign.sourceKey))
      campaign.name = weeklyJpCampaignLabel(campaign.name) ?? campaign.name;
  }
  const targetClaims = new Map<string, number>();
  const claims = (campaign: BannerImportCampaign) => [
    ...campaign.pickups.flatMap(({ targetId }) => (targetId ? [targetId] : [])),
    ...(campaign.aggregateAliases ?? []).map(({ bannerId }) => bannerId),
  ];
  for (const campaign of groups.values())
    for (const id of claims(campaign))
      targetClaims.set(id, (targetClaims.get(id) ?? 0) + 1);
  for (const [key, campaign] of groups) {
    const candidateIds = [
      ...new Set(
        claims(campaign).filter((id) => (targetClaims.get(id) ?? 0) > 1),
      ),
    ].sort();
    if (!candidateIds.length) continue;
    held.push({
      sourceUrl: campaign.pickups[0]!.sourceUrl,
      sectionId: null,
      issues: ["MULTIPLE_PICKUPS_MATCH_EXISTING_BANNER"],
      candidateIds,
    });
    groups.delete(key);
  }
  return {
    campaigns: [...groups.values()],
    held,
    inspectedArticles: articles.length,
  };
}

export type JpSourceImportState = {
  written: Map<string, "CREATE" | "ADOPT" | "UPDATE">;
  unchanged: Set<string>;
  writes: number;
};

export async function syncJpSourceCampaigns(
  database: PrismaClient,
  authority: GlobalSourceAuthority,
  reports: readonly Report[],
  asOf: Date,
  options: {
    dryRun?: boolean;
    state?: JpSourceImportState;
    fandomPublisherReferences?: readonly FandomPublisherReference[];
  } = {},
) {
  await requireSourceAuthority(database, authority);
  let plan = await planJpSourceCampaigns(
    database,
    reports,
    asOf,
    options.fandomPublisherReferences,
  );
  const output = {
    status: "success" as "success" | "failed",
    failedCampaign: null as string | null,
    examined: 0,
    created: 0,
    adopted: 0,
    updated: 0,
    unchanged: 0,
    wouldChange: 0,
    passes: 0,
    converged: false,
    held: [...plan.held],
  };
  const state = (options.dryRun ? undefined : options.state) ?? {
    written: new Map<string, "CREATE" | "ADOPT" | "UPDATE">(),
    unchanged: new Set<string>(),
    writes: 0,
  };
  const { written, unchanged } = state;
  const policy = automaticBannerImportPolicy();
  const sectionsByNotice = new Map(
    reports.flatMap(({ articles }) =>
      articles.map(
        ({ url, inspection }) =>
          [
            url,
            new Map(
              inspection?.htmlPickupSections.sections.map(
                ({ sectionId, evidenceHash }) => [evidenceHash, sectionId],
              ),
            ),
          ] as const,
      ),
    ),
  );
  passes: for (
    let pass = 1;
    pass <= GLOBAL_BANNER_PUBLICATION_LIMITS.maxDiscoveryPasses;
    pass++
  ) {
    if (pass > 1)
      plan = await planJpSourceCampaigns(
        database,
        reports,
        asOf,
        options.fandomPublisherReferences,
      );
    output.passes = pass;
    output.examined = plan.campaigns.reduce(
      (count, campaign) => count + campaign.pickups.length,
      0,
    );
    output.held = [...plan.held];
    let changes = 0;
    for (const campaign of plan.campaigns) {
      for (let attempt = 1; ; attempt++) {
        try {
          const preview = await previewBannerCampaignImport(
            database,
            campaign,
            policy,
          );
          const blocked = preview.rows.some((row) => row.status === "HELD");
          for (const row of preview.rows)
            if (row.status === "UNCHANGED" && !written.has(row.sourceKey))
              unchanged.add(row.sourceKey);
          if (blocked) {
            const pickups = new Map(
              campaign.pickups.map((pickup) => [pickup.sourceKey, pickup]),
            );
            for (const row of preview.rows) {
              if (row.status === "UNCHANGED") continue;
              const pickup = pickups.get(row.sourceKey)!;
              output.held.push({
                sourceUrl: pickup.sourceUrl,
                sectionId:
                  sectionsByNotice
                    .get(pickup.sourceUrl)
                    ?.get(pickup.periodEvidenceHash) ?? null,
                issues: row.issues.length
                  ? row.issues
                  : ["CAMPAIGN_MEMBER_HELD"],
                ...(row.candidateIds.length
                  ? { candidateIds: row.candidateIds }
                  : {}),
              });
            }
            break;
          }
          if (options.dryRun) {
            output.wouldChange +=
              preview.rows.filter((row) => row.status !== "UNCHANGED").length +
              preview.aggregateChanges +
              preview.campaignChanges;
            break;
          }
          const result = await applyBannerCampaignImport(
            database,
            authority,
            campaign,
            policy,
            {
              expectedFingerprint: preview.fingerprint,
              reason:
                "Imported JP announcement pickups using the verified event reference and catalogue.",
            },
          );
          const mutations =
            result.created +
            result.adopted +
            result.updated +
            preview.aggregateChanges +
            preview.campaignChanges;
          changes += mutations;
          state.writes += mutations;
          for (const row of preview.rows)
            if (row.status !== "UNCHANGED") {
              if (written.get(row.sourceKey) !== "CREATE")
                written.set(row.sourceKey, row.operation);
              unchanged.delete(row.sourceKey);
            }
          break;
        } catch (error) {
          if (
            isImportTransactionConflict(error) &&
            attempt < GLOBAL_SOURCE_LIMITS.transactionAttempts
          ) {
            await new Promise((resolve) =>
              setTimeout(
                resolve,
                GLOBAL_SOURCE_LIMITS.transactionRetryDelayMs * attempt,
              ),
            );
            continue;
          }
          output.status = "failed";
          output.failedCampaign = campaign.sourceKey;
          break passes;
        }
      }
    }
    if (options.dryRun) {
      output.converged = output.wouldChange === 0;
      break;
    }
    if (!changes) {
      output.converged = true;
      break;
    }
    if (pass === GLOBAL_BANNER_PUBLICATION_LIMITS.maxDiscoveryPasses) {
      output.status = "failed";
      output.failedCampaign = "discovery-did-not-converge";
    }
  }
  output.created = [...written.values()].filter(
    (operation) => operation === "CREATE",
  ).length;
  output.adopted = [...written.values()].filter(
    (operation) => operation === "ADOPT",
  ).length;
  output.updated = [...written.values()].filter(
    (operation) => operation === "UPDATE",
  ).length;
  output.unchanged = unchanged.size;
  return output;
}
