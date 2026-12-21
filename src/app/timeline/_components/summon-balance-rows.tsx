import type { ForecastBalances } from "../_lib/player-forecast";
import type { SummonCost } from "../_lib/summon-cost";
import { ResourceLabel } from "./resource-label";

export function ShortfallWarningIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        display: "inline-block",
        flexShrink: 0,
        verticalAlign: "-1px",
      }}
    >
      <path d="M8 2 14.5 13.5H1.5L8 2Z" />
      <path d="M8 6.5v3" />
      <circle cx="8" cy="11.5" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SummonBalanceRows({
  before,
  after,
  cost,
  ariaLabel,
  includeSrLabels = false,
}: {
  before: Pick<
    ForecastBalances,
    "SAINT_QUARTZ" | "SUMMON_TICKET" | "SAINT_QUARTZ_FRAGMENT"
  >;
  after: Pick<
    ForecastBalances,
    "SAINT_QUARTZ" | "SUMMON_TICKET" | "SAINT_QUARTZ_FRAGMENT"
  >;
  cost: Pick<
    SummonCost,
    | "quartzSpent"
    | "quartzFromFragments"
    | "ticketsSpent"
    | "fragmentsConverted"
  >;
  ariaLabel?: string;
  includeSrLabels?: boolean;
}) {
  const rows = [
    {
      resource: "SAINT_QUARTZ" as const,
      beforeValue: before.SAINT_QUARTZ,
      afterValue: after.SAINT_QUARTZ,
      convertedText: cost.quartzFromFragments
        ? `+${cost.quartzFromFragments.toLocaleString("en-NZ")} converted`
        : "",
      spentText: cost.quartzSpent
        ? `−${cost.quartzSpent.toLocaleString("en-NZ")} spent`
        : "",
    },
    {
      resource: "SAINT_QUARTZ_FRAGMENT" as const,
      beforeValue: before.SAINT_QUARTZ_FRAGMENT,
      afterValue: after.SAINT_QUARTZ_FRAGMENT,
      convertedText: "",
      spentText: cost.fragmentsConverted
        ? `−${cost.fragmentsConverted.toLocaleString("en-NZ")} converted`
        : "",
    },
    {
      resource: "SUMMON_TICKET" as const,
      beforeValue: before.SUMMON_TICKET,
      afterValue: after.SUMMON_TICKET,
      convertedText: "",
      spentText: cost.ticketsSpent
        ? `−${cost.ticketsSpent.toLocaleString("en-NZ")} spent`
        : "",
    },
  ];

  return (
    <dl className="timeline-change-balances" aria-label={ariaLabel}>
      {rows.map(
        ({ resource, beforeValue, afterValue, convertedText, spentText }) => (
          <div key={resource} data-resource={resource}>
            <dt>
              <ResourceLabel resource={resource} compact />
            </dt>
            <dd>
              <small className="timeline-change-balance-delta">
                {afterValue < 0 && spentText ? (
                  <>
                    {convertedText ? `${convertedText} · ` : null}
                    <span
                      className="timeline-change-balance-delta-spent"
                      data-shortfall="true"
                    >
                      {spentText}
                    </span>
                  </>
                ) : (
                  [convertedText, spentText].filter(Boolean).join(" · ")
                )}
              </small>
              <span className="timeline-change-balance-before">
                {includeSrLabels ? (
                  <span className="sr-only">Before: </span>
                ) : null}
                {beforeValue.toLocaleString("en-NZ")}
              </span>
              <span
                className="timeline-change-balance-arrow"
                aria-hidden="true"
              >
                →
              </span>
              {includeSrLabels ? <span className="sr-only"> to </span> : null}
              <span
                className="timeline-change-balance-after"
                data-changed={afterValue !== beforeValue ? "true" : undefined}
                data-shortfall={afterValue < 0 ? "true" : undefined}
              >
                {includeSrLabels ? (
                  <span className="sr-only">After: </span>
                ) : null}
                {afterValue < 0 ? <ShortfallWarningIcon /> : null}
                {afterValue.toLocaleString("en-NZ")}
              </span>
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
