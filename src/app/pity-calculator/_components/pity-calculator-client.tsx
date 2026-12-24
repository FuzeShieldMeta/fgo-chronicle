"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";

import { copyTextWithFallback } from "~/app/_lib/clipboard";
import { getFeaturedScheduleYear } from "~/app/_lib/site";
import {
  forecastPullBudget,
  formatMultiSingleBreakdown,
  remainingQuartzForTargetPulls,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  calculateSummonProbabilities,
  formatSummonProbability,
  npTargets,
} from "~/app/timeline/_lib/summon-probability";
import {
  standardSoloSsrRate,
  standardSummonRates,
} from "~/app/timeline/_lib/summon-rate";
import { readSavedBalances } from "../_lib/saved-balances";

const RATE_PRESETS = [
  {
    id: "ssr-solo",
    label: "★5 Rate-Up (0.8%)",
    rate: standardSoloSsrRate,
    pity: summonPityThreshold,
  },
  {
    id: "sr-solo",
    label: "★4 Single Rate-Up (2.1%)",
    rate: standardSummonRates[1].rate,
    pity: null,
  },
  {
    id: "sr-dual",
    label: "★4 Dual Rate-Up (1.4%)",
    rate: standardSummonRates[2].rate,
    pity: null,
  },
  {
    id: "sr-triple",
    label: "★4 Triple Rate-Up (0.8%)",
    rate: standardSummonRates[3].rate,
    pity: null,
  },
] as const;

type RatePresetId = (typeof RATE_PRESETS)[number]["id"];

export function parseNonNegativeInt(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 100_000);
}

function parsePresetParam(raw: string | null): RatePresetId {
  if (raw && RATE_PRESETS.some((item) => item.id === raw)) {
    return raw as RatePresetId;
  }
  return "ssr-solo";
}

function resolveInitialIntParam(raw: string | null, fallback: string): string {
  if (raw === null || raw.trim() === "") return fallback;
  return String(parseNonNegativeInt(raw));
}

export type PityCalculatorInitialParams = {
  sq?: string | null;
  tickets?: string | null;
  fragments?: string | null;
  pity?: string | null;
  preset?: string | null;
};

export function PityCalculatorClient({
  initialParams,
  featuredYear = getFeaturedScheduleYear(),
}: {
  initialParams?: PityCalculatorInitialParams;
  featuredYear?: number;
} = {}) {
  const [sqInput, setSqInput] = useState(() =>
    resolveInitialIntParam(initialParams?.sq ?? null, "300"),
  );
  const [ticketsInput, setTicketsInput] = useState(() =>
    resolveInitialIntParam(initialParams?.tickets ?? null, "10"),
  );
  const [fragmentsInput, setFragmentsInput] = useState(() =>
    resolveInitialIntParam(initialParams?.fragments ?? null, "0"),
  );
  const [pityInput, setPityInput] = useState(() => {
    const raw = initialParams?.pity ?? null;
    if (raw === null || raw.trim() === "") return "0";
    return String(Math.min(summonPityThreshold - 1, parseNonNegativeInt(raw)));
  });
  const [presetId, setPresetId] = useState<RatePresetId>(() =>
    parsePresetParam(initialParams?.preset ?? null),
  );
  const [savedBalances, setSavedBalances] = useState<{
    sq: number;
    tickets: number;
    fragments: number;
  } | null>(null);
  const [loadedBalancesNotice, setLoadedBalancesNotice] = useState(false);
  const [copiedOdds, setCopiedOdds] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      const balances = readSavedBalances(window.localStorage);
      if (balances) setSavedBalances(balances);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const sq = parseNonNegativeInt(sqInput);
  const tickets = parseNonNegativeInt(ticketsInput);
  const fragments = parseNonNegativeInt(fragmentsInput);
  const currentPity = Math.min(
    summonPityThreshold - 1,
    parseNonNegativeInt(pityInput),
  );

  const preset =
    RATE_PRESETS.find((item) => item.id === presetId) ?? RATE_PRESETS[0];

  const budget = useMemo(
    () => forecastPullBudget(sq, tickets, fragments),
    [sq, tickets, fragments],
  );

  // 2,000 rolls exceeds 6 × 330 hard pity (1,980 rolls), so NP1–NP6 odds
  // are already 100.00% above this point for every preset.
  const probabilities = useMemo(
    () =>
      calculateSummonProbabilities({
        rate: preset.rate,
        summonResults: Math.min(budget.total, 2000),
        startingCopies: 0,
        startingGuaranteedCount: preset.pity !== null ? currentPity : 0,
        guaranteedAfter: preset.pity,
      }),
    [budget.total, currentPity, preset.pity, preset.rate],
  );

  const effectivePityTarget =
    preset.pity !== null ? Math.max(0, preset.pity - currentPity) : 0;
  const remainingPullsForPity =
    preset.pity !== null ? Math.max(0, effectivePityTarget - budget.total) : 0;
  const remainingSqForPity =
    preset.pity !== null
      ? remainingQuartzForTargetPulls({
          quartz: sq,
          tickets,
          fragments,
          targetPulls: effectivePityTarget,
        })
      : 0;
  const breakdown =
    budget.total > 0
      ? formatMultiSingleBreakdown(budget.multis, budget.singles)
      : null;

  async function handleShareOdds() {
    const params = new URLSearchParams({
      sq: String(sq),
      tickets: String(tickets),
      fragments: String(fragments),
      preset: presetId,
    });
    if (preset.pity !== null && currentPity > 0) {
      params.set("pity", String(currentPity));
    }
    const query = params.toString();
    const shareUrl = `${window.location.origin}/pity-calculator?${query}`;
    const copied = await copyTextWithFallback(shareUrl);
    if (copied) {
      setCopiedOdds(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedOdds(false);
        copyTimerRef.current = null;
      }, 1800);
    }
  }

  return (
    <>
      <div className="pity-top-band">
        <header className="pity-editorial-header">
          <div className="pity-header-titles">
            <h1>FGO Pity &amp; Summon Odds Calculator</h1>
            <p className="pity-header-nudge">
              Check your pull count and NP1–NP6 odds with 10+1 bonus rolls and
              330-pull hard pity.
            </p>
          </div>
          <div className="pity-header-actions">
            {savedBalances ? (
              <button
                type="button"
                className="sheet-btn-secondary pity-balances-btn"
                data-loaded={loadedBalancesNotice ? "true" : undefined}
                onClick={() => {
                  setSqInput(String(savedBalances.sq));
                  setTicketsInput(String(savedBalances.tickets));
                  setFragmentsInput(String(savedBalances.fragments));
                  setLoadedBalancesNotice(true);
                }}
              >
                {loadedBalancesNotice ? "Balances loaded" : "Load my balances"}
              </button>
            ) : null}
            <button
              type="button"
              className="servant-share-button pity-share-btn"
              data-variant="pill"
              data-copied={copiedOdds ? "true" : undefined}
              onClick={() => void handleShareOdds()}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="servant-share-icon"
              >
                {copiedOdds ? (
                  <path d="M20 6 9 17l-5-5" />
                ) : (
                  <>
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </>
                )}
              </svg>
              <span>{copiedOdds ? "Copied" : "Share odds"}</span>
            </button>
            <span className="sr-only" role="status" aria-live="polite">
              {copiedOdds ? "Copied summon odds link to clipboard" : ""}
            </span>
            <Link className="sheet-btn-primary" href="/">
              Open planner
            </Link>
          </div>
        </header>
      </div>

      <section aria-label="Summon odds and pity calculator">
        <div
          className="sheet-inputs-grid"
          data-has-pity={preset.pity !== null ? "true" : "false"}
        >
          <label className="sheet-field">
            <span className="sheet-field-label">
              <Image
                src="/icons/saint-quartz.png"
                alt=""
                width={16}
                height={16}
                className="sheet-resource-icon"
              />
              Saint Quartz
            </span>
            <input
              className="sheet-input"
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              min={0}
              max={100000}
              value={sqInput}
              onChange={(e) => {
                setSqInput(e.target.value);
                setLoadedBalancesNotice(false);
              }}
            />
          </label>

          <label className="sheet-field">
            <span className="sheet-field-label">
              <Image
                src="/icons/summon-ticket.png"
                alt=""
                width={16}
                height={16}
                className="sheet-resource-icon"
              />
              Summon Tickets
            </span>
            <input
              className="sheet-input"
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              min={0}
              max={100000}
              value={ticketsInput}
              onChange={(e) => {
                setTicketsInput(e.target.value);
                setLoadedBalancesNotice(false);
              }}
            />
          </label>

          <label className="sheet-field">
            <span className="sheet-field-label">
              <Image
                src="/icons/sq-fragment.png"
                alt=""
                width={16}
                height={16}
                className="sheet-resource-icon"
              />
              Fragments
            </span>
            <input
              className="sheet-input"
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              min={0}
              max={100000}
              value={fragmentsInput}
              onChange={(e) => {
                setFragmentsInput(e.target.value);
                setLoadedBalancesNotice(false);
              }}
            />
          </label>

          {preset.pity !== null ? (
            <label className="sheet-field">
              <span className="sheet-field-label">Pity Progress (0–329)</span>
              <input
                className="sheet-input"
                type="number"
                inputMode="numeric"
                pattern="[0-9]*"
                min={0}
                max={summonPityThreshold - 1}
                value={pityInput}
                onChange={(e) => setPityInput(e.target.value)}
              />
            </label>
          ) : null}

          <label className="sheet-field sheet-field--rate">
            <span className="sheet-field-label">Rate-up</span>
            <select
              className="sheet-select"
              value={presetId}
              onChange={(e) => setPresetId(parsePresetParam(e.target.value))}
            >
              {RATE_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="pity-summary-strip">
          <p className="pity-summary-line">
            <strong className="pity-summary-pulls">
              {budget.total.toLocaleString("en-NZ")}{" "}
              {budget.total === 1 ? "pull" : "pulls"}
            </strong>
            {breakdown ? (
              <span className="pity-summary-muted"> ({breakdown})</span>
            ) : null}{" "}
            {preset.pity !== null ? (
              <>
                <span
                  className="servant-pity-badge"
                  data-tone={
                    remainingPullsForPity === 0 ? "positive" : "shortfall"
                  }
                >
                  {remainingPullsForPity === 0
                    ? "Pity reached"
                    : `${remainingPullsForPity.toLocaleString("en-NZ")} short of pity`}
                </span>
                <span className="pity-summary-muted">
                  {" · "}
                  {remainingPullsForPity === 0
                    ? `Guaranteed ★5 on pull ${summonPityThreshold}`
                    : `${remainingSqForPity.toLocaleString("en-NZ")} SQ needed for hard pity`}
                </span>
              </>
            ) : (
              <span className="servant-pity-badge" data-tone="neutral">
                No hard pity
              </span>
            )}
          </p>

          <p className="pity-summary-sub">
            {!savedBalances ? (
              <>
                Want a full {featuredYear} income forecast?{" "}
                <Link className="schedule-planner-nudge-link" href="/">
                  Open the timeline planner
                </Link>
                .
              </>
            ) : preset.pity !== null && remainingPullsForPity > 0 ? (
              <>
                Want to see when you&apos;ll save enough? Track your Saint
                Quartz across upcoming banners in the{" "}
                <Link className="schedule-planner-nudge-link" href="/">
                  interactive planner
                </Link>
                .
              </>
            ) : (
              <>
                Planning across multiple banners? Map out your summons and
                savings in the{" "}
                <Link className="schedule-planner-nudge-link" href="/">
                  interactive planner
                </Link>
                .
              </>
            )}
          </p>
        </div>

        <div className="sheet-section">
          <div className="sheet-section-bar">
            <h2>Summon Odds</h2>
            <span className="sheet-section-count">{preset.label}</span>
          </div>
          <ul className="sheet-prob-ledger">
            {npTargets.map((np) => {
              const key = `NP${np}` as const;
              const probability = probabilities.atLeast[key];
              const pct = Math.max(0, Math.min(100, probability * 100));
              return (
                <li key={key} className="sheet-prob-row">
                  <span className="sheet-prob-label">{key}+</span>
                  <progress
                    className="sheet-prob-progress"
                    max={100}
                    value={pct}
                    aria-hidden="true"
                  />
                  <span className="sheet-prob-value">
                    {formatSummonProbability(probability)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </>
  );
}
