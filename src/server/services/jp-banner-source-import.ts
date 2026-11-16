import { isImportTransactionConflict } from "./import-progress";
import {
  matchAutomaticBannerTarget,
  matchBannerAggregateAliases,
} from "./banner-import-engine";
import {
  hasJpOrdinarySummonEvidence,
  jpBannerPickupSelections,
  previewJpPickupRoster,
  jpBannerRosterSourceIssues,
  completeJpHtmlPickupSections,
  prepareJpBannerCampaign,
  type JpBannerCampaignReview,
} from "./jp-banner-roster";
import { createHash } from "node:crypto";
import type { PrismaClient } from "../../../generated/prisma";
import {
  GLOBAL_SOURCE_LIMITS,
  GLOBAL_BANNER_PUBLICATION_LIMITS,
} from "~/shared/global-reconciliation-config";
import { JP_BANNER_PROJECTION_RULE } from "./jp-banner-projection";
import { JP_BANNER_DISCOVERY_LIMITS } from "./jp-banner-discovery";
import { jpBannerOccurrences, bannerEventCampaignKey } from "./banner-campaign";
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
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalized = (value: string) =>
  normaliseAnnouncementName(value).replace(/\s/gu, "");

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
  const held: {
    sourceUrl: string;
    sectionId: string | null;
    issues: string[];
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
        ? [{ period, roster: proposal.featured }]
        : [];
    });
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
      "NAMED_EVENT",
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
      const namedEvent = family.events.some((event) => {
        if (
          eventIsHidden(event) ||
          !event.sourceStartsAt ||
          event.sourceStartsAtPrecision !== "EXACT" ||
          !event.sourceEndsAt ||
          event.sourceEndsAtPrecision !== "EXACT"
        )
          return false;
        if (event.sourceUrl && related.has(event.sourceUrl)) return true;
        const name = normalized(event.name);
        return (
          name.length > 0 &&
          [...related].some((url) => {
            const notice = notices.get(url);
            if (!notice || !normalized(notice.title ?? "").includes(name))
              return false;
            return notice.schedule.periods.some(
              (period) =>
                period.startsAt === event.sourceStartsAt!.toISOString() &&
                period.endsAt !== null &&
                period.endsAt === sourceEndMinute(event.sourceEndsAt),
            );
          })
        );
      });
      if (namedEvent) return [{ family, basis: "NAMED_EVENT" as const }];
      for (const { period, roster } of sourcePickups) {
        const ids = roster
          .map((member) => member.servantId)
          .sort((a, b) => a - b)
          .join(",");
        const anchor = timingReferences.get(family.id)!.stored;
        const event = anchor?.event;
        if (
          event?.sourceStartsAt &&
          anchor?.referenceStartsAt &&
          period.startsAt &&
          period.endsAt
        ) {
          const window = bannerWindowFromEventStart(
            {
              sourceStartsAt: new Date(period.startsAt),
              sourceEndsAt: new Date(period.endsAt),
            },
            { ...anchor, referenceStartsAt: anchor.referenceStartsAt },
            event.sourceStartsAt,
            effectiveEvent(event).startsAt,
          );
          if (
            window?.endsAt &&
            targets.some(
              (target) =>
                target.familyId === family.id &&
                target.sourceRegion === "JP_PROJECTED" &&
                target.startsAt <= window.endsAt! &&
                (!target.endsAt || target.endsAt >= window.startsAt) &&
                target.featured
                  .map((member) => member.servantId)
                  .sort((a, b) => a - b)
                  .join(",") === ids,
            )
          )
            return [{ family, basis: "PICKUP_ROSTER" as const }];
        }
      }
      return [];
    });
    const strongest =
      familyEvidenceOrder
        .map((basis) => familyEvidence.filter((match) => match.basis === basis))
        .find((matches) => matches.length) ?? [];
    const familyCandidates = strongest.map((match) => match.family);
    if (familyCandidates.length !== 1) {
      hold([
        familyCandidates.length
          ? "CAMPAIGN_FAMILY_AMBIGUOUS"
          : "CAMPAIGN_EVENT_NOT_MATCHED",
      ]);
      continue;
    }
    const family = familyCandidates[0]!;
    const { stored, proposed } = timingReferences.get(family.id)!;
    const event = stored?.event;
    if (
      !stored?.referenceStartsAt ||
      !event?.sourceStartsAt ||
      event.sourceStartsAtPrecision !== "EXACT" ||
      effectiveEvent(event).startsAtPrecision !== "EXACT" ||
      eventIsHidden(event) ||
      stored.sourceFactsHash !== bannerAnchorSourceFactsHash(event)
    ) {
      hold(["EXACT_CAMPAIGN_EVENT_REFERENCE_REQUIRED"]);
      continue;
    }
    const existingEventParent = parents.find(
      (parent) => parent.eventId === event.id,
    );
    const parentMembers = targets.filter(
      (target) =>
        target.familyId === family.id &&
        target.sourcePublication?.timingAnchorFamilyId === family.id &&
        target.sourceIdentities.some((identity) =>
          notices.has(identity.sourceUrl),
        ),
    );
    const existingKeys = [
      ...new Set(
        parentMembers.flatMap((target) =>
          target.sourceIdentities.flatMap((identity) =>
            identity.campaignKey ? [identity.campaignKey] : [],
          ),
        ),
      ),
    ];
    const campaignKey =
      existingEventParent?.sourceKey ??
      (existingKeys.length === 1
        ? existingKeys[0]!
        : bannerEventCampaignKey(event.id));
    if (!selections.length) {
      hold(["INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED"]);
      continue;
    }
    for (const selection of selections) {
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
        name: family.name,
        familyId: family.id,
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
      const prepared = prepareJpBannerCampaign(report, review, {
        revision: stored.revision,
        jpResetDay: stored.jpResetDay,
        naResetDay: stored.naResetDay,
        referenceStartsAt: stored.referenceStartsAt,
        sourceStartsAt: event.sourceStartsAt,
        effectiveStartsAt: effectiveEvent(event).startsAt,
      });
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
      const target =
        binding?.target ?? matchAutomaticBannerTarget(pickup, targets, names);
      if (target) {
        pickup.targetId = target.id;
        pickup.fields = pickup.fields.filter(
          (field) =>
            field !== "NAME" ||
            target.sourcePublication?.ownedFields.includes("NAME"),
        );
      }
      if (
        binding?.identity.campaignKey &&
        binding.identity.campaignKey !== campaignKey
      ) {
        hold(["CAMPAIGN_REASSOCIATION_REQUIRED"], selection.sectionId);
        continue;
      }
      const noticeKey = JSON.stringify([campaignKey, article.url]);
      const existing = groups.get(noticeKey);
      if (!existing) {
        groups.set(noticeKey, {
          ...prepared,
          eventId: event.id,
          name: parentNames.get(campaignKey) ?? family.name,
          projectionAnchor: proposed,
          pickups: [pickup],
        });
      } else existing.pickups = [...existing.pickups, pickup];
    }
  }
  const completeCounts = new Map(
    [...notices].flatMap(([url, article]) => {
      const sections =
        completeJpHtmlPickupSections(article) ??
        article.htmlPickupSections.sections;
      return sections.length &&
        sections.every(
          (section) =>
            section.period &&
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
      names,
      completeCounts,
    );
    if (matched.aliases.length) campaign.aggregateAliases = matched.aliases;
    if (matched.issues.length)
      campaign.pickups = campaign.pickups.map((pickup) => ({
        ...pickup,
        issues: [...pickup.issues, ...matched.issues],
      }));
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
  options: { dryRun?: boolean; state?: JpSourceImportState } = {},
) {
  await requireSourceAuthority(database, authority);
  let plan = await planJpSourceCampaigns(database, reports, asOf);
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
  const state = options.state ?? {
    written: new Map<string, "CREATE" | "ADOPT" | "UPDATE">(),
    unchanged: new Set<string>(),
    writes: 0,
  };
  const { written, unchanged } = state;
  const policy = automaticBannerImportPolicy();
  passes: for (
    let pass = 1;
    pass <= GLOBAL_BANNER_PUBLICATION_LIMITS.maxDiscoveryPasses;
    pass++
  ) {
    if (pass > 1) plan = await planJpSourceCampaigns(database, reports, asOf);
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
            for (const row of preview.rows)
              if (row.status !== "UNCHANGED")
                output.held.push({
                  sourceUrl: campaign.pickups.find(
                    (pickup) => pickup.sourceKey === row.sourceKey,
                  )!.sourceUrl,
                  sectionId: null,
                  issues: row.issues.length
                    ? row.issues
                    : ["CAMPAIGN_MEMBER_HELD"],
                });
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
