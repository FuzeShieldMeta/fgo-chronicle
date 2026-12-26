"use client";

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import type { PersonalChangeMarker } from "../_lib/planner-change-markers";
import { personalChangeKind } from "./personal-change-markers";
import {
  standardSsrOdds,
  summonPityThreshold,
  type forecastPullBudget,
  calculateSummonCost,
} from "../_lib/summon-cost";
import type { ForecastResourceType } from "../_lib/player-forecast";
import { ResourceLabel } from "./resource-label";
import {
  cellKey,
  type IncomeLedgerCell,
  type summonSessionBalances,
} from "../_lib/income-ledger";

export type SummonSessionBalance =
  ReturnType<typeof summonSessionBalances> extends Map<string, infer Value>
    ? Value
    : never;
import type { SummonSession } from "../_lib/summon-session";
import {
  formatCalendarDay,
  formatInt,
  formatSummonResourceAmounts,
} from "../_lib/schedule-date";

export const pullForecastHelp =
  "m = multis (11 summons each), s = singles. Includes 10+1 bonus summons when spent on one banner, plus SQ fragments if auto-conversion is on.";

export type PullBudget = ReturnType<typeof forecastPullBudget>;
export type PullDisplay = "hybrid" | "total" | "multis";

export function pitySummary(total: number) {
  const count = Math.floor(total / summonPityThreshold);
  const remainder = total % summonPityThreshold;
  const tier = Math.min(5, count);
  const basePercent =
    count >= 1
      ? 100
      : Math.min(100, Math.round((total / summonPityThreshold) * 100));
  const overflowPercent =
    count >= 5
      ? 0
      : count >= 1
        ? Math.round((remainder / summonPityThreshold) * 100)
        : 0;
  const label = count >= 2 ? `Pity ×${count}` : count === 1 ? "Pity" : null;
  return { count, basePercent, overflowPercent, label, tier };
}

export function pullBreakdown(budget: PullBudget) {
  const pity = pitySummary(budget.total);
  if (pity.label) return `${budget.multis}m · ${pity.label}`;
  return budget.singles
    ? `${budget.multis}m+${budget.singles}s`
    : `${budget.multis}m`;
}

export function pullBreakdownLong(budget: PullBudget) {
  const pity = pitySummary(budget.total);
  const multis = `${budget.multis} ${budget.multis === 1 ? "multi" : "multis"}`;
  if (pity.label) return `${multis} · ${pity.label}`;
  if (!budget.singles) return multis;
  const singles = `${budget.singles} ${budget.singles === 1 ? "single" : "singles"}`;
  return `${multis} + ${singles}`;
}

export function pullForecastLabel(budget: PullBudget) {
  const odds = (standardSsrOdds(budget.total) * 100).toFixed(1);
  const count = formatInt(budget.total);
  const unit = budget.total === 1 ? "pull" : "pulls";
  const probability =
    budget.total >= summonPityThreshold ? "100%" : `~${odds}%`;
  return `${count} ${unit} · ${pullBreakdownLong(budget)} · ${probability} NP1 SSR`;
}

export function pullForecastTemporalLabel(
  budget: PullBudget,
  activeNow: boolean,
) {
  const count = formatInt(budget.total);
  const unit = budget.total === 1 ? "pull" : "pulls";
  const timing = activeNow ? "available now" : "by then";
  const pity = pitySummary(budget.total);
  if (pity.label) {
    const pityText = pity.count >= 2 ? `${pity.label} ready` : "Pity ready";
    return `${count} ${unit} ${timing} (${budget.multis}m · ${pityText})`;
  }
  const odds = Math.round(standardSsrOdds(budget.total) * 100);
  return `${count} ${unit} ${timing} (${pullBreakdown(budget)} · ~${odds}% NP1 SSR)`;
}

export function PullEstimateFormatted({ text }: { text: string }) {
  const match =
    /^([\d,]+\s+pulls?)(\s+(?:by then|available now)\s+\()([^·]+?)( · )([^)]+)(\))$/.exec(
      text,
    );
  if (!match) return <>{text}</>;
  const [, count, middle, breakdown, sep, highlight, close] = match;
  return (
    <>
      <strong>{count}</strong>
      {middle}
      {breakdown}
      {sep}
      <strong>{highlight}</strong>
      {close}
    </>
  );
}

function pullForecastTooltipLine(budget: PullBudget) {
  const odds = (standardSsrOdds(budget.total) * 100).toFixed(1);
  const count = formatInt(budget.total);
  const unit = budget.total === 1 ? "pull" : "pulls";
  const probability =
    budget.total >= summonPityThreshold ? "100%" : `~${odds}%`;
  const pity = pitySummary(budget.total);
  const multis = `${budget.multis} ${budget.multis === 1 ? "multi" : "multis"}`;
  const breakdown = pity.label
    ? `${multis} · **${pity.label}**`
    : budget.singles
      ? `${multis} + ${budget.singles} ${budget.singles === 1 ? "single" : "singles"}`
      : multis;
  return `**${count} ${unit}** · ${breakdown} · **${probability} NP1 SSR**`;
}

function PullCount({
  budget,
  display,
}: {
  budget: PullBudget;
  display: PullDisplay;
}) {
  const pity = pitySummary(budget.total);
  if (display === "multis")
    return (
      <strong className="timeline-pull-multis">{pullBreakdown(budget)}</strong>
    );
  return (
    <>
      <strong>{formatInt(budget.total)}</strong>
      {display === "hybrid" ? (
        <small>
          {pity.label ? (
            <>
              <span>{budget.multis}m</span>
              <span aria-hidden="true"> · </span>
              <span>{pity.label}</span>
            </>
          ) : (
            pullBreakdown(budget)
          )}
        </small>
      ) : null}
    </>
  );
}

function formatPlanShortfallLine(
  plans: readonly SummonSession[],
  sessionBalances?: ReadonlyMap<string, SummonSessionBalance>,
  shortfallIds?: ReadonlySet<string>,
) {
  const shortfallPlans = plans.filter(({ id }) => shortfallIds?.has(id));
  if (shortfallPlans.length === 0) return null;
  let quartz = 0;
  let tickets = 0;
  let fragments = 0;
  for (const plan of shortfallPlans) {
    const balance = sessionBalances?.get(plan.id);
    if (!balance) continue;
    if (balance.after.SAINT_QUARTZ < 0) {
      quartz = Math.max(quartz, Math.abs(balance.after.SAINT_QUARTZ));
    }
    if (balance.after.SUMMON_TICKET < 0) {
      tickets = Math.max(tickets, Math.abs(balance.after.SUMMON_TICKET));
    }
    if (balance.after.SAINT_QUARTZ_FRAGMENT < 0) {
      fragments = Math.max(
        fragments,
        Math.abs(balance.after.SAINT_QUARTZ_FRAGMENT),
      );
    }
  }
  const summary = formatSummonResourceAmounts({ quartz, tickets, fragments });
  return summary ? `**Shortfall: ${summary}**` : "**Resource shortfall**";
}

function buildSavedPlanPinTooltip(
  day: string,
  plans: readonly SummonSession[],
  sessionBalances?: ReadonlyMap<string, SummonSessionBalance>,
  shortfallIds?: ReadonlySet<string>,
  formatServantName: (name: string) => string = (name) => name,
) {
  let totalPulls = 0;
  let quartz = 0;
  let tickets = 0;
  let fragments = 0;
  for (const plan of plans) {
    const cost = calculateSummonCost({
      ...plan.spending,
      startingBonusCount: plan.startingBonusCount,
    });
    totalPulls += cost.totalResults;
    quartz += cost.quartzSpent;
    tickets += cost.ticketsSpent;
    fragments += cost.fragmentsConverted;
  }

  const lines: string[] = [];
  if (plans.length === 1) {
    const plan = plans[0]!;
    const displayName = formatServantName(plan.target.name);
    lines.push(displayName);
    if (
      plan.banner.name &&
      plan.banner.name !== plan.target.name &&
      plan.banner.name !== displayName
    ) {
      lines.push(plan.banner.name);
    }
  } else {
    const names = plans
      .slice(0, 2)
      .map((plan) => formatServantName(plan.target.name));
    const extra = plans.length - names.length;
    lines.push(
      `${plans.length} saved plans: ${names.join(", ")}${extra > 0 ? ` +${extra} more` : ""}`,
    );
  }
  lines.push(formatCalendarDay(day));
  const spend =
    formatSummonResourceAmounts({ quartz, tickets, fragments }) || "0 SQ";
  lines.push(
    `**${formatInt(totalPulls)} ${totalPulls === 1 ? "pull" : "pulls"}** · ${spend}`,
  );
  const shortfallLine = formatPlanShortfallLine(
    plans,
    sessionBalances,
    shortfallIds,
  );
  if (shortfallLine) lines.push(shortfallLine);
  return lines.join("\n");
}

type DailyResourceSnapshot = {
  quartz: number;
  tickets: number;
  fragments: number;
};

function buildDailyClosingSnapshots(
  days: readonly string[],
  incomeCells?: ReadonlyMap<string, IncomeLedgerCell>,
  startingBalances?: Readonly<Record<string, number>>,
): Map<string, DailyResourceSnapshot> {
  const snapshots = new Map<string, DailyResourceSnapshot>();
  if (days.length === 0) {
    return snapshots;
  }
  let lastQuartz: number | null = startingBalances?.SAINT_QUARTZ ?? null;
  let lastTickets: number | null = startingBalances?.SUMMON_TICKET ?? null;
  let lastFragments: number | null =
    startingBalances?.SAINT_QUARTZ_FRAGMENT ?? null;

  if (incomeCells && incomeCells.size > 0) {
    const firstDay = days[0]!;
    let latestBeforeQuartzDay = "";
    let latestBeforeTicketsDay = "";
    let latestBeforeFragmentsDay = "";
    for (const cell of incomeCells.values()) {
      if (cell.closingBalance === null || cell.day >= firstDay) continue;
      if (
        cell.itemType === "SAINT_QUARTZ" &&
        cell.day >= latestBeforeQuartzDay
      ) {
        latestBeforeQuartzDay = cell.day;
        lastQuartz = cell.closingBalance;
      } else if (
        cell.itemType === "SUMMON_TICKET" &&
        cell.day >= latestBeforeTicketsDay
      ) {
        latestBeforeTicketsDay = cell.day;
        lastTickets = cell.closingBalance;
      } else if (
        cell.itemType === "SAINT_QUARTZ_FRAGMENT" &&
        cell.day >= latestBeforeFragmentsDay
      ) {
        latestBeforeFragmentsDay = cell.day;
        lastFragments = cell.closingBalance;
      }
    }
  }

  for (const day of days) {
    const sqCell = incomeCells?.get(cellKey(day, "SAINT_QUARTZ"));
    const ticketCell = incomeCells?.get(cellKey(day, "SUMMON_TICKET"));
    const fragmentCell = incomeCells?.get(
      cellKey(day, "SAINT_QUARTZ_FRAGMENT"),
    );
    if (sqCell?.closingBalance !== null && sqCell?.closingBalance !== undefined)
      lastQuartz = sqCell.closingBalance;
    if (
      ticketCell?.closingBalance !== null &&
      ticketCell?.closingBalance !== undefined
    )
      lastTickets = ticketCell.closingBalance;
    if (
      fragmentCell?.closingBalance !== null &&
      fragmentCell?.closingBalance !== undefined
    )
      lastFragments = fragmentCell.closingBalance;
    if (lastQuartz !== null && lastTickets !== null) {
      snapshots.set(day, {
        quartz: lastQuartz,
        tickets: lastTickets,
        fragments: lastFragments ?? 0,
      });
    }
  }
  return snapshots;
}

function pullForecastTooltipLines(
  day: string,
  budget: PullBudget | undefined,
  fallbackLabel: string,
  belowReserve: boolean,
  dailySnapshot?: DailyResourceSnapshot,
  autoConvertFragments = true,
) {
  const lines = [formatCalendarDay(day)];
  if (!budget) {
    lines.push(fallbackLabel);
    return lines.join("\n");
  }
  lines.push(pullForecastTooltipLine(budget));
  if (dailySnapshot) {
    lines.push(
      formatSummonResourceAmounts({
        quartz: dailySnapshot.quartz,
        tickets: dailySnapshot.tickets,
        fragments:
          autoConvertFragments && dailySnapshot.fragments > 0
            ? dailySnapshot.fragments
            : 0,
        alwaysIncludeSqAndTickets: true,
      }),
    );
    const deficitParts: string[] = [];
    if (dailySnapshot.quartz < 0) {
      deficitParts.push(`−${formatInt(Math.abs(dailySnapshot.quartz))} SQ`);
    }
    if (dailySnapshot.tickets < 0) {
      const absTickets = Math.abs(dailySnapshot.tickets);
      deficitParts.push(
        `−${formatInt(absTickets)} ${absTickets === 1 ? "ticket" : "tickets"}`,
      );
    }
    if (dailySnapshot.fragments < 0) {
      const absFragments = Math.abs(dailySnapshot.fragments);
      deficitParts.push(
        `−${formatInt(absFragments)} ${absFragments === 1 ? "fragment" : "fragments"}`,
      );
    }
    if (deficitParts.length > 0) {
      lines.push(`**Shortfall:** ${deficitParts.join(" · ")}`);
    }
  }
  if (budget.total < summonPityThreshold) {
    const toPity = summonPityThreshold - budget.total;
    lines.push(
      `${formatInt(toPity)} ${toPity === 1 ? "pull" : "pulls"} to pity`,
    );
  }
  if (belowReserve) {
    lines.push("**Below pull reserve**");
  }
  return lines.join("\n");
}

export const TimelinePullForecast = memo(function TimelinePullForecast({
  days,
  startIndex = 0,
  display = "hybrid",
  budgets,
  start,
  selectedDay,
  onSelect,
  sessionsByDay,
  sessionBalances,
  incomeCells,
  startingBalances,
  autoConvertFragments = true,
  dayMarkers,
  shortfallIds,
  reserveWarningDays,
  onOpenPlan,
}: {
  days: readonly string[];
  startIndex?: number;
  display?: PullDisplay;
  budgets: ReadonlyMap<string, PullBudget>;
  start: PullBudget;
  selectedDay: string | null;
  onSelect: (day: string) => void;
  sessionsByDay?: ReadonlyMap<string, SummonSession[]>;
  sessionBalances?: ReadonlyMap<string, SummonSessionBalance>;
  incomeCells?: ReadonlyMap<string, IncomeLedgerCell>;
  startingBalances?: Readonly<Record<string, number>>;
  autoConvertFragments?: boolean;
  dayMarkers?: ReadonlyMap<string, PersonalChangeMarker>;
  shortfallIds?: ReadonlySet<string>;
  reserveWarningDays?: ReadonlySet<string>;
  onOpenPlan?: (session: SummonSession) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const dailySnapshots = useMemo(
    () => buildDailyClosingSnapshots(days, incomeCells, startingBalances),
    [days, incomeCells, startingBalances],
  );
  return (
    <div className="timeline-pull-track">
      <div
        className="timeline-start-cell timeline-start-pulls"
        aria-label={`Starting balance: ${pullForecastLabel(start)}`}
      >
        <PullCount budget={start} display={display} />
      </div>
      {days.map((day, index) => {
        const budget = budgets.get(day);
        const pity = budget ? pitySummary(budget.total) : null;
        const ready = pity ? pity.tier >= 1 : false;
        const label = budget
          ? pullForecastLabel(budget)
          : "Pull forecast loading";
        const plans =
          sessionsByDay
            ?.get(day)
            ?.filter(({ status }) => status === "PLANNED") ?? [];
        const shortfall = plans.some(({ id }) => shortfallIds?.has(id));
        const belowReserve = reserveWarningDays?.has(day) ?? false;
        const snapshot = dailySnapshots.get(day);
        const hasDeficit = Boolean(
          snapshot &&
          (snapshot.quartz < 0 ||
            snapshot.tickets < 0 ||
            snapshot.fragments < 0),
        );
        const marker = dayMarkers?.get(day);
        return (
          <div
            key={day}
            className="timeline-pull-slot"
            style={{ gridColumn: startIndex + index + 1 }}
          >
            <button
              type="button"
              id={`timeline-pulls-${day}`}
              className="timeline-pull-cell"
              aria-label={`${formatCalendarDay(day)}. ${label}.${hasDeficit ? " Resource shortfall." : ""}${belowReserve ? " Below pull reserve." : ""} Plan summons.`}
              aria-pressed={selectedDay === day}
              data-timeline-tooltip={pullForecastTooltipLines(
                day,
                budget,
                label,
                belowReserve,
                snapshot,
                autoConvertFragments,
              )}
              data-personal-change={personalChangeKind(marker)}
              data-pity-ready={ready}
              data-pity-tier={pity?.tier ?? 0}
              data-deficit={hasDeficit ? "true" : undefined}
              data-below-reserve={belowReserve}
              onClick={() => onSelect(day)}
            >
              {budget ? (
                <PullCount budget={budget} display={display} />
              ) : (
                <span>—</span>
              )}
              {pity ? (
                <>
                  <span
                    className="timeline-pity-progress"
                    aria-hidden="true"
                    style={{ width: `${pity.basePercent}%` }}
                  />
                  {pity.overflowPercent > 0 ? (
                    <span
                      className="timeline-pity-progress timeline-pity-progress-overflow"
                      aria-hidden="true"
                      style={{ width: `${pity.overflowPercent}%` }}
                    />
                  ) : null}
                </>
              ) : null}
            </button>
            {plans.length > 0 && onOpenPlan ? (
              <button
                type="button"
                className="timeline-plan-pin"
                data-shortfall={shortfall}
                data-timeline-tooltip={buildSavedPlanPinTooltip(
                  day,
                  plans,
                  sessionBalances,
                  shortfallIds,
                  formatServantName,
                )}
                aria-label={`${plans.length} saved ${plans.length === 1 ? "plan" : "plans"} for ${formatCalendarDay(day)}${shortfall ? ". Resource shortfall." : ""}`}
                popoverTarget={
                  plans.length > 1 ? `timeline-plans-${day}` : undefined
                }
                onClick={
                  plans.length === 1 ? () => onOpenPlan(plans[0]!) : undefined
                }
              >
                <span>
                  {shortfall ? "! " : ""}
                  {plans.length === 1
                    ? `−${calculateSummonCost({ ...plans[0]!.spending, startingBonusCount: plans[0]!.startingBonusCount }).totalResults}`
                    : `${plans.length} plans`}
                </span>
              </button>
            ) : null}
            {plans.length > 1 && onOpenPlan ? (
              <div
                popover="auto"
                id={`timeline-plans-${day}`}
                className="timeline-plan-pin-list"
              >
                <strong>{formatCalendarDay(day)}</strong>
                {plans.map((plan) => (
                  <button
                    key={plan.id}
                    type="button"
                    className="timeline-tonal-button"
                    onClick={() => {
                      document
                        .getElementById(`timeline-plans-${day}`)
                        ?.hidePopover();
                      onOpenPlan(plan);
                    }}
                  >
                    {formatServantName(plan.target.name)}
                    {shortfallIds?.has(plan.id) ? " · Shortfall" : ""}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
});

export function ForecastCountInput({
  amount,
  onSave,
  ...attributes
}: Pick<
  ComponentProps<"input">,
  "aria-label" | "aria-describedby" | "aria-invalid" | "name" | "required"
> & {
  amount: number;
  onSave?: (amount: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(onSave);
  latest.current = onSave;
  const saving = useRef<string | null>(null);

  function flush(commitEmptyAsZero = false) {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (saving.current === null) return;
    if (saving.current === "") {
      if (!commitEmptyAsZero) return;
      latest.current?.(0);
      saving.current = null;
      return;
    }
    const next = Number(saving.current);
    if (Number.isSafeInteger(next) && next >= 0) latest.current?.(next);
    saving.current = null;
  }

  useEffect(
    () => () => {
      flush();
    },
    [],
  );

  return (
    <input
      {...attributes}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      disabled={!onSave}
      value={editing ? (draft ?? amount) : amount}
      onFocus={() => setEditing(true)}
      onChange={(event) => {
        const value = event.currentTarget.value.replace(/[\s,]+/g, "");
        if (!/^\d*$/.test(value)) return;
        if (timer.current !== null) clearTimeout(timer.current);
        setDraft(value);
        saving.current = value;
        timer.current = setTimeout(() => flush(false), 275);
      }}
      onBlur={() => {
        flush(true);
        setDraft(null);
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          flush();
          return;
        }
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.currentTarget.blur();
      }}
    />
  );
}

export function StartingBalanceInput({
  label,
  resource,
  amount,
  onSave,
  standalone = false,
}: {
  label: string;
  resource?: ForecastResourceType;
  amount: number;
  onSave?: (amount: number) => void;
  standalone?: boolean;
}) {
  const input = (
    <ForecastCountInput
      aria-label={`Starting ${label}`}
      amount={amount}
      onSave={onSave}
    />
  );
  if (standalone) {
    return (
      <label className="summon-field">
        {resource ? <ResourceLabel resource={resource} compact /> : label}
        {input}
      </label>
    );
  }
  return (
    <div className="timeline-start-cell timeline-start-resource">{input}</div>
  );
}
