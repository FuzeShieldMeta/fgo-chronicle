import { normalizeServantName } from "./servant-name-lookup";
import type { JpNoticeProjection } from "./jp-banner-projection";
import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import { sha256Json } from "./evidence-hash";
import { z } from "zod";
import {
  effectiveBanner,
  type ScheduleDateOverlay,
} from "./effective-schedule";
import { SERVANT_RARITY_BY_LABEL } from "~/shared/global-reconciliation-config";

export const bannerImportFields = [
  "NAME",
  "ROSTER",
  "SOURCE",
  "TIMING",
] as const;
export const bannerImportFieldSelectionSchema = z
  .array(z.enum(bannerImportFields))
  .min(1)
  .max(bannerImportFields.length)
  .refine(
    (fields) => new Set(fields).size === fields.length,
    "Duplicate publication field.",
  )
  .transform((fields) => [...fields].sort());
export type BannerImportField = (typeof bannerImportFields)[number];
export type BannerImportOperation = "CREATE" | "ADOPT" | "UPDATE";
export type BannerImportPolicy = {
  mode?: "REVIEWED" | "AUTOMATIC";
  operations: readonly BannerImportOperation[];
  fields: readonly BannerImportField[];
};
export type BannerImportValues = {
  name: string;
  sourceUrl: string | null;
  startsAt: string;
  endsAt: string | null;
  startsAtPrecision: "EXACT" | "DATE_ONLY";
  endsAtPrecision: "EXACT" | "DATE_ONLY" | null;
  status: "OFFICIAL" | "CURATED" | "PROJECTED";
  sourceRegion: string;
  familyId: string | null;
  featured: readonly { servantId: number; soloRateUp: boolean }[];
};
export type BannerImportLineupWindow = {
  sourceStartsAt: string;
  sourceEndsAt: string;
  startsAt: string;
  endsAt: string;
};
export function bannerImportLineupKey(sourceKey: string, index: number) {
  return `${sourceKey}:window:${index + 1}`;
}
export type BannerImportTarget = {
  id: string;
  sourceKey: string;
  name: string;
  sourceUrl: string | null;
  sourceRegion: string;
  familyId: string | null;
  startsAt: Date;
  endsAt: Date | null;
  startsAtPrecision: BannerImportValues["startsAtPrecision"];
  endsAtPrecision: BannerImportValues["endsAtPrecision"];
  status: BannerImportValues["status"];
  updatedAt: Date;
  hidden: boolean;
  dateOverlay?: ScheduleDateOverlay | null;
  featured: { servantId: number; soloRateUp: boolean }[];
  summonLineups: readonly {
    id: string;
    sourceKey?: string;
    startsAt?: Date;
    endsAt?: Date | null;
    evidenceUrl?: string;
    sourceRegion?: string;
    featured?: BannerImportValues["featured"];
  }[];
  sourceIdentities: readonly {
    sourceKey: string;
    campaignKey?: string | null;
    campaign?: { eventId: string | null; sourceRegion: string } | null;
    aggregate?: boolean;
    sourceUrl: string;
    articleContentHash: string;
    periodEvidenceHash: string;
  }[];
  sourcePublication: {
    sourceKey: string;
    ownedFields: readonly string[];
    articleContentHash: string;
    periodEvidenceHash: string;
    publishedContentHash: string;
    timingAnchorFamilyId?: string | null;
    timingAnchorRevision?: number | null;
    sourceStartsAt?: Date | null;
    sourceEndsAt?: Date | null;
    appliedAnchorStartsAt?: Date | null;
  } | null;
};
export type BannerImportPickup = {
  sourceKey: string;
  sourceUrl: string;
  articleContentHash: string;
  periodEvidenceHash: string;
  fields: readonly BannerImportField[];
  values: BannerImportValues | null;
  roster: readonly { servantId: number; rarity: number; className?: string }[];
  familyId?: string | null;
  issues: readonly string[];
  targetId?: string;
  campaignKey?: string;
  publicationContentHash?: string;
  acknowledgeRemovedTargets?: boolean;
  counterpartSourceKey?: string;
  noticeProjection?: JpNoticeProjection;
  reviewedProjection?: {
    sourceStartsAt: string;
    sourceEndsAt: string;
  };
  lineupWindows?: readonly BannerImportLineupWindow[];
  timing?: {
    familyId: string;
    revision: number;
    sourceStartsAt: string;
    sourceEndsAt: string;
    appliedAnchorStartsAt: string | null;
  };
};
export type BannerImportCampaign = {
  sourceKey: string;
  sourceRegion: "JP" | "NA";
  name: string;
  eventId?: string;
  aggregateAliases?: readonly {
    bannerId: string;
    sourcePickupCount: number;
    addedServantIds?: readonly number[];
    removedServantIds?: readonly number[];
    sourceKey: string;
    sourceUrl: string;
    articleContentHash: string;
    periodEvidenceHash: string;
  }[];
  projectionAnchor?: {
    familyId: string;
    anchorEventId: string;
    jpResetDay: string;
    naResetDay: string;
    referenceStartsAt: string;
    sourceFactsHash: string;
    factsHash: string;
    sourceUrl: string;
  };
  pickups: readonly BannerImportPickup[];
};

export function bannerImportValues(
  target: Pick<
    BannerImportTarget,
    | "name"
    | "sourceUrl"
    | "startsAt"
    | "endsAt"
    | "startsAtPrecision"
    | "endsAtPrecision"
    | "status"
    | "sourceRegion"
    | "familyId"
    | "featured"
  >,
): BannerImportValues {
  return {
    name: target.name,
    sourceUrl: target.sourceUrl,
    startsAt: target.startsAt.toISOString(),
    endsAt: target.endsAt?.toISOString() ?? null,
    startsAtPrecision: target.startsAtPrecision,
    endsAtPrecision: target.endsAtPrecision,
    status: target.status,
    sourceRegion: target.sourceRegion,
    familyId: target.familyId,
    featured: target.featured
      .map(({ servantId, soloRateUp }) => ({ servantId, soloRateUp }))
      .sort((a, b) => a.servantId - b.servantId),
  };
}

export function bannerImportContentHash(values: BannerImportValues | null) {
  return sha256Json(values);
}

function selectedValues(
  source: BannerImportPickup,
  current?: BannerImportTarget,
) {
  const proposed = source.values;
  if (!proposed) return null;
  const base = current ? bannerImportValues(current) : proposed;
  const owns = (field: BannerImportField) => source.fields.includes(field);
  return {
    name: owns("NAME") ? proposed.name : base.name,
    sourceUrl: owns("SOURCE") ? proposed.sourceUrl : base.sourceUrl,
    startsAt: owns("TIMING") ? proposed.startsAt : base.startsAt,
    endsAt: owns("TIMING") ? proposed.endsAt : base.endsAt,
    startsAtPrecision: owns("TIMING")
      ? proposed.startsAtPrecision
      : base.startsAtPrecision,
    endsAtPrecision: owns("TIMING")
      ? proposed.endsAtPrecision
      : base.endsAtPrecision,
    status: owns("SOURCE") ? proposed.status : base.status,
    sourceRegion: owns("SOURCE") ? proposed.sourceRegion : base.sourceRegion,
    familyId: owns("SOURCE") ? proposed.familyId : base.familyId,
    featured: [...(owns("ROSTER") ? proposed.featured : base.featured)].sort(
      (a, b) => a.servantId - b.servantId,
    ),
  };
}

function changedFields(
  current: BannerImportValues,
  proposed: BannerImportValues,
) {
  const equal = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  return bannerImportFields.filter((field) => {
    switch (field) {
      case "NAME":
        return current.name !== proposed.name;
      case "ROSTER":
        return !equal(current.featured, proposed.featured);
      case "SOURCE":
        return !equal(
          [
            current.sourceUrl,
            current.sourceRegion,
            current.status,
            current.familyId,
          ],
          [
            proposed.sourceUrl,
            proposed.sourceRegion,
            proposed.status,
            proposed.familyId,
          ],
        );
      case "TIMING":
        return !equal(
          [
            current.startsAt,
            current.endsAt,
            current.startsAtPrecision,
            current.endsAtPrecision,
          ],
          [
            proposed.startsAt,
            proposed.endsAt,
            proposed.startsAtPrecision,
            proposed.endsAtPrecision,
          ],
        );
    }
  });
}

export function planBannerPickupImport(
  source: BannerImportPickup,
  targets: readonly BannerImportTarget[],
  policy: BannerImportPolicy,
  hasVerifiedStandaloneAggregate = false,
) {
  const issues = [...source.issues];
  const bindings = targets.filter(
    (target) =>
      target.sourceKey === source.sourceKey ||
      target.sourceIdentities.some(
        (identity) => identity.sourceKey === source.sourceKey,
      ),
  );
  const selected = source.targetId
    ? targets.find((target) => target.id === source.targetId)
    : undefined;
  const current = selected ?? (bindings.length === 1 ? bindings[0] : undefined);
  if (
    bindings.length > 1 ||
    (selected && bindings.some((target) => target.id !== selected.id))
  )
    issues.push("EXISTING_IDENTITY_REQUIRES_REVIEW");
  if (source.targetId && !selected) issues.push("TARGET_NOT_FOUND");
  const values = selectedValues(source, current);
  if (
    !source.issues.length &&
    values &&
    (!values.name.trim() ||
      values.name.length > BANNER_SYNC_LIMITS.maxTextCharacters ||
      !z.iso.datetime().safeParse(values.startsAt).success ||
      (values.endsAt !== null &&
        (!z.iso.datetime().safeParse(values.endsAt).success ||
          Date.parse(values.endsAt) < Date.parse(values.startsAt))) ||
      !values.featured.length ||
      new Set(values.featured.map((member) => member.servantId)).size !==
        values.featured.length)
  )
    issues.push("INVALID_PROPOSED_BANNER");
  const windows = source.lineupWindows;
  if (
    windows &&
    (!values ||
      windows.length < 2 ||
      windows.length > BANNER_SYNC_LIMITS.maxLineupsPerBanner ||
      !source.fields.includes("TIMING") ||
      !source.fields.includes("ROSTER") ||
      values.startsAtPrecision !== "EXACT" ||
      values.endsAtPrecision !== "EXACT" ||
      values.startsAt !== windows[0]?.startsAt ||
      values.endsAt !== windows.at(-1)?.endsAt ||
      windows.some(
        (window, index) =>
          [
            window.startsAt,
            window.endsAt,
            window.sourceStartsAt,
            window.sourceEndsAt,
          ].some((date) => !z.iso.datetime().safeParse(date).success) ||
          Date.parse(window.startsAt) >= Date.parse(window.endsAt) ||
          Date.parse(window.sourceStartsAt) >=
            Date.parse(window.sourceEndsAt) ||
          (index > 0 &&
            (Date.parse(windows[index - 1]!.endsAt) >=
              Date.parse(window.startsAt) ||
              Date.parse(windows[index - 1]!.sourceEndsAt) >=
                Date.parse(window.sourceStartsAt))),
      ))
  )
    issues.push("INVALID_PICKUP_LINEUP_WINDOWS");
  const publishedContentHash = windows
    ? sha256Json({ values, windows })
    : (source.publicationContentHash ?? bannerImportContentHash(values));
  const existingLineups = current?.summonLineups ?? [];
  const sameWindows = windows
    ? existingLineups.length === windows.length &&
      windows.every((window, index) => {
        const lineup = existingLineups.find(
          (row) =>
            row.sourceKey === bannerImportLineupKey(source.sourceKey, index),
        );
        return (
          lineup?.startsAt?.toISOString() === window.startsAt &&
          lineup.endsAt?.toISOString() === window.endsAt &&
          lineup.evidenceUrl === source.sourceUrl &&
          lineup.sourceRegion === values?.sourceRegion &&
          JSON.stringify(
            lineup.featured
              ?.map(({ servantId, soloRateUp }) => ({ servantId, soloRateUp }))
              .sort((a, b) => a.servantId - b.servantId),
          ) === JSON.stringify(values?.featured)
        );
      })
    : !existingLineups.length;
  const identity = current?.sourceIdentities.find(
    (row) => row.sourceKey === source.sourceKey,
  );
  const owner = current?.sourcePublication;
  const unchanged = Boolean(
    current &&
    values &&
    !current.hidden &&
    sameWindows &&
    !current.dateOverlay &&
    identity?.sourceUrl === source.sourceUrl &&
    (!source.campaignKey || identity.campaignKey === source.campaignKey) &&
    owner?.articleContentHash === source.articleContentHash &&
    owner.periodEvidenceHash === source.periodEvidenceHash &&
    owner?.sourceKey === source.sourceKey &&
    owner.publishedContentHash === publishedContentHash &&
    JSON.stringify(owner.ownedFields) === JSON.stringify(source.fields) &&
    bannerImportContentHash(bannerImportValues(current)) ===
      bannerImportContentHash(values) &&
    (!source.noticeProjection ||
      (owner.timingAnchorFamilyId === null &&
        owner.sourceStartsAt?.toISOString() ===
          source.noticeProjection.sourceStartsAt &&
        owner.sourceEndsAt?.toISOString() ===
          source.noticeProjection.sourceEndsAt)) &&
    (!source.reviewedProjection ||
      (owner.timingAnchorFamilyId === null &&
        owner.sourceStartsAt?.toISOString() ===
          source.reviewedProjection.sourceStartsAt &&
        owner.sourceEndsAt?.toISOString() ===
          source.reviewedProjection.sourceEndsAt)) &&
    (!source.timing ||
      (owner.timingAnchorFamilyId === source.timing.familyId &&
        owner.timingAnchorRevision === source.timing.revision &&
        owner.sourceStartsAt?.toISOString() === source.timing.sourceStartsAt &&
        owner.sourceEndsAt?.toISOString() === source.timing.sourceEndsAt &&
        (owner.appliedAnchorStartsAt?.toISOString() ?? null) ===
          source.timing.appliedAnchorStartsAt)),
  );

  let operation: BannerImportOperation = current
    ? identity
      ? "UPDATE"
      : "ADOPT"
    : "CREATE";
  if (current && current.sourceKey !== source.sourceKey && !identity)
    operation = "ADOPT";
  if (!unchanged && current && !policy.operations.includes(operation))
    issues.push("EXISTING_IDENTITY_REQUIRES_REVIEW");
  if (!unchanged && !current && !policy.operations.includes("CREATE"))
    issues.push("BANNER_CREATION_NOT_PERMITTED");
  if (
    !current &&
    !bannerImportFields.every((field) => source.fields.includes(field))
  )
    issues.push("COMPLETE_BANNER_FIELDS_REQUIRED");
  if (!values && !issues.length) issues.push("INVALID_PROPOSED_BANNER");
  if (
    (source.fields.includes("TIMING") || source.fields.includes("ROSTER")) &&
    !source.fields.includes("SOURCE")
  )
    issues.push("SOURCE_PROVENANCE_REQUIRED");
  const changes =
    current && values
      ? changedFields(bannerImportValues(current), values)
      : [...source.fields];
  if (
    !unchanged &&
    source.fields.some((field) => !policy.fields.includes(field))
  )
    issues.push("BANNER_FIELDS_NOT_PERMITTED");
  const canAssignFamily = Boolean(
    current &&
    values &&
    current.familyId === null &&
    values.familyId !== null &&
    source.familyId === values.familyId &&
    source.fields.includes("SOURCE") &&
    (policy.mode === "AUTOMATIC"
      ? identity?.sourceUrl === source.sourceUrl
      : source.targetId === current.id),
  );
  if (!unchanged && current && policy.operations.includes(operation)) {
    if (windows) issues.push("RECURRING_TARGET_REQUIRES_REVIEW");
    if (current.hidden || current.summonLineups.length || current.dateOverlay)
      issues.push("PROTECTED_OR_LINEUP_TARGET");
    if (
      current.status === "CURATED" ||
      (current.status !== "PROJECTED" && values?.sourceRegion !== "NA")
    )
      issues.push("OFFICIAL_TARGET_PROTECTED");
    if (values && current.familyId !== values.familyId && !canAssignFamily)
      issues.push("TARGET_FAMILY_REQUIRES_REVIEW");
    if (
      owner &&
      owner.sourceKey !== source.sourceKey &&
      !(
        source.targetId === current.id &&
        values?.sourceRegion === "NA" &&
        current.sourceRegion === "JP_PROJECTED" &&
        current.status === "PROJECTED" &&
        source.counterpartSourceKey === owner.sourceKey &&
        current.sourceIdentities.some(
          (identity) => identity.sourceKey === owner.sourceKey,
        )
      )
    )
      issues.push("SOURCE_OWNERSHIP_REQUIRES_REVIEW");
    if (
      owner?.ownedFields.some(
        (field) => !source.fields.some((selected) => selected === field),
      )
    )
      issues.push("REVIEW_ALL_OWNED_FIELDS");
    const acceptedEvidence =
      owner?.sourceKey === source.sourceKey ? owner : identity;
    if (
      policy.mode === "AUTOMATIC" &&
      acceptedEvidence &&
      (acceptedEvidence.articleContentHash !== source.articleContentHash ||
        acceptedEvidence.periodEvidenceHash !== source.periodEvidenceHash)
    )
      issues.push("SOURCE_EVIDENCE_REQUIRES_REVIEW");
  }
  if (
    current &&
    source.fields.includes("ROSTER") &&
    !source.acknowledgeRemovedTargets &&
    current.featured.some(
      (member) =>
        !values?.featured.some((next) => next.servantId === member.servantId),
    )
  )
    issues.push("REMOVED_PLAN_TARGETS_REQUIRE_ACKNOWLEDGEMENT");
  if (
    operation === "ADOPT" &&
    current &&
    !source.roster.some((member) =>
      current.featured.some(
        (existing) => existing.servantId === member.servantId,
      ),
    )
  )
    issues.push("TARGET_IDENTITY_REQUIRES_REVIEW");
  const sourceIds = source.roster
    .map((member) => member.servantId)
    .sort((a, b) => a - b);
  const canPromoteStandaloneCampaign = Boolean(
    canAssignFamily &&
    identity?.sourceUrl === source.sourceUrl &&
    identity.campaign?.eventId === null &&
    identity.campaign.sourceRegion ===
      (values?.sourceRegion === "NA" ? "NA" : "JP"),
  );
  if (
    source.campaignKey &&
    identity?.campaignKey &&
    identity.campaignKey !== source.campaignKey &&
    !canPromoteStandaloneCampaign
  )
    issues.push("CAMPAIGN_MEMBERSHIP_REQUIRES_REVIEW");
  const candidateIds = targets
    .filter((target) => {
      if (bindings.includes(target) || target === selected) return false;
      if (
        target.sourceIdentities.some(
          (binding) =>
            binding.sourceUrl === source.sourceUrl &&
            binding.periodEvidenceHash === source.periodEvidenceHash,
        )
      )
        return true;
      const sameRoster =
        JSON.stringify(
          target.featured
            .map((member) => member.servantId)
            .sort((a, b) => a - b),
        ) === JSON.stringify(sourceIds);
      const sameFamily = Boolean(
        source.familyId && target.familyId === source.familyId,
      );
      const sameNotice =
        target.sourceUrl === source.sourceUrl ||
        target.sourceIdentities.some(
          (binding) => binding.sourceUrl === source.sourceUrl,
        );
      const effective = effectiveBanner(target);
      const owner = target.sourceIdentities.find(
        (binding) => binding.sourceKey === target.sourcePublication?.sourceKey,
      );
      const distinctCampaign =
        (!current || unchanged) &&
        !target.hidden &&
        !sameFamily &&
        !sameRoster &&
        !target.summonLineups.length &&
        (!windows || policy.mode === "REVIEWED") &&
        !source.counterpartSourceKey &&
        source.campaignKey &&
        owner?.campaignKey &&
        owner.campaignKey !== source.campaignKey &&
        owner.sourceUrl === target.sourceUrl &&
        owner.articleContentHash ===
          target.sourcePublication?.articleContentHash &&
        owner.periodEvidenceHash ===
          target.sourcePublication?.periodEvidenceHash &&
        bannerImportFields.every(
          (field) =>
            source.fields.includes(field) &&
            target.sourcePublication?.ownedFields.includes(field),
        );
      if (
        !sameNotice &&
        !target.dateOverlay &&
        owner &&
        target.sourcePublication?.ownedFields.includes("TIMING") &&
        owner.sourceKey.startsWith("publisher:") &&
        owner.sourceKey.split(":").slice(0, 2).join(":") ===
          source.sourceKey.split(":").slice(0, 2).join(":") &&
        values?.startsAtPrecision === "EXACT" &&
        values.endsAtPrecision === "EXACT" &&
        values.endsAt &&
        effective.startsAtPrecision === "EXACT" &&
        effective.endsAtPrecision === "EXACT" &&
        effective.endsAt &&
        (effective.startsAt.getTime() > Date.parse(values.endsAt) ||
          effective.endsAt.getTime() < Date.parse(values.startsAt) ||
          (distinctCampaign &&
            (windows ?? [values]).every(
              (window) =>
                effective.startsAt.toISOString() !== window.startsAt &&
                effective.endsAt?.toISOString() !== window.endsAt,
            )))
      )
        return false;
      const overlaps =
        values &&
        bannerOverlapsWindow(
          effective,
          Date.parse(values.startsAt),
          Date.parse(values.endsAt ?? values.startsAt),
        );
      const sameSsr = source.roster.some(
        (member) =>
          member.rarity === SERVANT_RARITY_BY_LABEL.ssr &&
          target.featured.some((other) => other.servantId === member.servantId),
      );
      const partialLegacyRoster =
        !current &&
        sameFamily &&
        !target.sourceIdentities.length &&
        !target.sourcePublication &&
        !target.sourceUrl &&
        target.startsAtPrecision === "DATE_ONLY" &&
        target.endsAtPrecision === "DATE_ONLY" &&
        target.featured.length > 0 &&
        target.featured.length < sourceIds.length &&
        target.featured.every(({ servantId }) =>
          sourceIds.includes(servantId),
        ) &&
        values?.endsAt &&
        bannerMatchesWindow(
          target,
          Date.parse(values.startsAt),
          Date.parse(values.endsAt),
        );
      return (
        Boolean(partialLegacyRoster) ||
        (sameRoster && (sameFamily || sameNotice || Boolean(overlaps))) ||
        (sameSsr &&
          (sameFamily ||
            sameNotice ||
            (!source.familyId &&
              overlaps &&
              (!hasVerifiedStandaloneAggregate || !target.familyId))))
      );
    })
    .map((target) => target.id);
  if (candidateIds.length) issues.push("POSSIBLE_EXISTING_BANNER");
  return {
    sourceKey: source.sourceKey,
    bannerId: current?.id ?? null,
    candidateIds,
    issues: [...new Set(issues)],
    changes,
    operation,
    status: issues.length
      ? ("HELD" as const)
      : unchanged
        ? ("UNCHANGED" as const)
        : operation === "CREATE"
          ? ("READY_TO_CREATE" as const)
          : operation === "ADOPT"
            ? ("READY_TO_ADOPT" as const)
            : ("READY_TO_UPDATE" as const),
    publishedContentHash,
    values,
  };
}

export function planBannerCampaignImport(
  campaign: BannerImportCampaign,
  targets: readonly BannerImportTarget[],
  policy: BannerImportPolicy,
  verifiedStandaloneNotices: ReadonlySet<string> = new Set(),
) {
  if (
    new Set(campaign.pickups.map((pickup) => pickup.sourceKey)).size !==
    campaign.pickups.length
  )
    throw new Error("Duplicate pickup source identity in a campaign.");
  const rows = campaign.pickups.map((pickup) =>
    planBannerPickupImport(
      { ...pickup, campaignKey: campaign.sourceKey },
      targets,
      policy,
      verifiedStandaloneNotices.has(pickup.sourceUrl),
    ),
  );
  const targetIds = rows.flatMap((row) => (row.bannerId ? [row.bannerId] : []));
  if (new Set(targetIds).size !== targetIds.length)
    throw new Error("Several pickups select the same canonical banner.");
  const evidence = campaign.pickups.map(
    (pickup) => `${pickup.sourceUrl}#${pickup.periodEvidenceHash}`,
  );
  if (new Set(evidence).size !== evidence.length)
    throw new Error("Several pickups select the same source section.");
  return { campaignKey: campaign.sourceKey, rows };
}

type BannerWindow = Pick<
  BannerImportTarget,
  "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision"
>;

function compareBannerBoundary(
  stored: Date,
  precision: BannerWindow["endsAtPrecision"],
  source: number,
) {
  return precision === "DATE_ONLY"
    ? stored
        .toISOString()
        .slice(0, 10)
        .localeCompare(new Date(source).toISOString().slice(0, 10))
    : stored.getTime() - source;
}

export function bannerOverlapsWindow(
  target: BannerWindow,
  startsAt: number,
  endsAt: number,
) {
  return (
    Number.isFinite(startsAt) &&
    Number.isFinite(endsAt) &&
    endsAt >= startsAt &&
    compareBannerBoundary(target.startsAt, target.startsAtPrecision, endsAt) <=
      0 &&
    (!target.endsAt ||
      compareBannerBoundary(target.endsAt, target.endsAtPrecision, startsAt) >=
        0)
  );
}

export function bannerMatchesWindow(
  target: BannerWindow,
  startsAt: number,
  endsAt: number,
) {
  return (
    target.endsAt !== null &&
    Number.isFinite(startsAt) &&
    Number.isFinite(endsAt) &&
    endsAt >= startsAt &&
    compareBannerBoundary(
      target.startsAt,
      target.startsAtPrecision,
      startsAt,
    ) === 0 &&
    compareBannerBoundary(target.endsAt, target.endsAtPrecision, endsAt) === 0
  );
}

export function matchAutomaticBannerTarget(
  source: Pick<
    BannerImportPickup,
    "sourceKey" | "familyId" | "roster" | "values"
  >,
  targets: readonly BannerImportTarget[],
  catalogue: ReadonlyMap<number, string> = new Map(),
) {
  const registered = targets.filter(
    (target) =>
      target.sourceKey === source.sourceKey ||
      target.sourceIdentities.some(
        (identity) => identity.sourceKey === source.sourceKey,
      ),
  );
  if (registered.length) return registered.length === 1 ? registered[0] : null;
  if (!source.values) return null;
  const ids = source.roster
    .map((member) => member.servantId)
    .sort((a, b) => a - b)
    .join(",");
  const highestRarity = Math.max(
    ...source.roster.map((member) => member.rarity),
  );
  const primaryIds = source.roster
    .filter((member) => member.rarity === highestRarity)
    .map((member) => member.servantId);
  const nameSet = (members: readonly { servantId: number }[]) => {
    const names = members.map((member) => catalogue.get(member.servantId));
    return names.every((name) => name !== undefined)
      ? names
          .map((name) => normalizeServantName(name))
          .sort()
          .join("\n")
      : null;
  };
  const sourceNames = nameSet(source.roster);
  const candidates = targets.filter(
    (target) =>
      !target.hidden &&
      target.status === "PROJECTED" &&
      (source.values?.sourceRegion !== "JP_PROJECTED" ||
        target.sourceRegion === "JP_PROJECTED") &&
      !target.dateOverlay &&
      !target.summonLineups.length &&
      !target.sourceIdentities.some((identity) => identity.aggregate) &&
      target.familyId === (source.familyId ?? null) &&
      (Boolean(source.familyId) ||
        ((target.sourceRegion === source.values?.sourceRegion ||
          !target.sourcePublication) &&
          (target.sourceUrl === source.values?.sourceUrl ||
            (target.startsAt.toISOString() === source.values?.startsAt &&
              (target.endsAt?.toISOString() ?? null) ===
                source.values?.endsAt)))) &&
      bannerOverlapsWindow(
        target,
        Date.parse(source.values!.startsAt),
        Date.parse(source.values!.endsAt ?? source.values!.startsAt),
      ),
  );
  const matches = candidates.filter(
    (target) =>
      target.featured
        .map((member) => member.servantId)
        .sort((a, b) => a - b)
        .join(",") === ids,
  );
  if (!matches.length && source.familyId && source.values.endsAt) {
    const { startsAt, endsAt } = source.values;
    const roster = new Set(source.roster.map((member) => member.servantId));
    matches.push(
      ...candidates.filter(
        (target) =>
          !target.sourcePublication &&
          !target.sourceIdentities.length &&
          (!target.sourceUrl ||
            target.sourceUrl === source.values?.sourceUrl) &&
          target.featured.length < roster.size &&
          primaryIds.every((id) =>
            target.featured.some((member) => member.servantId === id),
          ) &&
          target.featured.every((member) => roster.has(member.servantId)) &&
          bannerMatchesWindow(target, Date.parse(startsAt), Date.parse(endsAt)),
      ),
    );
  }
  if (
    !matches.length &&
    sourceNames &&
    highestRarity === SERVANT_RARITY_BY_LABEL.ssr
  ) {
    matches.push(
      ...candidates.filter(
        (target) =>
          !target.sourcePublication &&
          !target.sourceIdentities.length &&
          primaryIds.every((id) =>
            target.featured.some((member) => member.servantId === id),
          ) &&
          nameSet(target.featured) === sourceNames,
      ),
    );
  }

  return matches.length === 1 ? matches[0] : null;
}

type AggregateAlias = NonNullable<
  BannerImportCampaign["aggregateAliases"]
>[number];

export function aggregateTargetMatches(
  target: BannerImportTarget,
  sourceUrl: string,
  pickups: readonly BannerImportPickup[],
  requireExactWindow = false,
) {
  if (
    pickups.length < 2 ||
    target.hidden ||
    target.status !== "PROJECTED" ||
    target.dateOverlay ||
    target.summonLineups.length ||
    !target.featured.length ||
    target.familyId !== (pickups[0]!.familyId ?? null)
  )
    return false;
  let start = Infinity;
  let end = -Infinity;
  for (const pickup of pickups) {
    if (
      pickup.sourceUrl !== sourceUrl ||
      (pickup.familyId ?? null) !== target.familyId ||
      pickup.targetId === target.id ||
      pickup.issues.length ||
      !pickup.values?.endsAt
    )
      return false;
    const pickupStart = Date.parse(pickup.values.startsAt);
    const pickupEnd = Date.parse(pickup.values.endsAt);
    if (
      !Number.isFinite(pickupStart) ||
      !Number.isFinite(pickupEnd) ||
      pickupEnd < pickupStart
    )
      return false;
    start = Math.min(start, pickupStart);
    end = Math.max(end, pickupEnd);
  }
  if (requireExactWindow)
    return (
      (!target.sourceUrl || target.sourceUrl === sourceUrl) &&
      bannerMatchesWindow(target, start, end)
    );
  return (
    bannerOverlapsWindow(target, start, end) &&
    (target.sourceUrl === sourceUrl ||
      target.sourceIdentities.some(
        (identity) => identity.sourceUrl === sourceUrl,
      ) ||
      bannerMatchesWindow(target, start, end))
  );
}

export function findMatchingAggregateBinding(
  target: BannerImportTarget,
  alias: Pick<
    AggregateAlias,
    "sourceUrl" | "articleContentHash" | "periodEvidenceHash"
  > &
    Partial<Pick<AggregateAlias, "sourceKey">>,
  campaignKey: string,
) {
  return target.sourceIdentities.find(
    (identity) =>
      identity.aggregate &&
      identity.campaignKey === campaignKey &&
      identity.sourceUrl === alias.sourceUrl &&
      (!alias.sourceKey || identity.sourceKey === alias.sourceKey) &&
      identity.articleContentHash === alias.articleContentHash &&
      identity.periodEvidenceHash === alias.periodEvidenceHash,
  );
}

export function matchBannerAggregateAliases(
  campaign: BannerImportCampaign,
  targets: readonly BannerImportTarget[],
  completeSourceCounts: ReadonlyMap<string, number> = new Map(),
) {
  const aliases: AggregateAlias[] = [];
  const issues: string[] = [];
  const digest = sha256Json;
  for (const url of new Set(
    campaign.pickups.map((pickup) => pickup.sourceUrl),
  )) {
    const pickups = campaign.pickups.filter(
      (pickup) => pickup.sourceUrl === url,
    );
    if (
      pickups.length < 2 ||
      pickups.length !== completeSourceCounts.get(url) ||
      pickups.some(
        (pickup) =>
          pickup.issues.length ||
          !pickup.values?.endsAt ||
          pickup.familyId !== pickups[0]!.familyId ||
          pickup.articleContentHash !== pickups[0]!.articleContentHash,
      )
    )
      continue;
    const ids = [
      ...new Set(
        pickups.flatMap((pickup) =>
          pickup.roster.map((member) => member.servantId),
        ),
      ),
    ].sort((a, b) => a - b);
    const evidence = {
      sourceUrl: url,
      articleContentHash: pickups[0]!.articleContentHash,
      periodEvidenceHash: digest(
        pickups.map((pickup) => pickup.periodEvidenceHash).sort(),
      ),
    };
    const candidates = targets.filter(
      (target) =>
        aggregateTargetMatches(target, url, pickups) &&
        (Boolean(
          findMatchingAggregateBinding(target, evidence, campaign.sourceKey),
        ) ||
          (!target.sourceIdentities.length &&
            !target.sourcePublication &&
            target.featured.every(({ servantId }) => ids.includes(servantId)) &&
            (target.featured.length === ids.length ||
              (target.familyId !== null &&
                aggregateTargetMatches(target, url, pickups, true))))),
    );
    if (candidates.length > 1) {
      issues.push("MULTIPLE_LEGACY_AGGREGATES");
      continue;
    }
    const target = candidates[0];
    if (!target) continue;
    const binding = findMatchingAggregateBinding(
      target,
      evidence,
      campaign.sourceKey,
    );
    aliases.push({
      bannerId: target.id,
      sourcePickupCount: pickups.length,
      sourceKey:
        binding?.sourceKey ??
        `publisher:${campaign.sourceRegion}:pickup:aggregate-${digest([url, target.id])}`,
      ...evidence,
      addedServantIds: ids.filter(
        (id) => !target.featured.some((member) => member.servantId === id),
      ),
      removedServantIds: target.featured
        .filter((member) => !ids.includes(member.servantId))
        .map((member) => member.servantId)
        .sort((a, b) => a - b),
    });
  }
  const aliasCounts = new Map<string, number>();
  for (const { bannerId } of aliases)
    aliasCounts.set(bannerId, (aliasCounts.get(bannerId) ?? 0) + 1);
  if ([...aliasCounts.values()].some((count) => count > 1))
    issues.push("MULTIPLE_NOTICES_MATCH_LEGACY_AGGREGATE");
  return {
    aliases: aliases.filter(({ bannerId }) => aliasCounts.get(bannerId) === 1),
    issues,
  };
}
