import { jpBannerOccurrences, bannerEventCampaignKey } from "./banner-campaign";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import { GLOBAL_SOURCE_LIMITS } from "~/shared/global-reconciliation-config";
import {
  lockSourcePublicationAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";
import {
  effectiveBanner,
  effectiveEvent,
  eventIsHidden,
} from "./effective-schedule";
import { matchesBannerFamily } from "./banner-family-association";
import {
  bannerAnchorSourceFactsHash,
  bannerWindowFromEventStart,
} from "./banner-family-timing-reference";
import {
  hasJpOrdinarySummonEvidence,
  jpBannerRosterSourceIssues,
} from "./jp-banner-roster";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import { TRPCError } from "@trpc/server";

type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function jpCampaignLinkEvidence(reports: readonly Report[]) {
  const occurrences = jpBannerOccurrences(reports);
  const inspections = new Map(
    reports.flatMap((report) =>
      report.articles.flatMap((article) =>
        article.inspection ? [[article.url, article.inspection] as const] : [],
      ),
    ),
  );
  const grouped = new Map<string, typeof occurrences>();
  for (const occurrence of occurrences) {
    if (
      !occurrence.sourceUrl ||
      occurrence.sourceUrl === occurrence.article.url ||
      occurrence.issues.length
    )
      continue;
    const list = grouped.get(occurrence.sourceUrl) ?? [];
    list.push(occurrence);
    grouped.set(occurrence.sourceUrl, list);
  }
  return [...grouped].flatMap(([sourceUrl, members]) => {
    const parent = inspections.get(sourceUrl)!;
    const children = members.flatMap(({ article }) => {
      const blocked = jpBannerRosterSourceIssues(article).some(
        (issue) =>
          issue === "ROSTER_SOURCE_NOT_ELIGIBLE" ||
          issue === "RESTRICTED_SUMMON_NOTICE",
      );
      if (blocked || !hasJpOrdinarySummonEvidence(article)) return [];
      const periods = [
        ...article.schedule.periods.filter((period) => !period.issues.length),
        ...article.htmlPickupSections.sections.flatMap((section) =>
          section.period && !section.issues.length
            ? [
                {
                  ...section.period,
                  evidenceHash: section.evidenceHash,
                },
              ]
            : [],
        ),
      ];
      return periods.length ? [{ article, periods }] : [];
    });
    return children.length > 1
      ? [
          {
            sourceUrl,
            articleContentHash: parent.contentHash,
            children: children.map(({ article, periods }) => ({
              sourceUrl: article.url,
              articleContentHash: article.contentHash,
              period: periods[0]!,
              periods,
            })),
          },
        ]
      : [];
  });
}

async function planAssociations(
  tx: Prisma.TransactionClient,
  reports: readonly Report[],
) {
  const evidence = jpCampaignLinkEvidence(reports);
  const targets = await tx.banner.findMany({
    where: {
      hidden: false,
      sourceRegion: "JP_PROJECTED",
      familyId: { not: null },
    },
    relationLoadStrategy: "join",
    include: {
      featured: true,
      sourceIdentities: { include: { campaign: true } },
      sourcePublication: true,
      summonLineups: true,
      dateOverlay: true,
      family: {
        include: {
          bannerTimingAnchor: {
            include: {
              event: {
                include: {
                  curation: true,
                  bannerCampaign: true,
                  globalBaseline: true,
                  dateOverlay: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: { id: "asc" },
    take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
  });
  if (targets.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords)
    throw Error("Campaign association inventory exceeds its limit.");
  const matches = targets.flatMap((target) => {
    const anchor = target.family?.bannerTimingAnchor,
      event = anchor?.event;
    if (
      !anchor?.referenceStartsAt ||
      !event?.sourceStartsAt ||
      eventIsHidden(event) ||
      event.sourceStartsAtPrecision !== "EXACT" ||
      event.familyId !== target.familyId ||
      event.sourceRegion !== "JP" ||
      effectiveEvent(event).startsAtPrecision !== "EXACT" ||
      anchor.sourceFactsHash !== bannerAnchorSourceFactsHash(event) ||
      target.summonLineups.length
    )
      return [];
    const acceptedReference =
      target.sourcePublication?.timingAnchorFamilyId === target.familyId &&
      target.sourcePublication?.timingAnchorRevision === anchor.revision &&
      target.sourcePublication?.ownedFields.includes("SOURCE") &&
      target.sourcePublication?.ownedFields.includes("TIMING") &&
      target.sourceIdentities.some(
        (identity) =>
          identity.sourceKey === target.sourcePublication?.sourceKey &&
          identity.sourceUrl === target.sourceUrl &&
          identity.articleContentHash ===
            target.sourcePublication?.articleContentHash &&
          identity.periodEvidenceHash ===
            target.sourcePublication?.periodEvidenceHash,
      );
    const current = effectiveBanner(target);
    if (
      !current.endsAt ||
      (!acceptedReference &&
        !target.sourceIdentities.some((identity) =>
          evidence.some((parent) =>
            parent.children.some(
              (child) =>
                child.sourceUrl === identity.sourceUrl &&
                child.articleContentHash === identity.articleContentHash,
            ),
          ),
        ) &&
        !matchesBannerFamily(target, {
          ...event,
          names: [event.name],
          effectiveStartsAt: effectiveEvent(event).startsAt,
          effectiveEndsAt: effectiveEvent(event).endsAt,
        }))
    )
      return [];
    const candidates: {
      parent: { sourceUrl: string; articleContentHash: string };
      child: {
        sourceUrl: string;
        articleContentHash: string;
        period: {
          startsAt: string | null;
          endsAt: string | null;
          evidenceHash: string;
        };
      };
    }[] = evidence.flatMap((parent) =>
      parent.children.flatMap((child) =>
        [
          ...child.periods,
          ...target.sourceIdentities
            .filter(
              (identity) =>
                identity.aggregate &&
                identity.sourceUrl === child.sourceUrl &&
                identity.articleContentHash === child.articleContentHash,
            )
            .map((identity) => ({
              ...child.period,
              evidenceHash: identity.periodEvidenceHash,
            })),
        ].flatMap((period) => {
          if (!period.startsAt || !period.endsAt) return [];
          const bound = target.sourceIdentities.filter(
            (identity) =>
              identity.sourceUrl === child.sourceUrl &&
              identity.articleContentHash === child.articleContentHash &&
              identity.periodEvidenceHash === period.evidenceHash,
          );
          if (bound.length === 1)
            return [{ parent, child: { ...child, period } }];
          if (
            target.sourceIdentities.some(
              (identity) => identity.sourceUrl === child.sourceUrl,
            )
          )
            return [];
          const projected = bannerWindowFromEventStart(
            {
              sourceStartsAt: new Date(period.startsAt),
              sourceEndsAt: new Date(period.endsAt),
            },
            { ...anchor, referenceStartsAt: anchor.referenceStartsAt! },
            event.sourceStartsAt!,
            effectiveEvent(event).startsAt,
          );
          if (!projected?.endsAt) return [];
          const equal = (
            stored: Date,
            source: Date,
            precision: string | null,
          ) =>
            precision === "DATE_ONLY"
              ? stored.toISOString().slice(0, 10) ===
                source.toISOString().slice(0, 10)
              : stored.getTime() === source.getTime();
          return equal(
            current.startsAt,
            projected.startsAt,
            current.startsAtPrecision,
          ) && equal(current.endsAt!, projected.endsAt, current.endsAtPrecision)
            ? [{ parent, child: { ...child, period } }]
            : [];
        }),
      ),
    );
    const publication = target.sourcePublication;
    const acceptedIdentity =
      acceptedReference &&
      target.sourceIdentities.find(
        (identity) => identity.sourceKey === publication?.sourceKey,
      );
    if (acceptedIdentity && event.sourceUrl) {
      candidates.splice(0, candidates.length, {
        parent: {
          sourceUrl: event.sourceUrl,
          articleContentHash: anchor.sourceFactsHash,
        },
        child: {
          sourceUrl: acceptedIdentity.sourceUrl,
          articleContentHash: acceptedIdentity.articleContentHash,
          period: {
            startsAt: current.startsAt.toISOString(),
            endsAt: current.endsAt.toISOString(),
            evidenceHash: acceptedIdentity.periodEvidenceHash,
          },
        },
      });
    }
    const distinct = new Map(
      candidates.map((candidate) => [
        `${candidate.child.sourceUrl}:${candidate.child.period.evidenceHash}`,
        candidate,
      ]),
    );
    return distinct.size === 1
      ? [{ target, ...[...distinct.values()][0]! }]
      : [];
  });
  const groups = new Map<string, typeof matches>();
  for (const match of matches) {
    const key = `${match.target.familyId}:${match.target.family!.bannerTimingAnchor!.anchorEventId}`;
    const group = groups.get(key) ?? [];
    group.push(match);
    groups.set(key, group);
  }
  const held: { sourceUrl: string; reason: string }[] = [],
    bindings: {
      bannerId: string;
      sourceKey: string;
      sourceUrl: string;
      articleContentHash: string;
      periodEvidenceHash: string;
      campaignKey: string;
      campaignEventId: string;
      familyId: string;
      campaignName: string;
      campaignSourceUrl: string;
      campaignContentHash: string;
    }[] = [];
  const campaignKeys = [
    ...new Set(
      targets.flatMap((target) =>
        target.sourceIdentities.flatMap((identity) =>
          identity.campaignKey ? [identity.campaignKey] : [],
        ),
      ),
    ),
  ];
  const memberships = campaignKeys.length
    ? await tx.bannerSourceIdentity.findMany({
        where: { campaignKey: { in: campaignKeys } },
        select: {
          sourceKey: true,
          campaignKey: true,
          bannerId: true,
          sourceUrl: true,
          articleContentHash: true,
          banner: { select: { familyId: true } },
        },
        take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
      })
    : [];
  if (memberships.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords)
    throw Error("Campaign membership inventory exceeds the collection limit.");
  for (const group of groups.values()) {
    const first = group[0]!;
    const keys = new Set(
      group.flatMap((row) =>
        row.target.sourceIdentities.flatMap((identity) =>
          identity.campaignKey ? [identity.campaignKey] : [],
        ),
      ),
    );
    const duplicateSources =
      new Set(
        group.map(
          (row) => `${row.child.sourceUrl}:${row.child.period.evidenceHash}`,
        ),
      ).size !== group.length;
    const membersOutsideOccurrence =
      keys.size > 1 &&
      memberships.some(
        (identity) =>
          identity.campaignKey &&
          keys.has(identity.campaignKey) &&
          (identity.banner.familyId !== first.target.familyId ||
            !group.some(
              ({ child }) =>
                child.sourceUrl === identity.sourceUrl &&
                child.articleContentHash === identity.articleContentHash,
            )),
      );
    if (membersOutsideOccurrence || duplicateSources) {
      held.push({
        sourceUrl: first.parent.sourceUrl,
        reason: membersOutsideOccurrence
          ? "CAMPAIGN_HAS_UNVERIFIED_MEMBERS"
          : "AMBIGUOUS_PICKUP_TARGETS",
      });
      continue;
    }
    if (group.length < 2) continue;
    const anchorEvent = first.target.family!.bannerTimingAnchor!.event;
    const campaignKey =
      anchorEvent.bannerCampaign?.sourceKey ??
      (keys.size === 1
        ? [...keys][0]!
        : bannerEventCampaignKey(anchorEvent.id));
    const campaignName =
      anchorEvent.bannerCampaign?.name ??
      group
        .flatMap((row) => row.target.sourceIdentities)
        .find((identity) => identity.campaignKey === campaignKey)?.campaign
        ?.name ??
      first.target.family!.name;
    const groupBindings: typeof bindings = [];
    let groupHeld = false;
    for (const { target, child } of group) {
      const identities = target.sourceIdentities.filter(
        (identity) =>
          identity.sourceUrl === child.sourceUrl &&
          identity.periodEvidenceHash === child.period.evidenceHash,
      );
      const identity = identities[0];
      const acceptedPeriod =
        !identity?.aggregate &&
        target.sourcePublication?.sourceKey === identity?.sourceKey
          ? target.sourcePublication?.periodEvidenceHash
          : identity?.periodEvidenceHash;
      if (
        identities.length > 1 ||
        (identity &&
          (acceptedPeriod !== child.period.evidenceHash ||
            identity.articleContentHash !== child.articleContentHash))
      ) {
        held.push({
          sourceUrl: child.sourceUrl,
          reason:
            identities.length > 1
              ? "AMBIGUOUS_SOURCE_BINDING"
              : "SOURCE_PERIOD_CHANGED",
        });
        groupHeld = true;
        continue;
      }
      groupBindings.push({
        bannerId: target.id,
        sourceKey:
          identities[0]?.sourceKey ??
          `publisher:JP:pickup:${hash([child.sourceUrl, target.id])}`,
        sourceUrl: child.sourceUrl,
        articleContentHash: child.articleContentHash,
        periodEvidenceHash: child.period.evidenceHash,
        campaignKey,
        campaignEventId: anchorEvent.id,
        familyId: target.familyId!,
        campaignName,
        campaignSourceUrl: first.parent.sourceUrl,
        campaignContentHash: first.parent.articleContentHash,
      });
    }
    if (!groupHeld) bindings.push(...groupBindings);
  }
  const campaignEvents = [
    ...new Map(
      bindings.map((binding) => [
        binding.campaignKey,
        {
          sourceKey: binding.campaignKey,
          eventId: binding.campaignEventId,
          name: binding.campaignName,
          familyId: binding.familyId,
        },
      ]),
    ).values(),
  ];
  const campaignChanges = campaignEvents.filter(
    (parent) =>
      !targets
        .flatMap((target) => target.sourceIdentities)
        .some(
          (identity) =>
            identity.campaignKey === parent.sourceKey &&
            identity.campaign?.eventId === parent.eventId,
        ),
  );
  return {
    bindings,
    campaignEvents,
    campaignChanges,
    changedSourceKeys: bindings
      .filter(
        (binding) =>
          !targets
            .find((target) => target.id === binding.bannerId)
            ?.sourceIdentities.some(
              (identity) =>
                identity.sourceKey === binding.sourceKey &&
                identity.campaignKey === binding.campaignKey,
            ),
      )
      .map((binding) => binding.sourceKey),
    unchanged: bindings.filter((binding) =>
      targets
        .find((target) => target.id === binding.bannerId)
        ?.sourceIdentities.some(
          (identity) =>
            identity.sourceKey === binding.sourceKey &&
            identity.campaignKey === binding.campaignKey,
        ),
    ).length,
    held,
    familyIds: [
      ...new Set(
        targets.flatMap((target) => (target.familyId ? [target.familyId] : [])),
      ),
    ].sort(),
    fingerprint: hash({ evidence, targets, bindings, held }),
  };
}

export async function previewJpCampaignAssociations(
  database: PrismaClient,
  reports: readonly Report[],
) {
  return database.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return planAssociations(tx, reports);
    },
    {
      isolationLevel: "RepeatableRead",
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
}

export async function applyJpCampaignAssociations(
  database: PrismaClient,
  authorization: string | GlobalSourceAuthority,
  reports: readonly Report[],
  expectedFingerprint: string,
) {
  return database.$transaction(
    async (tx) => {
      await lockSourcePublicationAuthority(tx, authorization);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('global-source-candidates'))::text`;
      const initial = await planAssociations(tx, reports);
      await tx.$queryRaw`SELECT "id" FROM "EventFamily" WHERE "id" IN (SELECT jsonb_array_elements_text(${JSON.stringify(initial.familyIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "familyId" IN (SELECT jsonb_array_elements_text(${JSON.stringify(initial.familyIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Banner" WHERE "familyId" IN (SELECT jsonb_array_elements_text(${JSON.stringify(initial.familyIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      const plan = await planAssociations(tx, reports);
      if (plan.fingerprint !== expectedFingerprint)
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Campaign association evidence changed. Refresh the preview.",
        });
      const existing = await tx.bannerSourceIdentity.findMany({
        where: {
          sourceKey: { in: plan.bindings.map((binding) => binding.sourceKey) },
        },
      });
      const byKey = new Map(
        existing.map((identity) => [identity.sourceKey, identity]),
      );
      const changes = plan.bindings.filter((binding) => {
        const identity = byKey.get(binding.sourceKey);
        if (
          identity &&
          (identity.bannerId !== binding.bannerId ||
            identity.sourceUrl !== binding.sourceUrl)
        )
          throw new TRPCError({
            code: "CONFLICT",
            message: "Campaign source binding changed.",
          });
        return identity?.campaignKey !== binding.campaignKey;
      });
      for (const parent of plan.campaignChanges) {
        const current = await tx.bannerCampaign.findUnique({
          where: { sourceKey: parent.sourceKey },
        });
        if (current?.eventId && current.eventId !== parent.eventId)
          throw new TRPCError({
            code: "CONFLICT",
            message: "Campaign event changed.",
          });
        await tx.bannerCampaign.upsert({
          where: { sourceKey: parent.sourceKey },
          create: {
            sourceKey: parent.sourceKey,
            name: parent.name,
            eventId: parent.eventId,
            sourceRegion: "JP",
          },
          update: { eventId: parent.eventId },
        });
        await tx.curatorChange.create({
          data: {
            actorId:
              typeof authorization === "string"
                ? authorization
                : authorization.actorId,
            targetKind: "FAMILY",
            targetId: plan.bindings.find(
              (binding) => binding.campaignKey === parent.sourceKey,
            )!.familyId,
            action: "LINK_BANNER_CAMPAIGN_EVENT",
            reason: "Linked the campaign to its verified event occurrence.",
            before: JSON.parse(
              JSON.stringify(current ?? { exists: false }),
            ) as Prisma.InputJsonValue,
            after: parent,
          },
        });
      }
      if (changes.length) {
        const parents = [
          ...new Map(
            changes.map((binding) => [
              binding.campaignKey,
              {
                sourceKey: binding.campaignKey,
                name: binding.campaignName,
                sourceRegion: "JP",
                eventId: binding.campaignEventId,
              },
            ]),
          ).values(),
        ];
        await tx.bannerCampaign.createMany({
          data: parents,
          skipDuplicates: true,
        });
        const stored = await tx.bannerCampaign.findMany({
          where: {
            sourceKey: { in: parents.map((parent) => parent.sourceKey) },
          },
        });
        if (
          stored.some(
            (parent) =>
              (parent.sourceRegion !== "JP" &&
                parent.eventId !==
                  parents.find(
                    (proposed) => proposed.sourceKey === parent.sourceKey,
                  )!.eventId) ||
              parent.name !==
                parents.find(
                  (proposed) => proposed.sourceKey === parent.sourceKey,
                )!.name,
          )
        )
          throw new TRPCError({
            code: "CONFLICT",
            message: "Campaign identity changed.",
          });
        const data = changes.map((binding) => ({
          sourceKey: binding.sourceKey,
          bannerId: binding.bannerId,
          sourceUrl: binding.sourceUrl,
          articleContentHash: binding.articleContentHash,
          periodEvidenceHash: binding.periodEvidenceHash,
          campaignKey: binding.campaignKey,
        }));
        const registering = data.filter(
          (binding) => !byKey.has(binding.sourceKey),
        );
        if (registering.length)
          await tx.bannerSourceIdentity.createMany({ data: registering });
        const assigning = data.filter((binding) =>
          byKey.has(binding.sourceKey),
        );
        if (assigning.length) {
          const count =
            await tx.$executeRaw`UPDATE "BannerSourceIdentity" i SET "campaignKey"=x."campaignKey" FROM jsonb_to_recordset(${JSON.stringify(assigning)}::jsonb) AS x("sourceKey" TEXT,"campaignKey" TEXT) WHERE i."sourceKey"=x."sourceKey"`;
          if (count !== assigning.length)
            throw new TRPCError({
              code: "CONFLICT",
              message: "Campaign membership changed.",
            });
        }
        const json = (value: unknown) =>
          JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
        await tx.curatorChange.createMany({
          data: changes.map((binding) => ({
            actorId:
              typeof authorization === "string"
                ? authorization
                : authorization.actorId,
            targetKind: "BANNER",
            targetId: binding.bannerId,
            action: "ASSOCIATE_BANNER_CAMPAIGN",
            reason:
              "Reconciled reciprocal official campaign links and matching source periods.",
            before: json(byKey.get(binding.sourceKey) ?? { exists: false }),
            after: json({ binding, evidenceFingerprint: plan.fingerprint }),
          })),
        });
      }
      return {
        examined: plan.bindings.length,
        changed: changes.length,
        campaignChanges: plan.campaignChanges.length,
        unchanged: plan.bindings.length - changes.length,
        held: plan.held,
      };
    },
    {
      maxWait: GLOBAL_SOURCE_LIMITS.transactionMaxWaitMs,
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
}
