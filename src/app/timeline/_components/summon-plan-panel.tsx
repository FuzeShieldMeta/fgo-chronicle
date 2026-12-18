"use client";

import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";

import type { ForecastBalances } from "~/app/timeline/_lib/player-forecast";
import {
  formatCalendarDay,
  type ScheduleAvailabilityState,
} from "../_lib/schedule-date";
import { ResourceIcon } from "./resource-label";
import { SummonBalanceRows } from "./summon-balance-rows";
import {
  allocatePresetPulls,
  automaticFragmentConversion,
  calculateAvailablePulls,
  calculateSummonCost,
  fragmentsPerQuartz,
  paidSummonsPerMulti,
  quartzPerMulti,
  quartzPerSingle,
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  createSummonSession,
  updateSummonSession,
  type SummonSession,
} from "~/app/timeline/_lib/summon-session";

export type SummonPlanSpending = {
  multis: number;
  quartzSingles: number;
  tickets: number;
  fragmentsConverted: number;
  startingBonusCount: number;
  autoConvertFragments?: boolean;
};

export type SummonPlanTarget = {
  servantId: number | null;
  name: string;
  startingNp: number;
  rate: number;
  rateKind: "SOURCED" | "STANDARD_PRESET" | "CUSTOM";
  rateEvidenceUrl: string | null;
  guaranteedEligible: boolean;
  startingGuaranteedCount: number;
};

export type SummonPlanBanner = {
  id: string;
  name: string;
  lineupKey: string;
  familyId?: string | null;
  campaignKey?: string | null;
};

const multiPresets = [1, 3, 5, 10, 20, 30] as const;
const baseOddsPresets = [
  { label: "50% (~87)", targetPulls: 87 },
  { label: "75% (~173)", targetPulls: 173 },
] as const;
const pullBudgets = [
  { label: "Quartz only", useFragments: false, useTickets: false },
  { label: "Quartz + fragments", useFragments: true, useTickets: false },
  {
    label: "Quartz + fragments + tickets",
    useFragments: true,
    useTickets: true,
  },
] as const;

function summonBreakdown(multis: number, singles: number) {
  return `(${multis.toLocaleString("en-NZ")} ${multis === 1 ? "multi" : "multis"} + ${singles.toLocaleString("en-NZ")} ${singles === 1 ? "single" : "singles"})`;
}

type SpendInputField =
  "multis" | "quartzSingles" | "fragmentsConverted" | "tickets";

const blockedIntegerKeys = new Set([".", ",", "-", "+", "e", "E"]);

function blockNonIntegerKey(event: KeyboardEvent<HTMLInputElement>) {
  if (blockedIntegerKeys.has(event.key)) {
    event.preventDefault();
  }
}

function parseWholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const truncated = Math.trunc(parsed);
  return Number.isSafeInteger(truncated) ? truncated : null;
}

export function SummonPlanPanel({
  day,
  dayCountdown = null,
  banner,
  target,
  balances,
  spending,
  onSpendingChange,
  onSave,
  earliestAffordableDay,
  editingSession = null,
  onNewPlan,
  availabilityError = null,
  loadingDetails = false,
  autoConvertFragments = true,
  originalCostIncluded = true,
  onShowOdds,
}: {
  day: string;
  dayCountdown?: { label: string; state: ScheduleAvailabilityState } | null;
  banner: SummonPlanBanner | null;
  target: SummonPlanTarget | null;
  balances: ForecastBalances;
  spending: SummonPlanSpending;
  onSpendingChange: (spending: SummonPlanSpending) => void;
  onSave: (session: SummonSession) => void;
  earliestAffordableDay?: string | null;
  editingSession?: SummonSession | null;
  onNewPlan?: () => void;
  availabilityError?: string | null;
  loadingDetails?: boolean;
  autoConvertFragments?: boolean;
  originalCostIncluded?: boolean;
  onShowOdds?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [blankFields, setBlankFields] = useState<
    Partial<Record<SpendInputField, boolean>>
  >({});

  function fieldValue(field: SpendInputField): number | "" {
    if (blankFields[field] && spending[field] === 0) return "";
    return spending[field];
  }

  function updateSpendField(field: SpendInputField, raw: string) {
    setError(null);
    if (raw === "") {
      setBlankFields((current) => ({ ...current, [field]: true }));
      onSpendingChange({ ...spending, [field]: 0 });
      return;
    }
    const parsed = parseWholeNumber(raw);
    if (parsed === null) return;
    setBlankFields((current) =>
      current[field] ? { ...current, [field]: false } : current,
    );
    onSpendingChange({ ...spending, [field]: parsed });
  }

  function clearBlankField(field: SpendInputField) {
    setBlankFields((current) =>
      current[field] ? { ...current, [field]: false } : current,
    );
  }

  const hasInvalidFragmentMultiple =
    spending.fragmentsConverted % fragmentsPerQuartz !== 0;
  const previewBalances = useMemo(() => {
    if (!editingSession || !originalCostIncluded) return balances;
    const originalCost = calculateSummonCost({
      ...editingSession.spending,
      startingBonusCount: editingSession.startingBonusCount,
    });
    return {
      ...balances,
      SAINT_QUARTZ:
        balances.SAINT_QUARTZ +
        originalCost.quartzSpent -
        originalCost.quartzFromFragments,
      SUMMON_TICKET: balances.SUMMON_TICKET + originalCost.ticketsSpent,
      SAINT_QUARTZ_FRAGMENT:
        balances.SAINT_QUARTZ_FRAGMENT + originalCost.fragmentsConverted,
    };
  }, [balances, editingSession, originalCostIncluded]);
  const { startingBonusCount } = spending;
  const availablePulls = useMemo(() => {
    try {
      return pullBudgets.map(({ label, useFragments, useTickets }) => ({
        label,
        ...calculateAvailablePulls({
          quartz: previewBalances.SAINT_QUARTZ,
          fragments:
            useFragments && autoConvertFragments
              ? previewBalances.SAINT_QUARTZ_FRAGMENT
              : 0,
          tickets: useTickets ? previewBalances.SUMMON_TICKET : 0,
          startingBonusCount,
        }),
      }));
    } catch {
      return null;
    }
  }, [autoConvertFragments, previewBalances, startingBonusCount]);
  const cost = useMemo(() => {
    try {
      return calculateSummonCost({
        ...spending,
        fragmentsConverted: spending.fragmentsConverted,
        startingBonusCount: spending.startingBonusCount,
      });
    } catch {
      return null;
    }
  }, [spending]);

  const remaining = cost
    ? {
        quartz:
          previewBalances.SAINT_QUARTZ +
          cost.quartzFromFragments -
          cost.quartzSpent,
        tickets: previewBalances.SUMMON_TICKET - cost.ticketsSpent,
        fragments:
          previewBalances.SAINT_QUARTZ_FRAGMENT - cost.fragmentsConverted,
      }
    : null;
  const shortfallFragments =
    cost && remaining && remaining.quartz < 0
      ? automaticFragmentConversion({
          quartzCost: cost.quartzSpent,
          quartzAvailable:
            previewBalances.SAINT_QUARTZ + cost.quartzFromFragments,
          fragmentsAvailable: Math.max(0, remaining.fragments),
        })
      : 0;
  const paidSingles = spending.quartzSingles + spending.tickets;
  const singleBonuses = Math.floor(
    (paidSingles + spending.startingBonusCount) / paidSummonsPerMulti,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (availabilityError || loadingDetails) return;
    if (!banner || !target) {
      setError("Select a summoning campaign and target Servant.");
      return;
    }

    if (hasInvalidFragmentMultiple) {
      setError("Convert Saint Quartz Fragments in groups of seven.");
      return;
    }

    try {
      const draft = {
        day,
        status: editingSession?.status ?? "PLANNED",
        banner,
        target: {
          servantId: target.servantId,
          name: target.name,
          startingNp: target.startingNp,
          rate: target.rate,
          rateKind: target.rateKind,
          rateEvidenceUrl: target.rateEvidenceUrl,
          guaranteedEligible: target.guaranteedEligible,
        },
        startingGuaranteedCount: target.startingGuaranteedCount,
        startingBonusCount: spending.startingBonusCount,
        spending: {
          multis: spending.multis,
          quartzSingles: spending.quartzSingles,
          tickets: spending.tickets,
          fragmentsConverted: spending.fragmentsConverted,
        },
        result: editingSession?.result ?? null,
      } satisfies Parameters<typeof createSummonSession>[0];
      const session = editingSession
        ? updateSummonSession([editingSession], editingSession.id, draft)[0]!
        : createSummonSession(draft);
      onSave(session);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Check the entered values.",
      );
    }
  }

  return (
    <form className="summon-plan-panel" onSubmit={submit} noValidate>
      <section
        className="summon-cost-summary summon-pull-budget"
        aria-labelledby="summon-pull-budget-heading"
      >
        <h3
          id="summon-pull-budget-heading"
          className="summon-pull-budget-heading"
        >
          <span>
            Pulls available on{" "}
            <time dateTime={day}>{formatCalendarDay(day)}</time>
          </span>
          {dayCountdown ? (
            <span
              className="timeline-availability-chip"
              data-state={dayCountdown.state}
            >
              {dayCountdown.label}
            </span>
          ) : null}
        </h3>
        {availablePulls ? (
          (() => {
            const [quartzOnly, withFragments, withAll] = availablePulls;
            if (!quartzOnly || !withFragments || !withAll) return null;
            const fragGain = withFragments.total - quartzOnly.total;
            const ticketGain = withAll.total - withFragments.total;
            const parts = [
              `${withAll.multis.toLocaleString("en-NZ")}m + ${withAll.singles.toLocaleString("en-NZ")}s`,
              `${quartzOnly.total.toLocaleString("en-NZ")} from SQ`,
            ];
            if (fragGain > 0) {
              parts.push(`+${fragGain.toLocaleString("en-NZ")} from fragments`);
            }
            if (ticketGain > 0) {
              parts.push(`+${ticketGain.toLocaleString("en-NZ")} from tickets`);
            }
            return (
              <div className="summon-pull-budget-headline">
                <strong>
                  {withAll.total.toLocaleString("en-NZ")}{" "}
                  {withAll.total === 1 ? "pull" : "pulls"}
                </strong>
                <small className="summon-pull-breakdown">
                  {parts.join(" · ")}
                </small>
              </div>
            );
          })()
        ) : (
          <p className="summon-helper-text">Pull totals unavailable.</p>
        )}
      </section>
      <h3 className="summon-section-title">Resource plan</h3>

      <div
        className="summon-quick-add"
        role="group"
        aria-labelledby="summon-quick-add-heading"
      >
        <h4 id="summon-quick-add-heading">Quick add</h4>
        <div className="summon-preset-actions summon-quick-add-grid">
          {(
            [
              {
                key: "multi",
                resource: "SAINT_QUARTZ" as const,
                beforeValue: previewBalances.SAINT_QUARTZ,
                afterValue: remaining?.quartz ?? previewBalances.SAINT_QUARTZ,
                primary: `+${quartzPerMulti} SQ`,
                secondary: "multi",
                onAdd: () =>
                  onSpendingChange({
                    ...spending,
                    multis: spending.multis + 1,
                  }),
              },
              {
                key: "single",
                resource: "SAINT_QUARTZ" as const,
                beforeValue: previewBalances.SAINT_QUARTZ,
                afterValue: remaining?.quartz ?? previewBalances.SAINT_QUARTZ,
                primary: `+${quartzPerSingle} SQ`,
                secondary: "single",
                onAdd: () =>
                  onSpendingChange({
                    ...spending,
                    quartzSingles: spending.quartzSingles + 1,
                  }),
              },
              {
                key: "fragments",
                resource: "SAINT_QUARTZ_FRAGMENT" as const,
                beforeValue: previewBalances.SAINT_QUARTZ_FRAGMENT,
                afterValue:
                  remaining?.fragments ?? previewBalances.SAINT_QUARTZ_FRAGMENT,
                primary: `+${fragmentsPerQuartz} fragments`,
                secondary: "+1 SQ",
                onAdd: () => {
                  const base =
                    Math.floor(
                      Math.max(0, spending.fragmentsConverted) /
                        fragmentsPerQuartz,
                    ) * fragmentsPerQuartz;
                  onSpendingChange({
                    ...spending,
                    fragmentsConverted: base + fragmentsPerQuartz,
                  });
                },
              },
              {
                key: "ticket",
                resource: "SUMMON_TICKET" as const,
                beforeValue: previewBalances.SUMMON_TICKET,
                afterValue: remaining?.tickets ?? previewBalances.SUMMON_TICKET,
                primary: "+1",
                secondary: "ticket",
                onAdd: () =>
                  onSpendingChange({
                    ...spending,
                    tickets: spending.tickets + 1,
                  }),
              },
            ] as const
          ).map(
            ({
              key,
              resource,
              beforeValue,
              afterValue,
              primary,
              secondary,
              onAdd,
            }) => (
              <div key={key} className="summon-quick-add-item">
                <span
                  className="summon-quick-balance"
                  data-resource={resource}
                  data-shortfall={afterValue < 0 ? "true" : undefined}
                >
                  <ResourceIcon resource={resource} />
                  <span>
                    {beforeValue.toLocaleString("en-NZ")} →{" "}
                    {afterValue.toLocaleString("en-NZ")}
                  </span>
                </span>
                <button type="button" onClick={onAdd}>
                  <span>{primary}</span> <small>{secondary}</small>
                </button>
              </div>
            ),
          )}
        </div>
      </div>

      <div className="summon-field-grid summon-spend-fields">
        <label className="summon-field">
          <span className="summon-field-resource" data-resource="SAINT_QUARTZ">
            <ResourceIcon resource="SAINT_QUARTZ" />
            Multis
          </span>
          <input
            type="number"
            min="0"
            max="180"
            step="1"
            inputMode="numeric"
            value={fieldValue("multis")}
            onKeyDown={blockNonIntegerKey}
            onBlur={() => clearBlankField("multis")}
            onChange={(event) => updateSpendField("multis", event.target.value)}
          />
        </label>
        <label className="summon-field">
          <span className="summon-field-resource" data-resource="SAINT_QUARTZ">
            <ResourceIcon resource="SAINT_QUARTZ" />
            SQ singles
          </span>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={fieldValue("quartzSingles")}
            onKeyDown={blockNonIntegerKey}
            onBlur={() => clearBlankField("quartzSingles")}
            onChange={(event) =>
              updateSpendField("quartzSingles", event.target.value)
            }
          />
          {singleBonuses > 0 ? <small>+{singleBonuses} bonus</small> : null}
        </label>
        <label className="summon-field">
          <span
            className="summon-field-resource"
            data-resource="SAINT_QUARTZ_FRAGMENT"
          >
            <ResourceIcon resource="SAINT_QUARTZ_FRAGMENT" />
            Fragments
          </span>
          <input
            type="number"
            min="0"
            step={fragmentsPerQuartz}
            inputMode="numeric"
            value={fieldValue("fragmentsConverted")}
            onKeyDown={blockNonIntegerKey}
            onBlur={() => clearBlankField("fragmentsConverted")}
            onChange={(event) =>
              updateSpendField("fragmentsConverted", event.target.value)
            }
          />
          {spending.fragmentsConverted > 0 ? (
            <small>
              {!hasInvalidFragmentMultiple
                ? `+${(spending.fragmentsConverted / fragmentsPerQuartz).toLocaleString("en-NZ")} SQ`
                : `Multiples of ${fragmentsPerQuartz}`}
            </small>
          ) : null}
        </label>
        <label className="summon-field">
          <span className="summon-field-resource" data-resource="SUMMON_TICKET">
            <ResourceIcon resource="SUMMON_TICKET" />
            Tickets
          </span>
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={fieldValue("tickets")}
            onKeyDown={blockNonIntegerKey}
            onBlur={() => clearBlankField("tickets")}
            onChange={(event) =>
              updateSpendField("tickets", event.target.value)
            }
          />
        </label>
      </div>

      {shortfallFragments > 0 ? (
        <button
          type="button"
          className="timeline-tonal-button summon-convert-shortfall"
          onClick={() =>
            onSpendingChange({
              ...spending,
              fragmentsConverted:
                spending.fragmentsConverted + shortfallFragments,
            })
          }
        >
          Convert {shortfallFragments.toLocaleString("en-NZ")} fragments → +
          {(shortfallFragments / fragmentsPerQuartz).toLocaleString("en-NZ")} SQ
          to cover shortfall
        </button>
      ) : null}

      <div
        className="summon-quick-add"
        role="group"
        aria-labelledby="summon-odds-presets-heading"
      >
        <h4 id="summon-odds-presets-heading">Solo SSR (0.8%) odds presets</h4>
        <div className="summon-preset-actions">
          {[
            ...baseOddsPresets,
            (() => {
              const remainingPityPulls = Math.max(
                0,
                summonPityThreshold - (target?.startingGuaranteedCount ?? 0),
              );
              return {
                label: `Pity (${remainingPityPulls})`,
                targetPulls: remainingPityPulls,
              };
            })(),
          ].map(({ label, targetPulls }) => {
            const allocation = allocatePresetPulls({
              targetPulls,
              availableTickets: previewBalances.SUMMON_TICKET,
              startingBonusCount: spending.startingBonusCount,
            });
            return (
              <button
                key={label}
                type="button"
                aria-pressed={
                  spending.multis === allocation.multis &&
                  spending.quartzSingles === allocation.quartzSingles &&
                  spending.tickets === allocation.tickets
                }
                onClick={() =>
                  onSpendingChange({
                    ...spending,
                    multis: allocation.multis,
                    quartzSingles: allocation.quartzSingles,
                    tickets: allocation.tickets,
                    fragmentsConverted: 0,
                  })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <details className="summon-multi-presets">
        <summary>Multi presets</summary>
        <div className="summon-preset-actions">
          {multiPresets.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={spending.multis === value}
              onClick={() => onSpendingChange({ ...spending, multis: value })}
            >
              {value}
            </button>
          ))}
        </div>
      </details>

      {cost && remaining ? (
        <section
          className="summon-cost-summary summon-plan-summary"
          aria-labelledby="summon-plan-summary-heading"
          aria-live="polite"
        >
          <h3 id="summon-plan-summary-heading">Plan summary</h3>
          <dl>
            <div>
              <dt>
                Summons{" "}
                <small className="summon-pull-breakdown">
                  {summonBreakdown(spending.multis, paidSingles)}
                </small>
              </dt>
              <dd>
                <strong>{cost.totalResults.toLocaleString("en-NZ")}</strong>
              </dd>
            </div>
            {cost.fragmentsConverted > 0 ? (
              <div>
                <dt>Converted</dt>
                <dd>
                  {cost.fragmentsConverted.toLocaleString("en-NZ")} fragments →{" "}
                  {cost.quartzFromFragments.toLocaleString("en-NZ")} SQ
                </dd>
              </div>
            ) : null}
          </dl>
          {(!target || target.guaranteedEligible) && onShowOdds ? (
            <p className="summon-inline-odds">
              <span>
                {(() => {
                  const startingNp = target?.startingNp ?? 0;
                  const nextNp = Math.min(6, startingNp + 1);
                  const reachesPity =
                    cost.totalResults +
                      (target?.startingGuaranteedCount ?? 0) >=
                    summonPityThreshold;
                  if (reachesPity) {
                    return startingNp > 0
                      ? `100% · Pity (NP${nextNp})`
                      : "100% · Pity";
                  }
                  return `~${(standardSsrOdds(cost.totalResults, target?.rate) * 100).toFixed(1)}% for NP${nextNp} SSR`;
                })()}
              </span>
              <button type="button" onClick={onShowOdds}>
                Full NP1–NP6 odds
              </button>
            </p>
          ) : null}
          <div className="summon-balance-summary">
            <h4>Balances</h4>
            <SummonBalanceRows
              before={previewBalances}
              after={{
                SAINT_QUARTZ: remaining.quartz,
                SUMMON_TICKET: remaining.tickets,
                SAINT_QUARTZ_FRAGMENT: remaining.fragments,
              }}
              cost={cost}
            />
          </div>
          {remaining.quartz < 0 ||
          remaining.tickets < 0 ||
          remaining.fragments < 0 ? (
            <div className="summon-affordability-note">
              <p role="alert">
                <strong>Over budget.</strong> You can still save this plan.
              </p>
              {earliestAffordableDay === null ? (
                <p>It is not affordable within the current forecast.</p>
              ) : earliestAffordableDay && earliestAffordableDay !== day ? (
                <p>
                  Earliest affordable date:{" "}
                  {formatCalendarDay(earliestAffordableDay)}.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <p className="timeline-form-error" role="alert">
          {hasInvalidFragmentMultiple
            ? "Convert Saint Quartz Fragments in groups of seven."
            : "Check the summon and fragment counts."}
        </p>
      )}

      {(availabilityError ?? error) ? (
        <p className="timeline-form-error" role="alert">
          {availabilityError ?? error}
        </p>
      ) : null}

      <div className="timeline-form-actions summon-plan-actions">
        <button
          type="submit"
          disabled={Boolean(availabilityError) || loadingDetails}
        >
          {editingSession ? "Update plan" : "Save plan"}
        </button>
        {editingSession && onNewPlan ? (
          <button
            type="button"
            className="timeline-tonal-button"
            onClick={onNewPlan}
          >
            New plan
          </button>
        ) : null}
      </div>
    </form>
  );
}
