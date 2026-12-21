"use client";
import { useStoryCatalogue } from "./story-catalogue-provider";

import Image from "next/image";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { EventRewardSummary } from "./event-reward-summary";
import {
  englishRewardLabel,
  hasJapaneseRewardText,
} from "~/app/timeline/_lib/reward-labels";
import { useEffect, useState } from "react";

import type { RefObject } from "react";
import {
  incomeResourceLabels,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  resolveRewardInclusion,
  type RewardPreferences,
} from "~/app/timeline/_lib/reward-preferences";
import type { PlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import {
  scheduleStatusNames as statusNames,
  formatCalendarDay,
  formatScheduleDate,
} from "~/app/timeline/_lib/schedule-date";
import {
  timelineLayout,
  timelineSchedule,
} from "~/app/timeline/_lib/timeline-layout-config";
import { getScheduleBadges } from "~/app/timeline/_lib/schedule-badges";
import {
  artworkUrlAfterFailure,
  eventArtworkUrl,
} from "~/app/timeline/_lib/timeline-rail-artwork";
import Link from "next/link";
import { kofiSupportUrl } from "~/app/_lib/support";
import { api, type RouterOutputs } from "~/trpc/react";

type TimelineEntry = RouterOutputs["timeline"]["list"][number];

function formatType(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export type NextPityInfo =
  | { status: "reached"; count: number }
  | { status: "upcoming"; day: string }
  | { status: "none" };

export const detailsSyncPromptDismissedKey =
  "fgo-chronicle:details-sync-prompt-dismissed:v1";

export function TimelineDetailsPlaceholder({
  profile,
  signedIn = false,
  onOpenProfile,
  onOpenAccount,
  onChooseDate,
  planButtonRef,
  nextPity,
  scheduleYear,
  includeNextScheduleYear,
}: {
  profile: PlayerForecastProfile | null;
  signedIn?: boolean;
  onOpenProfile: () => void;
  onOpenAccount?: () => void;
  onChooseDate?: () => void;
  planButtonRef?: RefObject<HTMLButtonElement | null>;
  nextPity?: NextPityInfo;
  scheduleYear?: number;
  includeNextScheduleYear?: boolean;
}) {
  const resolvedScheduleYear = scheduleYear ?? new Date().getUTCFullYear();
  const showNextScheduleYear =
    includeNextScheduleYear ?? new Date().getUTCMonth() === 11;
  const [syncPromptDismissed, setSyncPromptDismissed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(detailsSyncPromptDismissedKey) === "1") {
        setSyncPromptDismissed(true);
      }
    } catch {
      // Ignore storage access errors in restricted browsing modes.
    }
  }, []);

  function dismissSyncPrompt() {
    setSyncPromptDismissed(true);
    try {
      window.localStorage.setItem(detailsSyncPromptDismissedKey, "1");
    } catch {
      // Ignore storage access errors in restricted browsing modes.
    }
  }
  return (
    <TimelinePanel
      className="timeline-details-empty"
      empty
      aria-labelledby="timeline-about-heading"
    >
      <section className="timeline-overview-section">
        <h2 id="timeline-about-heading">Global schedule planner</h2>
        <p>
          Track upcoming FGO Global events, banners, and your future Saint
          Quartz and ticket budget across the next two years.
        </p>
        <div className="timeline-overview-actions">
          {onChooseDate ? (
            <button
              type="button"
              ref={planButtonRef}
              className="timeline-tonal-button"
              onClick={onChooseDate}
            >
              Plan summons
            </button>
          ) : null}
          <button
            id="timeline-overview-balances-button"
            type="button"
            className="timeline-tonal-button"
            onClick={onOpenProfile}
          >
            {profile ? "View balances" : "Add balances"}
          </button>
        </div>
      </section>

      {!profile ? (
        <section className="timeline-overview-section timeline-detail-section">
          <h3>Getting started</h3>
          <ol className="timeline-overview-steps">
            <li>
              <span className="timeline-step-badge" aria-hidden="true">
                1
              </span>
              <div>
                <strong>Enter your starting balances</strong>
                <p>
                  Add your current SQ, tickets, story progress, and login count
                  in <em>Starting balances</em>.
                </p>
              </div>
            </li>
            <li>
              <span className="timeline-step-badge" aria-hidden="true">
                2
              </span>
              <div>
                <strong>Check events and banners</strong>
                <p>
                  Select any bar to view dates, rewards, and rate-up Servants.
                </p>
              </div>
            </li>
            <li>
              <span className="timeline-step-badge" aria-hidden="true">
                3
              </span>
              <div>
                <strong>Budget your rolls</strong>
                <p>
                  Select any date column or <em>Plan summons</em> to budget your
                  rolls and check pity odds.
                </p>
              </div>
            </li>
          </ol>
        </section>
      ) : !signedIn && !syncPromptDismissed && onOpenAccount ? (
        <section className="timeline-overview-section timeline-detail-section timeline-sync-prompt">
          <h3>Back up your planner</h3>
          <p>
            Your balances and plans are currently saved only in this browser.
            Sign in with Google to back them up and sync across devices. Only an
            account ID is saved, with no access to your email or Google Drive.
          </p>
          <div className="timeline-overview-actions">
            <button
              type="button"
              className="timeline-primary-button"
              onClick={onOpenAccount}
            >
              Sign in with Google
            </button>
            <button
              type="button"
              className="timeline-sync-prompt-dismiss"
              aria-label="Dismiss cloud backup prompt"
              onClick={dismissSyncPrompt}
            >
              Dismiss
            </button>
          </div>
        </section>
      ) : null}

      <section className="timeline-overview-section timeline-detail-section">
        <h3>Pull bar colours</h3>
        <div className="timeline-pity-legend">
          <span>
            <i data-swatch="tier-1" aria-hidden="true" />
            1× Pity
          </span>
          <span>
            <i data-swatch="tier-2" aria-hidden="true" />
            2×
          </span>
          <span>
            <i data-swatch="tier-3" aria-hidden="true" />
            3×
          </span>
          <span>
            <i data-swatch="tier-4" aria-hidden="true" />
            4×
          </span>
          <span>
            <i data-swatch="tier-5" aria-hidden="true" />
            5×+
          </span>
          <span>
            <i data-swatch="reserve" aria-hidden="true" />
            Below reserve
          </span>
        </div>
      </section>

      <section className="timeline-overview-section timeline-detail-section">
        <h3>Status & shortcuts</h3>
        {profile ? (
          <p className="timeline-overview-status">
            Forecast starts on{" "}
            <time dateTime={profile.snapshot.effectiveDate}>
              {formatCalendarDay(profile.snapshot.effectiveDate)}
            </time>
            .
          </p>
        ) : null}
        {nextPity?.status === "reached" ? (
          <p className="timeline-overview-pity">
            {nextPity.count >= 2
              ? `Pity ×${nextPity.count} ready today.`
              : "First pity ready today."}
          </p>
        ) : nextPity?.status === "upcoming" ? (
          <p className="timeline-overview-pity">
            First pity reached on{" "}
            <time dateTime={nextPity.day}>
              {formatCalendarDay(nextPity.day)}
            </time>
            .
          </p>
        ) : null}
        <dl className="timeline-shortcut-list">
          <div>
            <dt>
              <kbd>T</kbd>
            </dt>
            <dd>Jump to today</dd>
          </div>
          <div>
            <dt>
              <kbd>←</kbd> <kbd>→</kbd>
            </dt>
            <dd>Scroll week (Shift for day)</dd>
          </div>
          <div>
            <dt>
              <kbd>/</kbd>
            </dt>
            <dd>Search servants & events</dd>
          </div>
        </dl>
      </section>

      <section className="timeline-overview-section timeline-detail-section">
        <h3>Schedule confidence</h3>
        <ul
          className="timeline-confidence-key"
          aria-label="Schedule confidence key"
        >
          <li data-status="OFFICIAL">
            <i aria-hidden="true" />
            <span>
              <strong>Official</strong> - Confirmed by FGO Global announcements
            </span>
          </li>
          <li data-status="CURATED">
            <i aria-hidden="true" />
            <span>
              <strong>Curated</strong> - Verified or refined by maintainers
            </span>
          </li>
          <li data-status="JP_PROJECTED">
            <i aria-hidden="true" />
            <span>
              <strong>Projected</strong> - Estimated from JP (+2 years)
            </span>
          </li>
        </ul>
      </section>

      <footer className="timeline-support-footer">
        <nav
          className="timeline-support-footer-row"
          aria-label="Planner guides and tools"
        >
          <Link href="/servants">Servants</Link>
          <span aria-hidden="true">·</span>
          <Link href="/pity-calculator">Pity calculator</Link>
          <span aria-hidden="true">·</span>
          <Link href={`/schedule/${resolvedScheduleYear}`}>
            {resolvedScheduleYear} schedule
          </Link>
          {showNextScheduleYear ? (
            <>
              <span aria-hidden="true">·</span>
              <Link href={`/schedule/${resolvedScheduleYear + 1}`}>
                {resolvedScheduleYear + 1} schedule
              </Link>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <Link href="/methodology">Methodology</Link>
        </nav>
        <p className="timeline-support-footer-row">
          <span>Free, ad-free fan project</span>
          <span aria-hidden="true">·</span>
          <a href={kofiSupportUrl} target="_blank" rel="noopener noreferrer">
            Support hosting on Ko-fi
          </a>
          <span aria-hidden="true">·</span>
          <Link href="/privacy">Privacy policy</Link>
        </p>
      </footer>
    </TimelinePanel>
  );
}

function signedAmount(value: number) {
  if (value > 0) return `+${value.toLocaleString("en")}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString("en")}`;
  return "0";
}

function RewardInclusionControls({
  rewardId,
  label,
  override,
  onSetRewardInclusion,
}: {
  rewardId: string;
  label: string;
  override: boolean | undefined;
  onSetRewardInclusion: (rewardId: string, included: boolean | null) => void;
}) {
  return (
    <div
      className="timeline-reward-decision-actions"
      role="group"
      aria-label={`Choose whether to include ${label}`}
    >
      {([true, false, null] as const).map((choice) => (
        <button
          key={String(choice)}
          type="button"
          data-selected={(override ?? null) === choice ? "true" : undefined}
          aria-pressed={(override ?? null) === choice}
          onClick={() => onSetRewardInclusion(rewardId, choice)}
        >
          {choice === null ? "Use automatic" : choice ? "Include" : "Exclude"}
        </button>
      ))}
    </div>
  );
}

export function TimelineIncomeDetails({
  cell,
  profile,
  rewardPreferences,
  onSetRewardInclusion,
  onOpenProfile,
  onOpenExcludedRewards,
  onClose,
  onBack,
}: {
  cell: IncomeLedgerCell;
  rewardPreferences: RewardPreferences;
  profile: PlayerForecastProfile | null;
  onSetRewardInclusion: (rewardId: string, included: boolean | null) => void;
  onOpenProfile: () => void;
  onOpenExcludedRewards?: () => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const excludedCount = cell.contributions.filter(
    (reward) => !reward.included && reward.inclusionResolved,
  ).length;
  const pendingCount = cell.contributions.filter(
    (reward) => !reward.included && !reward.inclusionResolved,
  ).length;
  const summonSpending = cell.sessionChanges
    .filter((change) => change.kind === "SUMMON_SPEND")
    .reduce((total, change) => total + change.amount, 0);
  const fragmentConversion = cell.sessionChanges
    .filter((change) => change.kind === "FRAGMENT_CONVERSION")
    .reduce((total, change) => total + change.amount, 0);
  return (
    <TimelinePanel aria-labelledby="timeline-details-heading">
      <TimelinePanelHeader
        title={`${incomeResourceLabels[cell.itemType]} ${signedAmount(cell.delta)}`}
        headingId="timeline-details-heading"
        eyebrow="Resource changes"
        onClose={onClose}
        closeLabel="Close income details"
        back={
          onBack
            ? { label: "Back to previous view", onClick: onBack }
            : undefined
        }
      />

      <dl className="timeline-detail-facts timeline-resource-facts">
        <div>
          <dt>Date</dt>
          <dd>
            <time dateTime={cell.day}>{formatCalendarDay(cell.day)}</time>
          </dd>
        </div>
        <div>
          <dt>Income</dt>
          <dd>{signedAmount(cell.incomeDelta)}</dd>
        </div>
        <div>
          <dt>Summon spending</dt>
          <dd>{signedAmount(summonSpending)}</dd>
        </div>
        {fragmentConversion !== 0 ? (
          <div>
            <dt>Fragment conversion</dt>
            <dd>{signedAmount(fragmentConversion)}</dd>
          </div>
        ) : null}
        <div data-summary-total="true">
          <dt>Net change</dt>
          <dd>{signedAmount(cell.delta)}</dd>
        </div>
        <div data-summary-total="true">
          <dt>Forecast closing balance</dt>
          <dd>
            {cell.closingBalance?.toLocaleString("en") ?? "Not available"}
          </dd>
        </div>
      </dl>

      <section className="timeline-detail-section">
        <h3>Change breakdown</h3>
        <p>
          {excludedCount === 0
            ? pendingCount === 0
              ? "No rewards are excluded."
              : ""
            : excludedCount === 1
              ? "1 excluded reward is not counted."
              : `${excludedCount} excluded rewards are not counted.`}
          {pendingCount > 0
            ? ` ${pendingCount === 1 ? "1 reward needs" : `${pendingCount} rewards need`} your choice and ${pendingCount === 1 ? "is" : "are"} not counted.`
            : ""}
        </p>
        {pendingCount > 0 && onOpenExcludedRewards ? (
          <button
            type="button"
            className="timeline-tonal-button"
            onClick={onOpenExcludedRewards}
          >
            Review all excluded rewards
          </button>
        ) : null}
        <ul>
          {cell.contributions.map((contribution) => {
            const needsDecision =
              contribution.nature === "CONDITIONAL" &&
              !contribution.inclusionResolved;
            const rewardLabelContext = {
              eventName: contribution.rewardSource.event?.name,
              sourceType: contribution.rewardSource.type,
            };
            const sourceLabel = englishRewardLabel(
              contribution.rewardSource.name,
              rewardLabelContext,
            );

            return (
              <li
                key={contribution.id}
                data-needs-decision={needsDecision ? "true" : undefined}
              >
                <span className="timeline-resource-breakdown-head">
                  <span>{sourceLabel}</span>
                  <strong>{signedAmount(contribution.amount)}</strong>
                </span>
                <small>
                  {formatType(contribution.rewardSource.type)}
                  {` · ${formatType(contribution.nature)}`}
                  {contribution.rewardSource.event
                    ? ` · ${contribution.rewardSource.event.name}`
                    : ""}
                  {contribution.included
                    ? " · Included"
                    : !contribution.inclusionResolved
                      ? " · Needs choice"
                      : " · Excluded"}
                  {contribution.reviewStatus === "NEEDS_REVIEW"
                    ? " · Needs re-review"
                    : contribution.reviewedAt
                      ? ""
                      : " · Unreviewed"}
                </small>
                {needsDecision ? (
                  <small className="timeline-reward-decision-status">
                    Needs your choice. This reward is currently{" "}
                    {contribution.included ? "included" : "excluded"} in your
                    forecast.
                  </small>
                ) : null}
                {contribution.inclusionReason ? (
                  <small>{contribution.inclusionReason}</small>
                ) : null}
                {hasJapaneseRewardText(contribution.rewardSource.name) &&
                sourceLabel !== contribution.rewardSource.name ? (
                  <details>
                    <summary>Japanese source name</summary>
                    {contribution.rewardSource.name}
                  </details>
                ) : null}
                {contribution.eligibility ? (
                  <small>
                    {englishRewardLabel(
                      contribution.eligibility,
                      rewardLabelContext,
                    )}
                  </small>
                ) : null}
                {contribution.assumption ? (
                  <small>Assumption: {contribution.assumption}</small>
                ) : null}
                <a
                  href={contribution.rewardSource.evidenceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  View source
                </a>
                {contribution.nature === "CONDITIONAL" ? (
                  <RewardInclusionControls
                    rewardId={contribution.id}
                    label={`${sourceLabel}: ${contribution.amount} ${incomeResourceLabels[contribution.itemType]}`}
                    override={
                      rewardPreferences.includedByRewardId[contribution.id]
                    }
                    onSetRewardInclusion={onSetRewardInclusion}
                  />
                ) : null}
              </li>
            );
          })}
          {cell.sessionChanges.map((change) => (
            <li key={change.id}>
              <span className="timeline-resource-breakdown-head">
                <span>{change.targetName}</span>
                <strong>{signedAmount(change.amount)}</strong>
              </span>
              <small>
                {change.kind === "FRAGMENT_CONVERSION"
                  ? "Fragment conversion"
                  : "Summon spending"}
                {` · ${change.bannerName} · Summon plan`}
              </small>
            </li>
          ))}
        </ul>
      </section>

      {profile ? (
        <p className="timeline-details-message">
          This balance is calculated from your snapshot dated{" "}
          {profile.snapshot.effectiveDate}.
        </p>
      ) : (
        <div className="timeline-details-message">
          <p>
            Add your current balances to calculate an accurate forecast for this
            date.
          </p>
          <button type="button" onClick={onOpenProfile}>
            Enter balances
          </button>
        </div>
      )}
    </TimelinePanel>
  );
}

export function TimelineEntryDetails({
  entry,
  profile,
  timeZone,
  rewardPreferences,
  onSetRewardInclusion,
  onSelectRelated,
  onBackToSearch,
  onClose,
}: {
  entry: Extract<TimelineEntry, { kind: "EVENT" }>;
  profile?: PlayerForecastProfile | null;
  timeZone: string;
  rewardPreferences: RewardPreferences;
  onSetRewardInclusion: (rewardId: string, included: boolean | null) => void;
  onBackToSearch?: () => void;
  onSelectRelated?: (
    entry: Pick<TimelineEntry, "key" | "startsAt" | "startsAtPrecision">,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const catalogue = useStoryCatalogue();
  const input = { kind: "EVENT", id: entry.id } as const;
  const details = api.timeline.details.useQuery(input, {
    staleTime: timelineSchedule.detailsStaleTimeMs,
  });
  const data =
    details.data?.id === input.id && details.data.kind === input.kind
      ? details.data
      : undefined;
  const waitingForDetails = !data && !details.isError;
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
  const [openingRelated, setOpeningRelated] = useState(false);
  const [relatedError, setRelatedError] = useState(false);

  async function selectRelated(
    related: Pick<TimelineEntry, "key" | "startsAt" | "startsAtPrecision">,
  ) {
    if (!onSelectRelated || openingRelated) return;
    setOpeningRelated(true);
    setRelatedError(false);
    try {
      await onSelectRelated(related);
    } catch {
      setRelatedError(true);
    } finally {
      setOpeningRelated(false);
    }
  }

  const family = data?.family;
  const candidateArtworkUrl = family?.artworkReviewedAt
    ? eventArtworkUrl(family)
    : null;
  const reviewedArtworkUrl = artworkUrlAfterFailure(
    candidateArtworkUrl,
    failedArtworkUrl,
  );
  const badges = getScheduleBadges(entry);

  const content = (
    <>
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow={entry.category === "INCOME_SOURCE" ? "Income source" : "Event"}
        className="timeline-entry-header"
        onClose={onClose}
        closeLabel="Close schedule details"
        back={
          onBackToSearch
            ? { label: "Back to results", onClick: onBackToSearch }
            : undefined
        }
      />

      {badges.length > 0 ? (
        <div className="timeline-campaign-meta-bar">
          <div className="timeline-campaign-meta-badges">
            {badges.map((badge) => (
              <span
                key={badge}
                className="timeline-schedule-badge"
                data-badge={badge}
              >
                {badge}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      <dl className="timeline-detail-facts timeline-entry-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <span className="timeline-status-chip" data-status={entry.status}>
              {statusNames[entry.status]}
            </span>
          </dd>
        </div>
        <div>
          <dt>Starts</dt>
          <dd>
            {formatScheduleDate(
              entry.startsAt,
              entry.startsAtPrecision,
              timeZone,
            )}
            {entry.kind === "EVENT"
              ? ` · ${statusNames[entry.dateConfirmation.startsAt]}`
              : null}
          </dd>
        </div>
        <div>
          <dt>Ends</dt>
          <dd>
            {formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}
            {entry.kind === "EVENT" && entry.dateConfirmation.endsAt
              ? ` · ${statusNames[entry.dateConfirmation.endsAt]}`
              : null}
          </dd>
        </div>
      </dl>

      {reviewedArtworkUrl && family ? (
        <figure className="timeline-artwork-card">
          <div className="timeline-artwork">
            <Image
              className="timeline-artwork-image"
              src={reviewedArtworkUrl}
              alt={family.artworkAlt ?? `${family.name} event artwork`}
              fill
              sizes={timelineLayout.eventDetailsArtworkSizes}
              loading="lazy"
              onError={() => setFailedArtworkUrl(reviewedArtworkUrl)}
            />
          </div>
          <figcaption>{family.name}</figcaption>
        </figure>
      ) : null}

      {waitingForDetails ? (
        <p
          className="timeline-details-message"
          data-state="loading"
          role="status"
        >
          Loading details…
        </p>
      ) : null}

      {details.isError ? (
        <div
          className="timeline-details-message"
          data-state="error"
          role="alert"
        >
          <p>
            {data
              ? "Showing the last loaded details. The update failed."
              : "The details could not load."}
          </p>
          <button type="button" onClick={() => details.refetch()}>
            Retry details
          </button>
        </div>
      ) : data && details.isFetching ? (
        <p
          className="timeline-details-message"
          data-state="refreshing"
          role="status"
        >
          Updating details…
        </p>
      ) : null}

      {data?.kind === "EVENT" && (data.deadlines?.length ?? 0) > 0 ? (
        <section className="timeline-detail-section">
          <h3>Key deadlines</h3>
          <ul className="timeline-deadline-list">
            {data.deadlines.map((deadline) => (
              <li key={deadline.id}>
                <strong>{deadline.label}</strong>
                <span>
                  {formatScheduleDate(
                    deadline.startsAt,
                    deadline.precision,
                    timeZone,
                  )}{" "}
                  –{" "}
                  {formatScheduleDate(
                    deadline.endsAt,
                    deadline.precision,
                    timeZone,
                  )}
                </span>
                {deadline.note ? <small>{deadline.note}</small> : null}
                {deadline.sourceUrl ? (
                  <a
                    className="timeline-source-link"
                    href={deadline.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Official notice
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data?.kind === "EVENT" ? (
        <section className="timeline-detail-section">
          <h3>Rewards</h3>
          <EventRewardSummary
            sources={data.rewardSources}
            preferences={rewardPreferences}
            profile={profile}
            catalogue={catalogue}
          />
          {data.rewardSources.length > 0 ? (
            <ul>
              {data.rewardSources.map((source) => {
                const sourceContext = {
                  eventName: entry.name,
                  sourceType: source.type,
                };
                const sourceLabel = englishRewardLabel(
                  source.name,
                  sourceContext,
                );
                return (
                  <li key={source.id}>
                    <span>{sourceLabel}</span>
                    <small>{formatType(source.type)}</small>
                    {hasJapaneseRewardText(source.name) &&
                    sourceLabel !== source.name ? (
                      <details>
                        <summary>Japanese source name</summary>
                        {source.name}
                      </details>
                    ) : null}
                    {source.rewards.length > 0 ? (
                      <ul className="timeline-reward-list">
                        {source.rewards.map((reward) => {
                          const inclusion = resolveRewardInclusion(
                            reward,
                            rewardPreferences,
                            profile,
                            catalogue,
                          );
                          return (
                            <li
                              key={reward.id}
                              data-needs-decision={
                                !inclusion.inclusionResolved
                                  ? "true"
                                  : undefined
                              }
                            >
                              <span>
                                <span className="timeline-resource-amount">
                                  {reward.amount.toLocaleString("en")}
                                </span>{" "}
                                {incomeResourceLabels[reward.itemType]}
                              </span>
                              <small>
                                {inclusion.included
                                  ? "Included"
                                  : !inclusion.inclusionResolved
                                    ? "Needs choice"
                                    : "Excluded"}
                                {reward.reviewStatus === "NEEDS_REVIEW"
                                  ? " · Needs re-review"
                                  : reward.reviewedAt
                                    ? ""
                                    : " · Unreviewed"}
                              </small>
                              {!inclusion.inclusionResolved ? (
                                <small className="timeline-reward-decision-status">
                                  Needs your choice. Excluded by default.
                                </small>
                              ) : null}
                              {inclusion.inclusionReason ? (
                                <small>{inclusion.inclusionReason}</small>
                              ) : null}
                              {reward.eligibility ? (
                                <small>
                                  {englishRewardLabel(
                                    reward.eligibility,
                                    sourceContext,
                                  )}
                                </small>
                              ) : null}
                              {!reward.expectedAt ? (
                                <small>
                                  No forecast date is available yet.
                                </small>
                              ) : null}
                              {reward.nature === "CONDITIONAL" ? (
                                <RewardInclusionControls
                                  rewardId={reward.id}
                                  label={`${sourceLabel}: ${reward.amount} ${incomeResourceLabels[reward.itemType]}`}
                                  override={
                                    rewardPreferences.includedByRewardId[
                                      reward.id
                                    ]
                                  }
                                  onSetRewardInclusion={onSetRewardInclusion}
                                />
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Reward data is not available for this event.</p>
          )}
        </section>
      ) : null}

      {data && data.relatedEntries.length > 0 ? (
        <section className="timeline-detail-section">
          <h3>Related schedule</h3>
          {openingRelated ? <p role="status">Loading the timeline…</p> : null}
          {relatedError ? (
            <p role="alert">
              This entry could not open in the timeline. Try again.
            </p>
          ) : null}
          <ul>
            {data.relatedEntries.map((related) => (
              <li key={related.key} className="timeline-related-entry">
                <button
                  type="button"
                  className="timeline-related-entry-button"
                  disabled={
                    !onSelectRelated ||
                    openingRelated ||
                    related.key === entry.key
                  }
                  aria-current={related.key === entry.key ? "true" : undefined}
                  onClick={() => void selectRelated(related)}
                >
                  <span>{related.name}</span>
                  <small>
                    {formatScheduleDate(
                      related.startsAt,
                      related.startsAtPrecision,
                      timeZone,
                    )}{" "}
                    · {formatType(related.category)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <details className="timeline-sources">
        <summary>Sources</summary>
        <div className="timeline-sources-content">
          <dl className="timeline-detail-facts">
            <div>
              <dt>Region</dt>
              <dd>
                {(data?.sourceRegion ?? entry.sourceRegion) === "JP" ||
                (data?.sourceRegion ?? entry.sourceRegion) === "JP_PROJECTED"
                  ? "Japan"
                  : (data?.sourceRegion ?? entry.sourceRegion) === "NA"
                    ? "Global / NA"
                    : (data?.sourceRegion ?? entry.sourceRegion)}
              </dd>
            </div>
          </dl>
          {data?.kind === "EVENT" && data.globalSourceUrl ? (
            <a
              className="timeline-source-link"
              href={data.globalSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Global source
            </a>
          ) : null}
          {data?.sourceUrl ? (
            <a
              className="timeline-source-link"
              href={data.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              View source
            </a>
          ) : null}
        </div>
      </details>
    </>
  );

  return (
    <TimelinePanel aria-labelledby="timeline-details-heading">
      {content}
    </TimelinePanel>
  );
}
