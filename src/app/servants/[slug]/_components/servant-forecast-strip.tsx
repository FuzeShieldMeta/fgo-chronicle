"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  readSavedBalances,
  type SavedSummonBalances,
} from "~/app/pity-calculator/_lib/saved-balances";
import { formatCalendarDay } from "~/app/timeline/_lib/schedule-date";
import {
  forecastPullBudget,
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";

function formatPullCount(n: number): string {
  return `${n.toLocaleString("en-NZ")} ${n === 1 ? "pull" : "pulls"}`;
}

export function ServantForecastStrip({
  estimatedSq,
  estimatedTickets,
  pulls,
  conciseNextDate,
  rarity,
  pityReachedBannerDate,
  primaryFocusHref,
}: {
  estimatedSq: number;
  estimatedTickets: number;
  pulls: number;
  conciseNextDate: string;
  rarity: number | null | undefined;
  pityReachedBannerDate: string | null;
  primaryFocusHref: string;
}) {
  const [savedBalances, setSavedBalances] =
    useState<SavedSummonBalances | null>(null);

  useEffect(() => {
    try {
      const saved = readSavedBalances(window.localStorage);
      if (saved && (saved.sq > 0 || saved.tickets > 0 || saved.fragments > 0)) {
        setSavedBalances(saved);
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const hasSaved = savedBalances !== null;
  const totalSq = hasSaved ? estimatedSq + savedBalances.sq : estimatedSq;
  const totalTickets = hasSaved
    ? estimatedTickets + savedBalances.tickets
    : estimatedTickets;
  const totalFragments = hasSaved ? savedBalances.fragments : 0;
  const totalPulls = hasSaved
    ? forecastPullBudget(totalSq, totalTickets, totalFragments).total
    : pulls;
  const remaining = Math.max(0, summonPityThreshold - totalPulls);

  const pityCalcParams = new URLSearchParams({
    sq: String(totalSq),
    tickets: String(totalTickets),
  });
  if (totalFragments > 0) {
    pityCalcParams.set("fragments", String(totalFragments));
  }
  const pityCalcHref = `/pity-calculator?${pityCalcParams.toString()}`;

  return (
    <section
      className="servant-forecast-strip"
      aria-label="SQ forecast before next standard banner"
    >
      <p className="servant-forecast-line">
        <span>{hasSaved ? "You'll have " : "You can earn "}</span>
        <strong className="servant-forecast-pulls">
          {formatPullCount(totalPulls)}
        </strong>
        <span> (</span>
        <span className="servant-forecast-resource">
          <Image
            src="/icons/saint-quartz.png"
            alt=""
            width={14}
            height={14}
            className="sheet-resource-icon"
          />
          {totalSq.toLocaleString("en-NZ")} SQ
        </span>
        <span> · </span>
        <span className="servant-forecast-resource">
          <Image
            src="/icons/summon-ticket.png"
            alt=""
            width={14}
            height={14}
            className="sheet-resource-icon"
          />
          {totalTickets.toLocaleString("en-NZ")}{" "}
          {totalTickets === 1 ? "ticket" : "tickets"}
        </span>
        {totalFragments > 0 ? (
          <>
            <span> · </span>
            <span className="servant-forecast-resource">
              <Image
                src="/icons/sq-fragment.png"
                alt=""
                width={14}
                height={14}
                className="sheet-resource-icon"
              />
              {totalFragments.toLocaleString("en-NZ")}{" "}
              {totalFragments === 1 ? "fragment" : "fragments"}
            </span>
          </>
        ) : null}
        <span>) before {conciseNextDate}</span>
        {rarity === 5 && totalPulls > 0 ? (
          <span className="servant-forecast-odds">
            {" · "}
            {remaining === 0
              ? "Guaranteed NP1"
              : `~${(standardSsrOdds(totalPulls) * 100).toFixed(1)}% for NP1`}
          </span>
        ) : null}
        {rarity === 5 ? (
          <>
            {" "}
            <span
              className="servant-pity-badge"
              data-tone={remaining === 0 ? "positive" : "shortfall"}
            >
              {remaining === 0
                ? "Pity reached"
                : `${remaining.toLocaleString("en-NZ")} short of pity`}
            </span>
          </>
        ) : null}
      </p>

      <p className="servant-forecast-sub">
        {hasSaved ? (
          <>
            Includes your saved balances from the planner (baseline income:{" "}
            {formatPullCount(pulls)}).{" "}
          </>
        ) : rarity === 5 && remaining === 0 ? (
          <>Starting from 0, you&apos;re already on track for pity. </>
        ) : rarity === 5 && pityReachedBannerDate ? (
          <>
            Starting from 0, you&apos;ll hit pity by{" "}
            <strong className="servant-pity-milestone">
              {formatCalendarDay(pityReachedBannerDate)}
            </strong>
            . Already have SQ saved?{" "}
          </>
        ) : (
          <>Starting from 0. Already have SQ saved? </>
        )}
        Track your balance in the{" "}
        <Link className="schedule-planner-nudge-link" href={primaryFocusHref}>
          interactive planner
        </Link>
        {rarity === 5 ? (
          <>
            {" "}
            or{" "}
            <Link className="schedule-planner-nudge-link" href={pityCalcHref}>
              check NP1-NP6 odds
            </Link>
          </>
        ) : null}
        .
      </p>
    </section>
  );
}
