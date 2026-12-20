"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";

import type {
  ForecastBalances,
  ForecastResourceType,
} from "~/app/timeline/_lib/player-forecast";
import { formatCalendarDay } from "../_lib/schedule-date";
import { standardSoloSsrRate } from "../_lib/summon-rate";
import { ResourceIcon } from "./resource-label";
import { ShortfallWarningIcon, SummonBalanceRows } from "./summon-balance-rows";
import {
  allocatePresetPulls,
  automaticFragmentConversion,
  calculateAvailablePulls,
  calculateRemainingPulls,
  calculateSummonCost,
  fragmentsPerQuartz,
  paidSummonsPerMulti,
  pullsForTargetProbability,
  quartzPerMulti,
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

const quickMultiPresets = [3, 5, 10, 15, 20] as const;

const pullBudgets = [
  { label: "Quartz only", useFragments: false, useTickets: false },
  { label: "Quartz + fragments", useFragments: true, useTickets: false },
  {
    label: "Quartz + fragments + tickets",
    useFragments: true,
    useTickets: true,
  },
] as const;

function formatPlanBreakdown({
  multis,
  quartzSingles,
  tickets,
  singleBonuses,
}: {
  multis: number;
  quartzSingles: number;
  tickets: number;
  singleBonuses: number;
}) {
  const parts: string[] = [];
  if (multis > 0) {
    parts.push(
      `${multis.toLocaleString("en-NZ")} ${multis === 1 ? "multi" : "multis"}`,
    );
  }
  if (quartzSingles > 0) {
    parts.push(
      `${quartzSingles.toLocaleString("en-NZ")} ${quartzSingles === 1 ? "SQ single" : "SQ singles"}`,
    );
  }
  if (tickets > 0) {
    parts.push(
      `${tickets.toLocaleString("en-NZ")} ${tickets === 1 ? "ticket" : "tickets"}`,
    );
  }
  if (singleBonuses > 0) {
    parts.push(`+${singleBonuses.toLocaleString("en-NZ")} bonus`);
  }
  return parts.length > 0 ? `(${parts.join(" · ")})` : "(0 summons)";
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
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function formatRatePercent(rate: number): string {
  const pct = rate * 100;
  if (Number.isInteger(pct)) return `${pct}%`;
  return `${Number(pct.toFixed(2))}%`;
}

function SpendStepper({
  id,
  label,
  resource,
  before,
  after,
  subHint,
  subHintTone,
  value,
  inputValue,
  step = 1,
  highlighted = false,
  overBudget = false,
  onStep,
  onInputChange,
  onInputBlur,
}: {
  id: string;
  label: string;
  resource: ForecastResourceType;
  before: number;
  after: number;
  subHint?: string | null;
  subHintTone?: "error" | "positive";
  value: number;
  inputValue: number | "";
  step?: number;
  highlighted?: boolean;
  overBudget?: boolean;
  onStep: (direction: -1 | 1) => void;
  onInputChange: (raw: string) => void;
  onInputBlur: () => void;
}) {
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  const holdTimeoutRef = useRef<number | null>(null);
  const repeatTimeoutRef = useRef<number | null>(null);
  const holdDirectionRef = useRef<-1 | 1 | null>(null);
  const didRepeatRef = useRef(false);

  const stopHold = useCallback(() => {
    holdDirectionRef.current = null;
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (repeatTimeoutRef.current !== null) {
      window.clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => stopHold, [stopHold]);

  useEffect(() => {
    if (value <= 0 && holdDirectionRef.current === -1) {
      stopHold();
    }
  }, [stopHold, value]);

  function startHold(direction: -1 | 1) {
    stopHold();
    holdDirectionRef.current = direction;
    didRepeatRef.current = false;
    holdTimeoutRef.current = window.setTimeout(() => {
      didRepeatRef.current = true;
      let delay = 135;
      const tick = () => {
        stepRef.current(direction);
        delay = Math.max(55, Math.round(delay * 0.88));
        repeatTimeoutRef.current = window.setTimeout(tick, delay);
      };
      tick();
    }, 350);
  }

  function handleStepClick(direction: -1 | 1) {
    if (didRepeatRef.current) {
      didRepeatRef.current = false;
      return;
    }
    onStep(direction);
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    if (parseWholeNumber(pasted) === null) {
      event.preventDefault();
    }
  }

  const changed = after !== before;
  const shortfall = after < 0;

  return (
    <div
      className="summon-stepper-field"
      data-highlighted={highlighted ? "true" : undefined}
      data-over-budget={overBudget ? "true" : undefined}
    >
      <div className="summon-stepper-header" data-resource={resource}>
        <label htmlFor={id} className="summon-stepper-resource-label">
          <ResourceIcon resource={resource} />
          <span>{label}</span>
        </label>
        <span
          key={`${before}:${after}`}
          className="summon-stepper-balance summon-value-tick"
          data-changed={changed ? "true" : undefined}
        >
          <span className="sr-only">Before: </span>
          {before.toLocaleString("en-NZ")}
          <span aria-hidden="true">→</span>
          <span className="sr-only"> to After: </span>
          <span
            className="summon-balance-after"
            data-changed={changed ? "true" : undefined}
            data-shortfall={shortfall ? "true" : undefined}
          >
            {shortfall ? <ShortfallWarningIcon /> : null}
            {after.toLocaleString("en-NZ")}
          </span>
        </span>
      </div>
      <div className="summon-stepper-control">
        <button
          type="button"
          className="summon-stepper-btn"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= 0}
          onPointerDown={() => {
            if (value > 0) startHold(-1);
          }}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onClick={() => handleStepClick(-1)}
        >
          <span aria-hidden="true">−</span>
        </button>
        <input
          id={id}
          type="number"
          min="0"
          step={step}
          inputMode="numeric"
          value={inputValue}
          onKeyDown={blockNonIntegerKey}
          onPaste={handlePaste}
          onFocus={(event) => {
            try {
              event.currentTarget.select();
            } catch {
              // Ignore browsers that disallow selection on number inputs.
            }
          }}
          onBlur={onInputBlur}
          onChange={(event) => onInputChange(event.target.value)}
        />
        <button
          type="button"
          className="summon-stepper-btn"
          aria-label={`Increase ${label.toLowerCase()}`}
          onPointerDown={() => startHold(1)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onClick={() => handleStepClick(1)}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      <div className="summon-stepper-subslot">
        {subHint ? (
          <small className="summon-stepper-subhint" data-tone={subHintTone}>
            {subHint}
          </small>
        ) : null}
      </div>
    </div>
  );
}

export function SummonPlanPanel({
  day,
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
  onMoveToDay,
  formId = "summon-plan-form",
  externalFooter = false,
  highlightApplied = false,
  summaryRef,
}: {
  day: string;
  banner: SummonPlanBanner | null;
  target: SummonPlanTarget | null;
  balances: ForecastBalances;
  spending: SummonPlanSpending;
  onSpendingChange: (spending: SummonPlanSpending) => void;
  onSave: (session: SummonSession) => boolean | void;
  earliestAffordableDay?: string | null;
  editingSession?: SummonSession | null;
  onNewPlan?: () => void;
  availabilityError?: string | null;
  loadingDetails?: boolean;
  autoConvertFragments?: boolean;
  originalCostIncluded?: boolean;
  onShowOdds?: () => void;
  onMoveToDay?: (nextDay: string) => void;
  formId?: string;
  externalFooter?: boolean;
  highlightApplied?: boolean;
  summaryRef?: RefObject<HTMLElement | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [blankFields, setBlankFields] = useState<
    Partial<Record<SpendInputField, boolean>>
  >({});
  const [flashedFields, setFlashedFields] = useState<
    Partial<Record<SpendInputField, boolean>>
  >({});

  useEffect(() => {
    if (Object.keys(flashedFields).length === 0) return;
    const timeout = window.setTimeout(() => setFlashedFields({}), 280);
    return () => window.clearTimeout(timeout);
  }, [flashedFields]);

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

  function stepField(field: SpendInputField, direction: -1 | 1) {
    setError(null);
    setBlankFields((current) =>
      current[field] ? { ...current, [field]: false } : current,
    );
    const currentVal = spending[field];
    if (field === "fragmentsConverted") {
      const nextVal =
        direction === 1
          ? (Math.floor(Math.max(0, currentVal) / fragmentsPerQuartz) + 1) *
            fragmentsPerQuartz
          : Math.max(
              0,
              (Math.ceil(Math.max(0, currentVal) / fragmentsPerQuartz) - 1) *
                fragmentsPerQuartz,
            );
      onSpendingChange({ ...spending, fragmentsConverted: nextVal });
      return;
    }
    const nextVal = Math.max(0, currentVal + direction);
    onSpendingChange({ ...spending, [field]: nextVal });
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

  const remaining = useMemo(
    () =>
      cost
        ? {
            quartz:
              previewBalances.SAINT_QUARTZ +
              cost.quartzFromFragments -
              cost.quartzSpent,
            tickets: previewBalances.SUMMON_TICKET - cost.ticketsSpent,
            fragments:
              previewBalances.SAINT_QUARTZ_FRAGMENT - cost.fragmentsConverted,
          }
        : null,
    [
      cost,
      previewBalances.SAINT_QUARTZ,
      previewBalances.SAINT_QUARTZ_FRAGMENT,
      previewBalances.SUMMON_TICKET,
    ],
  );
  const isOverBudget = Boolean(
    remaining &&
    (remaining.quartz < 0 || remaining.tickets < 0 || remaining.fragments < 0),
  );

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

  const activeRate = target?.rate ?? standardSoloSsrRate;
  const isNonStandardRate = Math.abs(activeRate - standardSoloSsrRate) > 1e-6;
  const guaranteedEligible = target?.guaranteedEligible ?? true;
  const remainingPityPulls = Math.max(
    0,
    summonPityThreshold - (target?.startingGuaranteedCount ?? 0),
  );
  const oddsPresets = useMemo(() => {
    const cap = guaranteedEligible ? remainingPityPulls : null;
    const fifty = pullsForTargetProbability({
      probability: 0.5,
      rate: activeRate,
      guaranteedAt: cap,
    });
    const seventyFive = pullsForTargetProbability({
      probability: 0.75,
      rate: activeRate,
      guaranteedAt: cap,
    });
    const items: Array<{ label: string; targetPulls: number }> = [
      { label: `50% (~${fifty})`, targetPulls: fifty },
      { label: `75% (~${seventyFive})`, targetPulls: seventyFive },
    ];
    if (guaranteedEligible) {
      items.push({
        label: `Pity (${remainingPityPulls})`,
        targetPulls: remainingPityPulls,
      });
    } else {
      const ninety = pullsForTargetProbability({
        probability: 0.9,
        rate: activeRate,
        guaranteedAt: null,
      });
      items.push({ label: `90% (~${ninety})`, targetPulls: ninety });
    }
    return items;
  }, [activeRate, guaranteedEligible, remainingPityPulls]);

  const maxAffordableMultis = useMemo(() => {
    const convertedSq = Math.floor(
      Math.max(0, spending.fragmentsConverted) / fragmentsPerQuartz,
    );
    const availableSq = Math.max(0, previewBalances.SAINT_QUARTZ + convertedSq);
    return Math.floor(availableSq / quartzPerMulti);
  }, [previewBalances.SAINT_QUARTZ, spending.fragmentsConverted]);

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
      const savedOk = onSave(session);
      if (savedOk === false) {
        setError("Could not save to browser storage.");
        return;
      }
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Check the entered values.",
      );
    }
  }

  const sqAfter = remaining?.quartz ?? previewBalances.SAINT_QUARTZ;
  const sqShortfall = sqAfter < 0;
  const totalAvailablePulls = availablePulls?.[2]?.total ?? null;
  const pullsRemaining = useMemo(() => {
    if (totalAvailablePulls === null || !cost || !remaining) return null;
    return calculateRemainingPulls({
      availablePulls: totalAvailablePulls,
      plannedPulls: cost.totalResults,
      after: remaining,
      autoConvertFragments,
    });
  }, [autoConvertFragments, cost, remaining, totalAvailablePulls]);

  return (
    <form
      id={formId}
      className="summon-plan-panel"
      onSubmit={submit}
      noValidate
    >
      {/* Consolidated Plan summary + always-visible Balances card (above steppers) */}
      <section
        ref={summaryRef}
        className="summon-cost-summary summon-plan-summary summon-unified-summary"
        aria-labelledby="summon-plan-summary-heading"
        data-over-budget={isOverBudget ? "true" : undefined}
      >
        <h3 id="summon-plan-summary-heading" className="sr-only">
          Plan summary
        </h3>
        {cost && remaining ? (
          <>
            <div className="summon-summary-hero-row">
              <div className="summon-summary-pulls-group">
                <strong
                  key={cost.totalResults}
                  className="summon-summary-hero-pulls summon-value-tick"
                >
                  {cost.totalResults.toLocaleString("en-NZ")}{" "}
                  {cost.totalResults === 1 ? "pull" : "pulls"}
                </strong>
                <span className="summon-summary-breakdown">
                  {formatPlanBreakdown({
                    multis: spending.multis,
                    quartzSingles: spending.quartzSingles,
                    tickets: spending.tickets,
                    singleBonuses,
                  })}
                </span>
              </div>
              <div className="summon-summary-odds-group">
                <span
                  key={`${cost.totalResults}:${activeRate}`}
                  className="summon-summary-odds-value summon-value-tick"
                >
                  {(() => {
                    const startingNp = target?.startingNp ?? 0;
                    const nextNp = Math.min(6, startingNp + 1);
                    const reachesPity =
                      guaranteedEligible &&
                      cost.totalResults +
                        (target?.startingGuaranteedCount ?? 0) >=
                        summonPityThreshold;
                    if (reachesPity) {
                      return startingNp > 0
                        ? `100% · Pity (NP${nextNp})`
                        : "100% · Pity";
                    }
                    const odds = standardSsrOdds(
                      cost.totalResults,
                      activeRate,
                      guaranteedEligible
                        ? summonPityThreshold
                        : Number.POSITIVE_INFINITY,
                    );
                    return `~${(odds * 100).toFixed(1)}% NP${nextNp}`;
                  })()}
                </span>
                {onShowOdds ? (
                  <button
                    type="button"
                    className="summon-odds-link-btn"
                    onClick={onShowOdds}
                  >
                    Odds <span aria-hidden="true">→</span>
                  </button>
                ) : null}
              </div>
            </div>

            {availablePulls ? (
              (() => {
                const withAll = availablePulls[2];
                if (!withAll) return null;
                return (
                  <div className="summon-summary-available-row">
                    <span className="summon-summary-available-text">
                      <strong>
                        Available: {withAll.total.toLocaleString("en-NZ")}{" "}
                        {withAll.total === 1 ? "pull" : "pulls"}
                      </strong>
                    </span>
                    {pullsRemaining !== null ? (
                      <span
                        className="summon-summary-remaining"
                        data-shortfall={
                          pullsRemaining < 0 || isOverBudget
                            ? "true"
                            : undefined
                        }
                      >
                        {pullsRemaining < 0 ? (
                          <>
                            <ShortfallWarningIcon />
                            Short by{" "}
                            {Math.abs(pullsRemaining).toLocaleString("en-NZ")}
                          </>
                        ) : isOverBudget ? (
                          <>
                            <ShortfallWarningIcon />
                            {pullsRemaining.toLocaleString("en-NZ")} net left
                          </>
                        ) : (
                          `${pullsRemaining.toLocaleString("en-NZ")} left`
                        )}
                      </span>
                    ) : null}
                  </div>
                );
              })()
            ) : (
              <p className="summon-helper-text">Pull totals unavailable.</p>
            )}

            <div className="summon-balance-summary summon-top-balances">
              <h4 className="summon-balances-heading">Balances</h4>
              <SummonBalanceRows
                before={previewBalances}
                after={{
                  SAINT_QUARTZ: remaining.quartz,
                  SUMMON_TICKET: remaining.tickets,
                  SAINT_QUARTZ_FRAGMENT: remaining.fragments,
                }}
                cost={cost}
                includeSrLabels
              />
            </div>
          </>
        ) : (
          <p className="timeline-form-error" role="alert">
            {hasInvalidFragmentMultiple
              ? "Convert Saint Quartz Fragments in groups of seven."
              : "Check the summon and fragment counts."}
          </p>
        )}

        {isOverBudget ? (
          <div className="summon-affordability-note">
            <p role="alert">
              <strong>Over budget.</strong> You can still save this plan.
            </p>
            {earliestAffordableDay === null ? (
              <p>It is not affordable within the current forecast.</p>
            ) : earliestAffordableDay && earliestAffordableDay !== day ? (
              <div className="summon-affordability-row">
                <p>
                  Earliest affordable date:{" "}
                  {formatCalendarDay(earliestAffordableDay)}.
                </p>
                {editingSession && onMoveToDay ? (
                  <button
                    type="button"
                    className="summon-secondary-btn summon-move-affordable-btn"
                    onClick={() => onMoveToDay(earliestAffordableDay)}
                  >
                    Move to {formatCalendarDay(earliestAffordableDay)}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <h3 className="summon-section-title">Resource plan</h3>

      {/* Colour-coded 2×2 stepper grid with right-aligned live before → after balances */}
      <div className="summon-stepper-grid">
        <SpendStepper
          id="summon-spend-multis"
          label="Multis"
          resource="SAINT_QUARTZ"
          before={previewBalances.SAINT_QUARTZ}
          after={sqAfter}
          value={spending.multis}
          inputValue={fieldValue("multis")}
          highlighted={Boolean(highlightApplied || flashedFields.multis)}
          overBudget={sqShortfall && spending.multis > 0}
          onStep={(dir) => stepField("multis", dir)}
          onInputChange={(raw) => updateSpendField("multis", raw)}
          onInputBlur={() => clearBlankField("multis")}
        />
        <SpendStepper
          id="summon-spend-singles"
          label="SQ singles"
          resource="SAINT_QUARTZ"
          before={previewBalances.SAINT_QUARTZ}
          after={sqAfter}
          subHint={
            singleBonuses > 0 &&
            spending.quartzSingles > 0 &&
            spending.tickets === 0
              ? `+${singleBonuses} bonus`
              : null
          }
          value={spending.quartzSingles}
          inputValue={fieldValue("quartzSingles")}
          highlighted={Boolean(highlightApplied || flashedFields.quartzSingles)}
          overBudget={sqShortfall && spending.quartzSingles > 0}
          onStep={(dir) => stepField("quartzSingles", dir)}
          onInputChange={(raw) => updateSpendField("quartzSingles", raw)}
          onInputBlur={() => clearBlankField("quartzSingles")}
        />
        <SpendStepper
          id="summon-spend-fragments"
          label="Fragments"
          resource="SAINT_QUARTZ_FRAGMENT"
          before={previewBalances.SAINT_QUARTZ_FRAGMENT}
          after={remaining?.fragments ?? previewBalances.SAINT_QUARTZ_FRAGMENT}
          subHint={
            hasInvalidFragmentMultiple
              ? `Multiples of ${fragmentsPerQuartz}`
              : spending.fragmentsConverted > 0
                ? `+${(spending.fragmentsConverted / fragmentsPerQuartz).toLocaleString("en-NZ")} SQ`
                : null
          }
          subHintTone={
            hasInvalidFragmentMultiple
              ? "error"
              : spending.fragmentsConverted > 0
                ? "positive"
                : undefined
          }
          value={spending.fragmentsConverted}
          inputValue={fieldValue("fragmentsConverted")}
          step={fragmentsPerQuartz}
          highlighted={Boolean(flashedFields.fragmentsConverted)}
          overBudget={
            (remaining ? remaining.fragments < 0 : false) ||
            hasInvalidFragmentMultiple
          }
          onStep={(dir) => stepField("fragmentsConverted", dir)}
          onInputChange={(raw) => updateSpendField("fragmentsConverted", raw)}
          onInputBlur={() => clearBlankField("fragmentsConverted")}
        />
        <SpendStepper
          id="summon-spend-tickets"
          label="Tickets"
          resource="SUMMON_TICKET"
          before={previewBalances.SUMMON_TICKET}
          after={remaining?.tickets ?? previewBalances.SUMMON_TICKET}
          subHint={
            singleBonuses > 0 &&
            spending.tickets > 0 &&
            spending.quartzSingles === 0
              ? `+${singleBonuses} bonus`
              : null
          }
          value={spending.tickets}
          inputValue={fieldValue("tickets")}
          highlighted={Boolean(
            highlightApplied || (flashedFields.tickets ?? false),
          )}
          overBudget={Boolean(remaining && remaining.tickets < 0)}
          onStep={(dir) => stepField("tickets", dir)}
          onInputChange={(raw) => updateSpendField("tickets", raw)}
          onInputBlur={() => clearBlankField("tickets")}
        />
      </div>

      {shortfallFragments > 0
        ? (() => {
            const convertedSq = shortfallFragments / fragmentsPerQuartz;
            const sqDeficit = remaining
              ? Math.abs(Math.min(0, remaining.quartz))
              : 0;
            const coversAll = convertedSq >= sqDeficit;
            return (
              <button
                type="button"
                className="summon-secondary-btn summon-convert-shortfall"
                onClick={() => {
                  setFlashedFields({ fragmentsConverted: true });
                  onSpendingChange({
                    ...spending,
                    fragmentsConverted:
                      spending.fragmentsConverted + shortfallFragments,
                  });
                }}
              >
                {coversAll
                  ? `Convert ${shortfallFragments.toLocaleString("en-NZ")} fragments → +${convertedSq.toLocaleString("en-NZ")} SQ to cover shortfall`
                  : `Convert ${shortfallFragments.toLocaleString("en-NZ")} fragments (+${convertedSq.toLocaleString("en-NZ")} SQ)`}
              </button>
            );
          })()
        : null}

      <div
        className="summon-quick-add"
        role="group"
        aria-labelledby="summon-odds-presets-heading"
      >
        <div className="summon-odds-presets-header">
          <h4 id="summon-odds-presets-heading">Target odds</h4>
          {isNonStandardRate ? (
            <span className="summon-readonly-tag">
              {formatRatePercent(activeRate)}
            </span>
          ) : null}
        </div>
        <div className="summon-preset-actions">
          {oddsPresets.map(({ label, targetPulls }) => {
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
                onClick={() => {
                  setFlashedFields({
                    multis: allocation.multis !== spending.multis,
                    quartzSingles:
                      allocation.quartzSingles !== spending.quartzSingles,
                    tickets: allocation.tickets !== spending.tickets,
                  });
                  onSpendingChange({
                    ...spending,
                    multis: allocation.multis,
                    quartzSingles: allocation.quartzSingles,
                    tickets: allocation.tickets,
                  });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="summon-quick-multis"
        role="group"
        aria-labelledby="summon-quick-multis-heading"
      >
        <h4 id="summon-quick-multis-heading">Quick multis</h4>
        <div className="summon-quick-multis-grid">
          {quickMultiPresets.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={`Set ${value} multis`}
              aria-pressed={
                spending.multis === value &&
                spending.quartzSingles === 0 &&
                spending.tickets === 0
              }
              onClick={() => {
                setFlashedFields({ multis: true });
                onSpendingChange({
                  ...spending,
                  multis: value,
                  quartzSingles: 0,
                  tickets: 0,
                });
              }}
            >
              {value}
            </button>
          ))}
          <button
            type="button"
            aria-label={`Set maximum affordable multis (${maxAffordableMultis})`}
            aria-pressed={
              maxAffordableMultis > 0 &&
              spending.multis === maxAffordableMultis &&
              spending.quartzSingles === 0 &&
              spending.tickets === 0
            }
            disabled={maxAffordableMultis <= 0}
            onClick={() => {
              setFlashedFields({ multis: true });
              onSpendingChange({
                ...spending,
                multis: maxAffordableMultis,
                quartzSingles: 0,
                tickets: 0,
              });
            }}
          >
            Max
          </button>
        </div>
      </div>

      {(availabilityError ?? error) ? (
        <p className="timeline-form-error" role="alert">
          {availabilityError ?? error}
        </p>
      ) : null}

      {!externalFooter ? (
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
              className="summon-secondary-btn"
              onClick={onNewPlan}
            >
              New plan
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
