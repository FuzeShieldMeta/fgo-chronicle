"use client";

import { memo, type CSSProperties } from "react";

import {
  cellKey,
  incomeResourceLabels,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  forecastResourceTypes,
  type ForecastBalances,
  type ForecastResourceType,
} from "~/app/timeline/_lib/player-forecast";
import { StartingBalanceInput } from "./timeline-pull-forecast";
import { timelineLayout } from "~/app/timeline/_lib/timeline-layout-config";
import { englishRewardLabel } from "~/app/timeline/_lib/reward-labels";
import {
  formatCalendarDay,
  formatInt,
} from "~/app/timeline/_lib/schedule-date";
import {
  PersonalChangeMarkers,
  personalChangeDescription,
} from "./personal-change-markers";
import type { PersonalChangeMarker } from "../_lib/planner-change-markers";

const compactAmount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 0,
});

function displayAmount(value: number) {
  return Math.abs(value) >= 10_000
    ? compactAmount.format(value)
    : String(value);
}

const shortTooltipUnit: Record<ForecastResourceType, string> = {
  SAINT_QUARTZ: "SQ",
  SUMMON_TICKET: "tickets",
  SAINT_QUARTZ_FRAGMENT: "fragments",
  HOLY_GRAIL: "Grails",
  CRYSTALLIZED_LORE: "Lores",
};

function signedAmount(value: number, compact = false) {
  const normalised = Object.is(value, -0) ? 0 : value;
  const amount = compact
    ? displayAmount(Math.abs(normalised))
    : String(Math.abs(normalised));
  if (normalised > 0) return `+${amount}`;
  if (normalised < 0) return `−${amount}`;
  return "0";
}

export const TimelineIncomeLedger = memo(function TimelineIncomeLedger({
  days,
  startIndex = 0,
  cells,
  selectedKey,
  markers,
  resources = forecastResourceTypes,
  startingBalances,
  onSaveStartingBalance,
  onSelect,
}: {
  days: string[];
  startIndex?: number;
  cells: Map<string, IncomeLedgerCell>;
  selectedKey: string | null;
  markers?: Map<string, PersonalChangeMarker>;
  resources?: readonly ForecastResourceType[];
  startingBalances?: ForecastBalances;
  onSaveStartingBalance?: (type: ForecastResourceType, amount: number) => void;
  onSelect: (cell: IncomeLedgerCell) => void;
}) {
  return (
    <section
      className="timeline-category timeline-income-ledger"
      data-category="INCOME_SOURCE"
      aria-label="Resource changes by resource and date"
    >
      {resources.map((itemType) => (
        <div
          key={itemType}
          className="timeline-income-row"
          data-resource={itemType}
          aria-label={incomeResourceLabels[itemType]}
        >
          {startingBalances ? (
            <StartingBalanceInput
              label={incomeResourceLabels[itemType]}
              amount={startingBalances[itemType]}
              onSave={
                onSaveStartingBalance
                  ? (amount) => onSaveStartingBalance(itemType, amount)
                  : undefined
              }
            />
          ) : null}
          {days.map((day, dayIndex) => {
            const cell = cells.get(cellKey(day, itemType));
            if (!cell) return null;
            const unresolvedAmount = cell.contributions.reduce(
              (total, contribution) =>
                total +
                (contribution.inclusionResolved ? 0 : contribution.amount),
              0,
            );
            const decisionDescription = cell.hasUnresolvedConditional
              ? ` ${unresolvedAmount} ${incomeResourceLabels[itemType]} needs your choice and is not included in the balance.`
              : "";
            const decisionTooltip = cell.hasUnresolvedConditional
              ? `${formatInt(unresolvedAmount)} ${shortTooltipUnit[itemType]} pending choice (excluded)`
              : "";
            const marker = markers?.get(cell.key);
            const sources = cell.contributions.slice(0, 3).map(
              (contribution) =>
                `${englishRewardLabel(contribution.rewardSource.name, {
                  eventName: contribution.rewardSource.event?.name,
                  sourceType: contribution.rewardSource.type,
                })}: ${signedAmount(contribution.amount)}${contribution.included ? "" : " (excluded)"}`,
            );
            const remainingSources = cell.contributions.length - sources.length;
            if (remainingSources > 0) sources.push(`+${remainingSources} more`);
            if (cell.sessionDelta) {
              sources.push(`Saved summons: ${signedAmount(cell.sessionDelta)}`);
            }
            const changeDescription = marker
              ? ` ${personalChangeDescription(marker)}. See Saved plans for saved choices.`
              : "";
            const changeTooltip = marker
              ? personalChangeDescription(marker)
              : "";
            const summaryLine =
              cell.closingBalance !== null
                ? `Change: **${signedAmount(cell.delta)}** · Closing: **${formatInt(cell.closingBalance)}**`
                : `Change: **${signedAmount(cell.delta)}**`;

            const style = {
              left: (dayIndex + startIndex) * timelineLayout.dayWidth,
              width: timelineLayout.dayWidth,
            } as CSSProperties;

            return (
              <button
                key={cell.key}
                type="button"
                className="timeline-income-cell"
                data-direction={
                  cell.delta > 0 ? "GAIN" : cell.delta < 0 ? "SPEND" : "NEUTRAL"
                }
                data-selected={selectedKey === cell.key ? "true" : "false"}
                data-needs-decision={
                  cell.hasUnresolvedConditional ? "true" : undefined
                }
                style={style}
                aria-label={`${incomeResourceLabels[itemType]} ${signedAmount(cell.delta)} on ${cell.day}${cell.closingBalance === null ? ". Add starting balances to calculate a closing balance." : `. Closing balance ${cell.closingBalance}.`}${decisionDescription}${changeDescription}`}
                data-timeline-tooltip={[
                  `${incomeResourceLabels[itemType]} · ${formatCalendarDay(cell.day)}`,
                  summaryLine,
                  ...sources,
                  decisionTooltip,
                  changeTooltip,
                ]
                  .filter(Boolean)
                  .join("\n")}
                aria-pressed={selectedKey === cell.key}
                onClick={() => onSelect(cell)}
              >
                <span className="timeline-income-personal-marker">
                  <PersonalChangeMarkers marker={marker} />
                </span>
                {cell.hasUnresolvedConditional ? (
                  <span
                    className="timeline-income-decision-marker"
                    aria-hidden="true"
                  >
                    {displayAmount(unresolvedAmount)}?
                  </span>
                ) : null}
                <strong>{signedAmount(cell.delta, true)}</strong>
                <small>
                  {cell.closingBalance === null
                    ? "—"
                    : displayAmount(cell.closingBalance)}
                </small>
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
});
