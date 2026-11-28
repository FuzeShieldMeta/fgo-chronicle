import { randomUUID } from "node:crypto";
import { sha256Json } from "./evidence-hash";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import {
  GLOBAL_SOURCE_LIMITS,
  GLOBAL_BANNER_PUBLICATION_LIMITS,
} from "~/shared/global-reconciliation-config";
import { bannerIdentitySnapshotInclude } from "./banner-source-identity";
import { effectiveEvent, eventIsHidden } from "./effective-schedule";
import {
  bannerWindowFromEventStart,
  bannerAnchorSourceFactsHash,
  deriveBannerFamilyTimingAnchor,
} from "./banner-family-timing-reference";
import { servantClassKey } from "~/shared/servant-class.mjs";
import { projectJpNoticeWindow } from "./jp-banner-projection";
import {
  bannerImportFields,
  bannerImportLineupKey,
  aggregateTargetMatches,
  findMatchingAggregateBinding,
  planBannerCampaignImport,
  type BannerImportCampaign,
  type BannerImportPolicy,
  type BannerImportPickup,
  type BannerImportValues,
  type BannerImportField,
  type BannerImportOperation,
} from "./banner-import-engine";
import {
  lockSourcePublicationAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";

const acceptanceSchema = z
  .object({
    expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    reason: z
      .string()
      .trim()
      .min(GLOBAL_SOURCE_LIMITS.minPublicationReasonLength)
      .max(GLOBAL_SOURCE_LIMITS.maxPublicationReasonLength),
  })
  .strict();

export function automaticBannerImportPolicy(): BannerImportPolicy {
  return {
    mode: "AUTOMATIC",
    operations: ["CREATE", "ADOPT", "UPDATE"],
    fields: bannerImportFields,
  };
}

async function readPlan(
  tx: Prisma.TransactionClient,
  campaign: BannerImportCampaign,
  policy: BannerImportPolicy,
) {
  if (
    !campaign.pickups.length ||
    campaign.pickups.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords
  )
    throw new Error("Campaign pickup count exceeds the import limit.");
  const ids = [
    ...new Set(
      campaign.pickups.flatMap((pickup) =>
        pickup.roster.map((member) => member.servantId),
      ),
    ),
  ].sort((a, b) => a - b);
  const sourceKeys = [
    ...campaign.pickups.map(({ sourceKey }) => sourceKey),
    ...(campaign.aggregateAliases ?? []).map(({ sourceKey }) => sourceKey),
  ];
  const familyIds = [
    ...new Set(
      campaign.pickups.flatMap((pickup) =>
        pickup.familyId ? [pickup.familyId] : [],
      ),
    ),
  ].sort();
  const [targets, catalogue, families, parent, occurrence] = await Promise.all([
    tx.banner.findMany({
      where: {
        OR: [
          {
            id: {
              in: campaign.pickups
                .flatMap((pickup) => (pickup.targetId ? [pickup.targetId] : []))
                .concat(
                  (campaign.aggregateAliases ?? []).map(
                    (alias) => alias.bannerId,
                  ),
                ),
            },
          },
          {
            sourceKey: {
              in: sourceKeys,
            },
          },
          {
            sourceUrl: {
              in: campaign.pickups.map((pickup) => pickup.sourceUrl),
            },
          },
          {
            sourceIdentities: {
              some: {
                OR: [
                  {
                    sourceKey: {
                      in: sourceKeys,
                    },
                  },
                  {
                    sourceUrl: {
                      in: campaign.pickups.map((pickup) => pickup.sourceUrl),
                    },
                  },
                ],
              },
            },
          },
          { featured: { some: { servantId: { in: ids } } } },
        ],
      },
      include: {
        ...bannerIdentitySnapshotInclude,
        sourceIdentities: {
          include: {
            campaign: { select: { eventId: true, sourceRegion: true } },
          },
          orderBy: { sourceKey: "asc" },
        },
      },
      orderBy: { id: "asc" },
      take: GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets + 1,
    }),
    tx.servant.findMany({
      where: { id: { in: ids } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        className: true,
        rarity: true,
        atlasNaAvailable: true,
      },
    }),
    tx.eventFamily.findMany({
      where: { id: { in: familyIds } },
      orderBy: { id: "asc" },
      include: {
        curation: true,
        events: {
          where: { id: campaign.projectionAnchor?.anchorEventId ?? "" },
          include: { curation: true, globalBaseline: true, dateOverlay: true },
        },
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
      },
    }),
    tx.bannerCampaign.findUnique({
      where: { sourceKey: campaign.sourceKey },
      include: {
        pickups: {
          select: { banner: { select: { familyId: true } } },
          take: GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets + 1,
        },
      },
    }),
    campaign.eventId
      ? tx.event.findUnique({
          where: { id: campaign.eventId },
          include: {
            curation: true,
            globalBaseline: true,
            dateOverlay: true,
            bannerCampaign: true,
          },
        })
      : Promise.resolve(null),
  ]);
  if (targets.length > GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets)
    throw new Error(
      "Complete banner target inventory exceeds the import limit.",
    );
  const byFamily = new Map(
    families.map((family) => {
      const proposed = campaign.projectionAnchor;
      const event = family.events[0];
      if (
        !family.bannerTimingAnchor &&
        proposed?.familyId === family.id &&
        event &&
        JSON.stringify(deriveBannerFamilyTimingAnchor(event)) ===
          JSON.stringify(proposed)
      ) {
        return [
          family.id,
          {
            ...family,
            bannerTimingAnchor: {
              ...proposed,
              jpResetDay: new Date(proposed.jpResetDay),
              naResetDay: new Date(proposed.naResetDay),
              referenceStartsAt: new Date(proposed.referenceStartsAt),
              revision: 1,
              sourceContentHash: null,
              updatedAt: event.updatedAt,
              event,
            },
          },
        ] as const;
      }
      return [family.id, family] as const;
    }),
  );
  const byServant = new Map(catalogue.map((servant) => [servant.id, servant]));
  const standaloneCounterpart =
    parent &&
    !parent.eventId &&
    !campaign.eventId &&
    campaign.sourceRegion === "NA" &&
    parent.sourceRegion === "JP" &&
    parent.pickups.every((member) => member.banner.familyId === null) &&
    new Set(campaign.pickups.map((pickup) => pickup.sourceUrl)).size === 1 &&
    campaign.pickups.some((pickup) => {
      if (pickup.familyId !== null || pickup.values?.familyId !== null)
        return false;
      const target = targets.find(
        (target) =>
          target.id === pickup.targetId ||
          target.sourceIdentities.some(
            (identity) => identity.sourceKey === pickup.sourceKey,
          ),
      );
      return target?.sourceIdentities.some(
        (identity) =>
          identity.campaignKey === campaign.sourceKey &&
          ((identity.sourceKey === pickup.sourceKey &&
            identity.sourceUrl === pickup.sourceUrl) ||
            (identity.sourceKey === pickup.counterpartSourceKey &&
              target.sourcePublication?.sourceKey ===
                pickup.counterpartSourceKey &&
              target.sourceRegion === "JP_PROJECTED" &&
              target.status === "PROJECTED")),
      );
    });
  const prepared: BannerImportCampaign = {
    ...campaign,
    pickups: campaign.pickups.map((pickup) => {
      const issues = [...pickup.issues];
      const sameEvent = Boolean(
        campaign.eventId &&
        occurrence &&
        !eventIsHidden(occurrence) &&
        occurrence.familyId === pickup.familyId,
      );
      if (
        campaign.eventId &&
        (!sameEvent ||
          (occurrence?.bannerCampaign &&
            occurrence.bannerCampaign.sourceKey !== campaign.sourceKey) ||
          (parent?.eventId && parent.eventId !== campaign.eventId) ||
          parent?.pickups.some(
            (member) => member.banner.familyId !== occurrence?.familyId,
          ) ||
          (campaign.projectionAnchor &&
            campaign.projectionAnchor.anchorEventId !== campaign.eventId))
      )
        issues.push("CAMPAIGN_EVENT_REQUIRES_REVIEW");
      if (
        parent?.pickups &&
        parent.pickups.length > GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets
      )
        issues.push("CAMPAIGN_MEMBERSHIP_LIMIT");
      if (
        parent &&
        ((parent.name !== campaign.name &&
          !(sameEvent && campaign.sourceRegion === "NA") &&
          !standaloneCounterpart) ||
          (parent.sourceRegion !== campaign.sourceRegion &&
            !sameEvent &&
            !standaloneCounterpart))
      )
        issues.push("CAMPAIGN_IDENTITY_REQUIRES_REVIEW");
      const family = pickup.familyId
        ? byFamily.get(pickup.familyId)
        : undefined;
      const standalone =
        pickup.familyId === null &&
        pickup.values?.familyId === null &&
        !campaign.eventId &&
        !parent?.eventId &&
        !campaign.projectionAnchor;
      if (
        (!family && !standalone) ||
        (family && pickup.values && pickup.values.familyId !== family.id)
      )
        issues.push("VERIFIED_FAMILY_REQUIRED");
      if (
        !pickup.sourceKey.startsWith(
          `publisher:${campaign.sourceRegion}:pickup:`,
        )
      )
        issues.push("SOURCE_REGION_CONFLICT");
      if (
        pickup.fields.includes("SOURCE") &&
        pickup.values &&
        (pickup.values.sourceRegion !==
          (campaign.sourceRegion === "NA" ? "NA" : "JP_PROJECTED") ||
          pickup.values.status !==
            (campaign.sourceRegion === "NA" ? "OFFICIAL" : "PROJECTED"))
      )
        issues.push("SOURCE_REGION_CONFLICT");
      if (pickup.reviewedProjection) {
        if (
          policy.mode !== "REVIEWED" ||
          campaign.sourceRegion !== "JP" ||
          !pickup.fields.includes("TIMING") ||
          Boolean(pickup.timing) ||
          Boolean(pickup.noticeProjection) ||
          !z.iso
            .datetime()
            .safeParse(pickup.reviewedProjection.sourceStartsAt).success ||
          !z.iso
            .datetime()
            .safeParse(pickup.reviewedProjection.sourceEndsAt).success ||
          Date.parse(pickup.reviewedProjection.sourceEndsAt) <=
            Date.parse(pickup.reviewedProjection.sourceStartsAt)
        )
          issues.push("REVIEWED_PROJECTION_REQUIRED");
      } else if (
        standalone &&
        campaign.sourceRegion === "JP" &&
        pickup.fields.includes("TIMING")
      ) {
        const projected =
          pickup.noticeProjection &&
          projectJpNoticeWindow(pickup.noticeProjection);
        if (
          !projected ||
          projected.startsAt.toISOString() !== pickup.values?.startsAt ||
          projected.endsAt.toISOString() !== pickup.values?.endsAt ||
          pickup.timing
        )
          issues.push("EXACT_NOTICE_PROJECTION_REQUIRED");
      } else if (
        campaign.sourceRegion === "JP" &&
        pickup.fields.includes("TIMING")
      ) {
        const timing = pickup.timing;
        if (
          !timing ||
          timing.familyId !== family?.id ||
          timing.revision !== family?.bannerTimingAnchor?.revision ||
          !z.iso.datetime().safeParse(timing.sourceStartsAt).success ||
          !z.iso.datetime().safeParse(timing.sourceEndsAt).success ||
          Date.parse(timing.sourceEndsAt) <= Date.parse(timing.sourceStartsAt)
        )
          issues.push("VERIFIED_FAMILY_PROJECTION_ANCHOR_REQUIRED");
        else if (
          policy.mode === "AUTOMATIC" &&
          (!family?.bannerTimingAnchor?.referenceStartsAt ||
            !timing.appliedAnchorStartsAt)
        )
          issues.push("EXACT_FAMILY_REFERENCE_REQUIRED");
      } else if (pickup.timing) issues.push("UNEXPECTED_PROJECTION_REFERENCE");
      if (
        pickup.noticeProjection &&
        !(
          standalone &&
          campaign.sourceRegion === "JP" &&
          pickup.fields.includes("TIMING")
        )
      )
        issues.push("UNEXPECTED_NOTICE_PROJECTION");
      const anchorEvent = family?.bannerTimingAnchor?.event;
      if (
        pickup.timing &&
        (!anchorEvent ||
          eventIsHidden(anchorEvent) ||
          anchorEvent.familyId !== pickup.familyId ||
          (pickup.timing.appliedAnchorStartsAt !== null &&
            pickup.timing.appliedAnchorStartsAt !==
              effectiveEvent(anchorEvent).startsAt.toISOString()))
      )
        issues.push("FAMILY_EVENT_REFERENCE_CHANGED");
      const accepted = family?.bannerTimingAnchor;
      if (
        pickup.timing &&
        accepted?.referenceStartsAt &&
        anchorEvent?.sourceStartsAt
      ) {
        const projected = bannerWindowFromEventStart(
          {
            sourceStartsAt: new Date(pickup.timing.sourceStartsAt),
            sourceEndsAt: new Date(pickup.timing.sourceEndsAt),
          },
          { ...accepted, referenceStartsAt: accepted.referenceStartsAt },
          anchorEvent.sourceStartsAt,
          effectiveEvent(anchorEvent).startsAt,
        );
        if (
          anchorEvent.sourceStartsAtPrecision !== "EXACT" ||
          accepted.sourceFactsHash !==
            bannerAnchorSourceFactsHash(anchorEvent) ||
          projected?.startsAt.toISOString() !== pickup.values?.startsAt ||
          projected?.endsAt?.toISOString() !== pickup.values?.endsAt
        )
          issues.push("FAMILY_PROJECTION_VALUES_CHANGED");
      }
      if (pickup.lineupWindows && campaign.sourceRegion === "JP") {
        const notice = pickup.noticeProjection;
        for (const window of pickup.lineupWindows) {
          const projected =
            standalone && notice
              ? projectJpNoticeWindow({
                  ...notice,
                  sourceStartsAt: window.sourceStartsAt,
                  sourceEndsAt: window.sourceEndsAt,
                })
              : accepted?.referenceStartsAt && anchorEvent?.sourceStartsAt
                ? bannerWindowFromEventStart(
                    {
                      sourceStartsAt: new Date(window.sourceStartsAt),
                      sourceEndsAt: new Date(window.sourceEndsAt),
                    },
                    {
                      ...accepted,
                      referenceStartsAt: accepted.referenceStartsAt,
                    },
                    anchorEvent.sourceStartsAt,
                    effectiveEvent(anchorEvent).startsAt,
                  )
                : null;
          if (
            projected?.startsAt.toISOString() !== window.startsAt ||
            projected?.endsAt?.toISOString() !== window.endsAt
          ) {
            issues.push("LINEUP_PROJECTION_VALUES_CHANGED");
            break;
          }
        }
      } else if (
        pickup.lineupWindows?.some(
          (window) =>
            window.sourceStartsAt !== window.startsAt ||
            window.sourceEndsAt !== window.endsAt,
        )
      ) {
        issues.push("LINEUP_SOURCE_VALUES_CHANGED");
      }
      if (
        pickup.roster.some((member) => {
          const stored = byServant.get(member.servantId);
          if (!stored) return true;
          return (
            stored.rarity !== member.rarity ||
            (member.className !== undefined &&
              servantClassKey(stored.className) !==
                servantClassKey(member.className)) ||
            (campaign.sourceRegion === "NA" && stored.atlasNaAvailable !== true)
          );
        })
      )
        issues.push("DATABASE_CATALOGUE_REQUIRES_SYNC");
      return { ...pickup, issues };
    }),
  };
  const aggregateAliases = campaign.aggregateAliases ?? [];
  const aliasIssues: string[] = [];
  const verifiedStandaloneNotices = new Set<string>();
  if (
    new Set(aggregateAliases.map(({ bannerId }) => bannerId)).size !==
    aggregateAliases.length
  )
    aliasIssues.push("MULTIPLE_NOTICES_MATCH_LEGACY_AGGREGATE");
  for (const alias of aggregateAliases) {
    const target = targets.find((target) => target.id === alias.bannerId);
    const pickups = prepared.pickups.filter(
      (pickup) => pickup.sourceUrl === alias.sourceUrl,
    );
    const sourceIds = [
      ...new Set(
        pickups.flatMap((pickup) =>
          pickup.roster.map((member) => member.servantId),
        ),
      ),
    ].sort((a, b) => a - b);
    if (
      !target ||
      !aggregateTargetMatches(target, alias.sourceUrl, pickups) ||
      (!findMatchingAggregateBinding(target, alias, campaign.sourceKey) &&
        (target.sourceIdentities.length ||
          target.sourcePublication ||
          alias.removedServantIds?.length ||
          (alias.addedServantIds?.length &&
            (!target.familyId ||
              !aggregateTargetMatches(
                target,
                alias.sourceUrl,
                pickups,
                true,
              ))))) ||
      alias.sourcePickupCount !== pickups.length ||
      alias.periodEvidenceHash !==
        sha256Json(
          pickups.map((pickup) => pickup.periodEvidenceHash).sort(),
        ) ||
      pickups.some(
        (pickup) => pickup.articleContentHash !== alias.articleContentHash,
      ) ||
      JSON.stringify(
        sourceIds.filter(
          (id) => !target.featured.some((member) => member.servantId === id),
        ),
      ) !== JSON.stringify(alias.addedServantIds ?? []) ||
      JSON.stringify(
        target.featured
          .filter((member) => !sourceIds.includes(member.servantId))
          .map((member) => member.servantId)
          .sort((a, b) => a - b),
      ) !== JSON.stringify(alias.removedServantIds ?? [])
    )
      aliasIssues.push("AGGREGATE_ALIAS_REQUIRES_REVIEW");
    if (
      sourceKeys.filter((key) => key === alias.sourceKey).length > 1 ||
      targets.some(
        (other) =>
          other.id !== alias.bannerId &&
          (other.sourceKey === alias.sourceKey ||
            other.sourceIdentities.some(
              ({ sourceKey }) => sourceKey === alias.sourceKey,
            )),
      )
    )
      aliasIssues.push("AGGREGATE_ALIAS_IDENTITY_CONFLICT");
    if (
      target?.familyId === null &&
      !alias.addedServantIds?.length &&
      !alias.removedServantIds?.length &&
      aggregateTargetMatches(target, alias.sourceUrl, pickups, true)
    )
      verifiedStandaloneNotices.add(alias.sourceUrl);
  }
  const aliasIds = new Set(aggregateAliases.map((alias) => alias.bannerId));
  const plan = planBannerCampaignImport(
    {
      ...prepared,
      pickups: prepared.pickups.map((pickup) => ({
        ...pickup,
        issues: [...pickup.issues, ...aliasIssues],
      })),
    },
    targets.filter((target) => !aliasIds.has(target.id)),
    policy,
    aliasIssues.length ? undefined : verifiedStandaloneNotices,
  );
  const aliasChanges = aggregateAliases.filter((alias) => {
    const target = targets.find((target) => target.id === alias.bannerId);
    return (
      !target ||
      !findMatchingAggregateBinding(target, alias, campaign.sourceKey)
    );
  });
  const fingerprint = sha256Json({
    campaign: prepared,
    policy,
    targets,
    catalogue,
    families,
    parent,
    occurrence,
  });
  const campaignChanged = Boolean(
    campaign.name &&
    (parent?.name !== campaign.name ||
      (campaign.eventId && parent.eventId !== campaign.eventId)),
  );
  return {
    ...plan,
    fingerprint,
    targets,
    aliasChanges,
    campaignChanged,
    parent,
  };
}

export async function previewBannerCampaignImport(
  database: PrismaClient,
  campaign: BannerImportCampaign,
  policy: BannerImportPolicy,
) {
  return database.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const { campaignKey, rows, fingerprint, aliasChanges, campaignChanged } =
        await readPlan(tx, campaign, policy);
      return {
        campaignKey,
        rows,
        fingerprint,
        aggregateChanges: aliasChanges.length,
        campaignChanges: campaignChanged ? 1 : 0,
        databaseWrites: 0 as const,
      };
    },
    {
      isolationLevel: "RepeatableRead",
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
}

export type BannerImportTransactionReview = {
  lockEvidence?: (tx: Prisma.TransactionClient) => Promise<void>;
  validate?: (
    tx: Prisma.TransactionClient,
    unchanged: boolean,
  ) => Promise<void>;
  audit?: (sourceKey: string) => {
    before?: Prisma.InputJsonValue;
    after: Prisma.InputJsonValue;
  };
};

export async function applyBannerCampaignImport(
  database: PrismaClient,
  authorization: string | GlobalSourceAuthority,
  campaign: BannerImportCampaign,
  policy: BannerImportPolicy,
  rawAcceptance: unknown,
  review?: BannerImportTransactionReview,
) {
  const acceptance = acceptanceSchema.parse(rawAcceptance);
  if (typeof authorization !== "string") {
    const allowed = automaticBannerImportPolicy();
    if (
      policy.mode !== "AUTOMATIC" ||
      policy.operations.some(
        (operation) => !allowed.operations.includes(operation),
      ) ||
      policy.fields.some((field) => !allowed.fields.includes(field))
    )
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Automatic publication exceeds the regional import policy.",
      });
  }
  return database.$transaction(
    async (tx) => {
      await lockSourcePublicationAuthority(tx, authorization);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('global-source-candidates'))::text`;
      const familyIds = [
        ...new Set(
          campaign.pickups.flatMap((pickup) =>
            pickup.familyId ? [pickup.familyId] : [],
          ),
        ),
      ].sort();
      await tx.$queryRaw`SELECT "id" FROM "EventFamily" WHERE "id" IN (SELECT jsonb_array_elements_text(${JSON.stringify(familyIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      const anchors = await tx.bannerFamilyTimingAnchor.findMany({
        where: { familyId: { in: familyIds } },
        select: { anchorEventId: true },
      });
      const eventIds = [
        ...new Set([
          ...anchors.map((anchor) => anchor.anchorEventId),
          ...(campaign.eventId ? [campaign.eventId] : []),
          ...(campaign.projectionAnchor
            ? [campaign.projectionAnchor.anchorEventId]
            : []),
        ]),
      ].sort();
      if (eventIds.length)
        await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" IN (SELECT jsonb_array_elements_text(${JSON.stringify(eventIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      const servantIds = [
        ...new Set(
          campaign.pickups.flatMap((pickup) =>
            pickup.roster.map((member) => member.servantId),
          ),
        ),
      ].sort((a, b) => a - b);
      await tx.$queryRaw`SELECT "id" FROM "Servant" WHERE "id" IN (SELECT jsonb_array_elements_text(${JSON.stringify(servantIds)}::jsonb)::integer) ORDER BY "id" FOR SHARE`;
      await review?.lockEvidence?.(tx);
      const plan = await readPlan(tx, campaign, policy);
      if (plan.rows.some((row) => row.status === "HELD"))
        throw new TRPCError({
          code: "CONFLICT",
          message: "Campaign source or target requires review.",
        });
      const changed = plan.rows.filter((row) => row.status !== "UNCHANGED");
      await review?.validate?.(tx, changed.length === 0);
      if (!changed.length && !plan.aliasChanges.length && !plan.campaignChanged)
        return {
          created: 0,
          adopted: 0,
          updated: 0,
          unchanged: plan.rows.length,
        };
      if (plan.fingerprint !== acceptance.expectedFingerprint)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Campaign source or target changed. Refresh the preview.",
        });
      const targetIds = [
        ...changed.flatMap((row) => (row.bannerId ? [row.bannerId] : [])),
        ...plan.aliasChanges.map((alias) => alias.bannerId),
      ].sort();
      await tx.$queryRaw`SELECT "id" FROM "Banner" WHERE "id" IN (SELECT jsonb_array_elements_text(${JSON.stringify(targetIds)}::jsonb)) ORDER BY "id" FOR UPDATE`;
      const checked = await readPlan(tx, campaign, policy);
      if (checked.fingerprint !== plan.fingerprint)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Campaign target changed while acquiring locks.",
        });
      if (
        campaign.projectionAnchor &&
        !(await tx.bannerFamilyTimingAnchor.findUnique({
          where: { familyId: campaign.projectionAnchor.familyId },
        }))
      ) {
        const anchor = campaign.projectionAnchor;
        await tx.bannerFamilyTimingAnchor.create({
          data: {
            ...anchor,
            jpResetDay: new Date(anchor.jpResetDay),
            naResetDay: new Date(anchor.naResetDay),
            referenceStartsAt: new Date(anchor.referenceStartsAt),
          },
        });
        await tx.curatorChange.create({
          data: {
            actorId:
              typeof authorization === "string"
                ? authorization
                : authorization.actorId,
            targetKind: "FAMILY",
            targetId: anchor.familyId,
            action: "CREATE_BANNER_TIMING_REFERENCE",
            reason: acceptance.reason,
            before: { exists: false },
            after: anchor,
          },
        });
      }
      if (plan.campaignChanged) {
        const metadata = {
          name: campaign.name,
          ...(campaign.eventId ? { eventId: campaign.eventId } : {}),
        };
        await tx.bannerCampaign.upsert({
          where: { sourceKey: campaign.sourceKey },
          create: {
            sourceKey: campaign.sourceKey,
            sourceRegion: campaign.sourceRegion,
            ...metadata,
          },
          update: metadata,
        });
        if (campaign.eventId)
          await tx.curatorChange.create({
            data: {
              actorId:
                typeof authorization === "string"
                  ? authorization
                  : authorization.actorId,
              targetKind: "FAMILY",
              targetId: campaign.pickups[0]!.familyId!,
              action: "LINK_BANNER_CAMPAIGN_EVENT",
              reason: acceptance.reason,
              before: JSON.parse(
                JSON.stringify(plan.parent ?? { exists: false }),
              ) as Prisma.InputJsonValue,
              after: { sourceKey: campaign.sourceKey, ...metadata },
            },
          });
      }
      const records = changed.map((row) => ({
        ...row,
        id: row.bannerId ?? randomUUID(),
        source: campaign.pickups.find(
          (pickup) => pickup.sourceKey === row.sourceKey,
        )!,
      }));
      const counts = await writeBannerImportRecords(
        tx,
        campaign,
        records,
        plan.targets,
        authorization,
        acceptance.reason,
        review,
      );
      for (const alias of plan.aliasChanges) {
        const before = plan.targets.find(
          (target) => target.id === alias.bannerId,
        )!;
        await tx.bannerSourceIdentity.create({
          data: {
            bannerId: alias.bannerId,
            sourceKey: alias.sourceKey,
            sourceUrl: alias.sourceUrl,
            articleContentHash: alias.articleContentHash,
            periodEvidenceHash: alias.periodEvidenceHash,
            campaignKey: campaign.sourceKey,
            aggregate: true,
          },
        });
        await tx.curatorChange.create({
          data: {
            actorId:
              typeof authorization === "string"
                ? authorization
                : authorization.actorId,
            targetKind: "BANNER",
            targetId: alias.bannerId,
            action: "LINK_AGGREGATE_BANNER_ALIAS",
            reason: acceptance.reason,
            before: JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue,
            after: { alias, campaignKey: campaign.sourceKey },
          },
        });
      }
      return {
        ...counts,
        unchanged: plan.rows.length - records.length,
      };
    },
    {
      maxWait: GLOBAL_SOURCE_LIMITS.transactionMaxWaitMs,
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
}

export type BannerImportWrite = {
  id: string;
  sourceKey: string;
  operation: BannerImportOperation;
  changes: readonly BannerImportField[];
  values: BannerImportValues | null;
  source: BannerImportPickup;
  publishedContentHash: string;
};

export async function writeBannerImportRecords(
  tx: Prisma.TransactionClient,
  campaign: Pick<BannerImportCampaign, "sourceKey" | "sourceRegion"> &
    Partial<Pick<BannerImportCampaign, "name" | "eventId">>,
  records: readonly BannerImportWrite[],
  targets: readonly {
    id: string;
    familyId?: string | null;
    sourcePublication: { revision: number } | null;
  }[],
  authorization: string | GlobalSourceAuthority,
  reason: string,
  review?: Pick<BannerImportTransactionReview, "audit">,
) {
  if (!records.length) return { created: 0, adopted: 0, updated: 0 };
  const created = records.filter((row) => row.operation === "CREATE");
  if (created.length)
    await tx.banner.createMany({
      data: created.map((row) => ({
        id: row.id,
        sourceKey: row.sourceKey,
        familyId: row.values!.familyId,
        name: row.values!.name,
        startsAt: new Date(row.values!.startsAt),
        endsAt: row.values!.endsAt ? new Date(row.values!.endsAt) : null,
        startsAtPrecision: row.values!.startsAtPrecision,
        endsAtPrecision: row.values!.endsAtPrecision,
        sourceUrl: row.values!.sourceUrl,
        sourceRegion: row.values!.sourceRegion,
        status: row.values!.status,
      })),
    });
  const updates = records.filter(
    (row) => row.operation !== "CREATE" && row.changes.length,
  );
  if (updates.length) {
    const values = updates.map((row) => ({ id: row.id, ...row.values! }));
    const count =
      await tx.$executeRaw`UPDATE "Banner" b SET "familyId"=x."familyId", "name"=x."name", "sourceUrl"=x."sourceUrl", "sourceRegion"=x."sourceRegion", "status"=x."status"::"ScheduleStatus", "startsAt"=x."startsAt", "endsAt"=x."endsAt", "startsAtPrecision"=x."startsAtPrecision"::"ScheduleTimePrecision", "endsAtPrecision"=x."endsAtPrecision"::"ScheduleTimePrecision", "updatedAt"=CURRENT_TIMESTAMP FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS x("id" TEXT,"familyId" TEXT,"name" TEXT,"sourceUrl" TEXT,"sourceRegion" TEXT,"status" TEXT,"startsAt" TIMESTAMP,"endsAt" TIMESTAMP,"startsAtPrecision" TEXT,"endsAtPrecision" TEXT) WHERE b."id"=x."id"`;
    if (count !== updates.length)
      throw new TRPCError({
        code: "CONFLICT",
        message: "Campaign target set changed during publication.",
      });
  }
  const rosterChanges = records.filter(
    (row) => row.operation === "CREATE" || row.changes.includes("ROSTER"),
  );
  if (rosterChanges.length) {
    await tx.bannerServant.deleteMany({
      where: { bannerId: { in: rosterChanges.map((row) => row.id) } },
    });
    await tx.bannerServant.createMany({
      data: rosterChanges.flatMap((row) =>
        row.values!.featured.map((member) => ({
          bannerId: row.id,
          ...member,
        })),
      ),
    });
  }
  const lineups = created.flatMap((row) =>
    (row.source.lineupWindows ?? []).map((window, index) => ({
      id: randomUUID(),
      sourceKey: bannerImportLineupKey(row.sourceKey, index),
      bannerId: row.id,
      name: row.values!.name,
      startsAt: new Date(window.startsAt),
      endsAt: new Date(window.endsAt),
      evidenceUrl: row.source.sourceUrl,
      sourceRegion: row.values!.sourceRegion,
      featured: row.values!.featured,
    })),
  );
  if (lineups.length) {
    await tx.summonLineup.createMany({
      data: lineups.map(({ featured: _featured, ...lineup }) => lineup),
    });
    await tx.summonLineupServant.createMany({
      data: lineups.flatMap(({ id, featured }) =>
        featured.map((member) => ({ lineupId: id, ...member })),
      ),
    });
  }
  const identities = records.map((row) => ({
    sourceKey: row.sourceKey,
    bannerId: row.id,
    campaignKey: campaign.name ? campaign.sourceKey : null,
    sourceUrl: row.source.sourceUrl,
    articleContentHash: row.source.articleContentHash,
    periodEvidenceHash: row.source.periodEvidenceHash,
  }));
  const createdKeys = new Set(created.map((row) => row.sourceKey));
  const newIdentities = identities.filter((row) =>
    createdKeys.has(row.sourceKey),
  );
  if (newIdentities.length)
    await tx.bannerSourceIdentity.createMany({ data: newIdentities });
  const adoptingKeys = new Set(
    records
      .filter((row) => row.operation === "ADOPT")
      .map((row) => row.sourceKey),
  );
  const existingIdentities = identities.filter((row) =>
    adoptingKeys.has(row.sourceKey),
  );
  if (existingIdentities.length) {
    const identityCount =
      await tx.$executeRaw`INSERT INTO "BannerSourceIdentity" ("sourceKey","bannerId","campaignKey","sourceUrl","articleContentHash","periodEvidenceHash") SELECT x."sourceKey",x."bannerId",x."campaignKey",x."sourceUrl",x."articleContentHash",x."periodEvidenceHash" FROM jsonb_to_recordset(${JSON.stringify(existingIdentities)}::jsonb) AS x("sourceKey" TEXT,"bannerId" TEXT,"campaignKey" TEXT,"sourceUrl" TEXT,"articleContentHash" TEXT,"periodEvidenceHash" TEXT) ON CONFLICT ("sourceKey") DO NOTHING`;
    if (identityCount !== existingIdentities.length)
      throw new TRPCError({
        code: "CONFLICT",
        message: "Campaign source identity belongs to another target or URL.",
      });
  }
  if (campaign.name) {
    const keys = records.map((row) => row.sourceKey);
    await tx.bannerSourceIdentity.updateMany({
      where: { sourceKey: { in: keys }, campaignKey: null },
      data: { campaignKey: campaign.sourceKey },
    });
    const promotedStandaloneKeys = campaign.eventId
      ? records
          .filter((row) => {
            const before = targets.find((target) => target.id === row.id);
            return row.operation === "UPDATE" && before?.familyId === null;
          })
          .map((row) => row.sourceKey)
      : [];
    const retiredCampaignKeys: string[] = [];
    if (promotedStandaloneKeys.length) {
      const existing = await tx.bannerSourceIdentity.findMany({
        where: {
          sourceKey: { in: promotedStandaloneKeys },
          campaignKey: { not: null },
        },
        select: {
          sourceKey: true,
          campaignKey: true,
          campaign: { select: { eventId: true, sourceRegion: true } },
        },
      });
      const migratable = existing.filter(
        (row) =>
          row.campaignKey &&
          row.campaignKey !== campaign.sourceKey &&
          row.campaign?.eventId === null &&
          row.campaign.sourceRegion === campaign.sourceRegion,
      );
      if (migratable.length) {
        await tx.bannerSourceIdentity.updateMany({
          where: { sourceKey: { in: migratable.map((row) => row.sourceKey) } },
          data: { campaignKey: campaign.sourceKey },
        });
        retiredCampaignKeys.push(
          ...new Set(migratable.map((row) => row.campaignKey!)),
        );
      }
    }
    const memberships = await tx.bannerSourceIdentity.findMany({
      where: { sourceKey: { in: keys } },
      select: { campaignKey: true },
    });
    if (memberships.some((row) => row.campaignKey !== campaign.sourceKey))
      throw new TRPCError({
        code: "CONFLICT",
        message: "Pickup already belongs to another campaign.",
      });
    if (retiredCampaignKeys.length)
      await tx.bannerCampaign.deleteMany({
        where: {
          sourceKey: { in: retiredCampaignKeys },
          eventId: null,
          pickups: { none: {} },
        },
      });
  }
  const owners = new Map(
    targets.map((target) => [target.id, target.sourcePublication]),
  );
  const publications = records.map((row) => ({
    bannerId: row.id,
    sourceKey: row.sourceKey,
    ownedFields: [...row.source.fields],
    revision: (owners.get(row.id)?.revision ?? 0) + 1,
    articleContentHash: row.source.articleContentHash,
    periodEvidenceHash: row.source.periodEvidenceHash,
    publishedContentHash: row.publishedContentHash,
    timingAnchorFamilyId: row.source.timing?.familyId ?? null,
    timingAnchorRevision: row.source.timing?.revision ?? null,
    sourceStartsAt:
      row.source.timing?.sourceStartsAt ??
      row.source.noticeProjection?.sourceStartsAt ??
      row.source.reviewedProjection?.sourceStartsAt ??
      null,
    sourceEndsAt:
      row.source.timing?.sourceEndsAt ??
      row.source.noticeProjection?.sourceEndsAt ??
      row.source.reviewedProjection?.sourceEndsAt ??
      null,
    appliedAnchorStartsAt: row.source.timing?.appliedAnchorStartsAt ?? null,
  }));
  await tx.$executeRaw`INSERT INTO "BannerSourcePublication" ("bannerId","sourceKey","ownedFields","revision","articleContentHash","periodEvidenceHash","publishedContentHash","timingAnchorFamilyId","timingAnchorRevision","sourceStartsAt","sourceEndsAt","appliedAnchorStartsAt","updatedAt") SELECT x."bannerId",x."sourceKey",x."ownedFields",x."revision",x."articleContentHash",x."periodEvidenceHash",x."publishedContentHash",x."timingAnchorFamilyId",x."timingAnchorRevision",x."sourceStartsAt",x."sourceEndsAt",x."appliedAnchorStartsAt",CURRENT_TIMESTAMP FROM jsonb_to_recordset(${JSON.stringify(publications)}::jsonb) AS x("bannerId" TEXT,"sourceKey" TEXT,"ownedFields" TEXT[],"revision" INTEGER,"articleContentHash" TEXT,"periodEvidenceHash" TEXT,"publishedContentHash" TEXT,"timingAnchorFamilyId" TEXT,"timingAnchorRevision" INTEGER,"sourceStartsAt" TIMESTAMP,"sourceEndsAt" TIMESTAMP,"appliedAnchorStartsAt" TIMESTAMP) ON CONFLICT ("bannerId") DO UPDATE SET "sourceKey"=EXCLUDED."sourceKey","ownedFields"=EXCLUDED."ownedFields","revision"=EXCLUDED."revision","articleContentHash"=EXCLUDED."articleContentHash","periodEvidenceHash"=EXCLUDED."periodEvidenceHash","publishedContentHash"=EXCLUDED."publishedContentHash","timingAnchorFamilyId"=EXCLUDED."timingAnchorFamilyId","timingAnchorRevision"=EXCLUDED."timingAnchorRevision","sourceStartsAt"=EXCLUDED."sourceStartsAt","sourceEndsAt"=EXCLUDED."sourceEndsAt","appliedAnchorStartsAt"=EXCLUDED."appliedAnchorStartsAt","updatedAt"=CURRENT_TIMESTAMP`;
  const actorId =
    typeof authorization === "string" ? authorization : authorization.actorId;
  await tx.curatorChange.createMany({
    data: records.map((row) => ({
      actorId,
      targetKind: "BANNER",
      targetId: row.id,
      action:
        campaign.sourceRegion === "NA"
          ? "PUBLISH_GLOBAL_BANNER_SOURCE"
          : "PUBLISH_JP_BANNER_SOURCE",
      reason,
      before:
        review?.audit?.(row.sourceKey).before ??
        (JSON.parse(
          JSON.stringify(
            targets.find((target) => target.id === row.id) ?? {
              exists: false,
            },
          ),
        ) as Prisma.InputJsonValue),
      after:
        review?.audit?.(row.sourceKey).after ??
        (JSON.parse(
          JSON.stringify({
            campaignKey: campaign.sourceKey,
            values: row.values,
            sourceKey: row.sourceKey,
            articleContentHash: row.source.articleContentHash,
            periodEvidenceHash: row.source.periodEvidenceHash,
            ...(row.source.lineupWindows
              ? { lineupWindows: row.source.lineupWindows }
              : {}),
            ...(row.source.noticeProjection
              ? { noticeProjection: row.source.noticeProjection }
              : {}),
            ...(row.source.reviewedProjection
              ? { reviewedProjection: row.source.reviewedProjection }
              : {}),
            ...(typeof authorization !== "string"
              ? {
                  automaticPolicyRevision:
                    GLOBAL_BANNER_PUBLICATION_LIMITS.automaticPolicyRevision,
                }
              : {}),
          }),
        ) as Prisma.InputJsonValue),
    })),
  });

  return {
    created: created.length,
    adopted: records.filter((row) => row.operation === "ADOPT").length,
    updated: records.filter((row) => row.operation === "UPDATE").length,
  };
}
