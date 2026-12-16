"use client";

import { useMemo } from "react";
import { api } from "~/trpc/react";
import { timelineSchedule } from "../_lib/timeline-layout-config";
import type { IncomeContribution } from "../_lib/income-ledger";
import { unavailablePlannedSessionIds } from "../_lib/banner-campaign";
import type { SummonSession } from "../_lib/summon-session";

export function forecastHistoryRange(
  snapshotDay: string | undefined,
  today: string,
) {
  const from = new Date(`${snapshotDay ?? today}T00:00:00.000Z`);
  const to = new Date(`${today}T23:59:59.999Z`);
  from.setUTCDate(
    from.getUTCDate() - timelineSchedule.queryBoundaryPaddingDays,
  );
  to.setUTCDate(to.getUTCDate() + timelineSchedule.queryBoundaryPaddingDays);
  return { from, to };
}

export function mergeForecastIncome(
  history: readonly IncomeContribution[],
  current: readonly IncomeContribution[],
) {
  return [
    ...new Map(
      [...history, ...current].map((item) => [item.id, item]),
    ).values(),
  ];
}

export function useForecastHistory(
  snapshotDay: string | undefined,
  today: string,
  current: IncomeContribution[],
) {
  const needed = Boolean(snapshotDay && snapshotDay < today);
  const range = useMemo(
    () => forecastHistoryRange(snapshotDay, today),
    [snapshotDay, today],
  );
  // Only public reward data is requested. Planner balances and choices stay local.
  // Reuse the existing bounded endpoint rather than loading past timeline rails.
  const history = api.timeline.income.useQuery(range, {
    enabled: needed,
    staleTime: timelineSchedule.detailsStaleTimeMs,
    refetchOnWindowFocus: false,
  });
  const income = useMemo(
    () => mergeForecastIncome(needed ? (history.data ?? []) : [], current),
    [current, needed, history.data],
  );
  return {
    income,
    ready: !needed || history.data !== undefined,
    failed:
      needed &&
      history.data === undefined &&
      history.isError &&
      !history.isFetching,
    retry: () => void history.refetch(),
  };
}

export function useHistoricalPickupAvailability(
  sessions: readonly SummonSession[],
  snapshotDay: string | undefined,
  scheduleStartDay: string,
  timeZone: string,
) {
  const range = useMemo(() => {
    const days = snapshotDay
      ? sessions
          .filter(
            ({ status, day }) =>
              status === "PLANNED" &&
              day >= snapshotDay &&
              day < scheduleStartDay,
          )
          .map(({ day }) => day)
          .sort()
      : [];
    const fromDay = days[0];
    const throughDay = days.at(-1);
    return fromDay && throughDay ? { fromDay, throughDay } : null;
  }, [sessions, snapshotDay, scheduleStartDay]);
  const history = api.timeline.list.useQuery(
    {
      ...forecastHistoryRange(
        range?.fromDay,
        range?.throughDay ?? scheduleStartDay,
      ),
      categories: ["SUMMONING_CAMPAIGN"],
    },
    {
      enabled: range !== null,
      staleTime: timelineSchedule.detailsStaleTimeMs,
      refetchOnWindowFocus: false,
    },
  );
  const unavailableIds = useMemo(() => {
    if (!range || !history.data) return new Set<string>();
    return unavailablePlannedSessionIds(
      sessions,
      history.data.filter((entry) => entry.kind === "BANNER"),
      { ...range, timeZone },
    );
  }, [range, history.data, sessions, timeZone]);
  return {
    unavailableIds,
    ready: !range || history.data !== undefined,
    failed:
      range !== null &&
      history.data === undefined &&
      history.isError &&
      !history.isFetching,
    retry: () => void history.refetch(),
  };
}
