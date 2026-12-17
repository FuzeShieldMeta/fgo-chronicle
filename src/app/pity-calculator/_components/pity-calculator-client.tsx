"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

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
import { loadPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";

const RATE_PRESETS = [
  {
    id: "ssr-solo",
    label: "5★ (SSR) Solo Rate-Up (0.8%)",
    rate: standardSoloSsrRate,
    pity: summonPityThreshold,
  },
  {
    id: "sr-solo",
    label: "4★ (SR) Solo Rate-Up (2.1%)",
    rate: standardSummonRates[1].rate,
    pity: null,
  },
  {
    id: "sr-dual",
    label: "4★ (SR) Dual Rate-Up (1.4%)",
    rate: standardSummonRates[2].rate,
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

export function PityCalculatorClient() {
  const searchParams = useSearchParams();

  const [sqInput, setSqInput] = useState(() =>
    resolveInitialIntParam(searchParams.get("sq"), "300"),
  );
  const [ticketsInput, setTicketsInput] = useState(() =>
    resolveInitialIntParam(searchParams.get("tickets"), "10"),
  );
  const [fragmentsInput, setFragmentsInput] = useState(() =>
    resolveInitialIntParam(searchParams.get("fragments"), "0"),
  );
  const [pityInput, setPityInput] = useState(() => {
    const raw = searchParams.get("pity");
    if (raw === null || raw.trim() === "") return "0";
    return String(Math.min(summonPityThreshold - 1, parseNonNegativeInt(raw)));
  });
  const [presetId, setPresetId] = useState<RatePresetId>(() =>
    parsePresetParam(searchParams.get("preset")),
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
      const profile = loadPlayerForecastProfile(window.localStorage);
      if (profile) {
        const balances = profile.snapshot.balances;
        setSavedBalances({
          sq: balances.SAINT_QUARTZ,
          tickets: balances.SUMMON_TICKET,
          fragments: balances.SAINT_QUARTZ_FRAGMENT,
        });
      }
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
    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && typeof document !== "undefined") {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = shareUrl;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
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
      <header className="sheet-header">
        <div className="sheet-header-titles">
          <h1>FGO Pity &amp; Summon Odds Calculator</h1>
        </div>
        <div className="sheet-header-actions">
          {savedBalances ? (
            <button
              type="button"
              className="sheet-header-link"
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
            className="sheet-header-link"
            data-copied={copiedOdds ? "true" : undefined}
            onClick={() => void handleShareOdds()}
          >
            {copiedOdds ? "Copied" : "Share odds"}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copiedOdds ? "Copied summon odds link to clipboard" : ""}
          </span>
          <Link className="sheet-header-link" href="/">
            Open timeline planner →
          </Link>
        </div>
      </header>

      <section aria-label="Summon odds and pity calculator">
        <div className="sheet-inputs-grid">
          <label className="sheet-field">
            <span className="sheet-field-label">
              <Image
                src="/icons/saint-quartz.png"
                alt=""
                width={16}
                height={16}
                className="sheet-resource-icon"
              />
              Saint Quartz (SQ)
            </span>
            <input
              className="sheet-input"
              type="number"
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
              SQ Fragments
            </span>
            <input
              className="sheet-input"
              type="number"
              min={0}
              max={100000}
              value={fragmentsInput}
              onChange={(e) => {
                setFragmentsInput(e.target.value);
                setLoadedBalancesNotice(false);
              }}
            />
          </label>

          <label className="sheet-field">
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

          {preset.pity !== null ? (
            <label className="sheet-field">
              <span className="sheet-field-label">
                Current pity progress (0–329)
              </span>
              <input
                className="sheet-input"
                type="number"
                min={0}
                max={summonPityThreshold - 1}
                value={pityInput}
                onChange={(e) => setPityInput(e.target.value)}
              />
            </label>
          ) : null}
        </div>

        <div className="sheet-kpi-strip" data-cols="2">
          <div className="sheet-kpi-cell">
            <span className="sheet-kpi-label">Total Pulls</span>
            <span className="sheet-kpi-value">
              {budget.total.toLocaleString("en-NZ")}
            </span>
            <span className="sheet-kpi-meta">
              {formatMultiSingleBreakdown(budget.multis, budget.singles)}
            </span>
          </div>

          <div className="sheet-kpi-cell">
            <span className="sheet-kpi-label">Pity (330)</span>
            {preset.pity !== null ? (
              <>
                <span className="sheet-kpi-value">
                  <span
                    className="sheet-pill"
                    data-tone={
                      remainingPullsForPity === 0 ? "positive" : undefined
                    }
                  >
                    {remainingPullsForPity === 0
                      ? "Pity reached"
                      : `${remainingPullsForPity.toLocaleString("en-NZ")} ${remainingPullsForPity === 1 ? "pull" : "pulls"} short`}
                  </span>
                </span>
                <span className="sheet-kpi-meta">
                  {remainingPullsForPity === 0
                    ? "Guaranteed NP1"
                    : `${remainingSqForPity.toLocaleString("en-NZ")} SQ needed`}
                </span>
              </>
            ) : (
              <>
                <span className="sheet-kpi-value">
                  <span className="sheet-pill">No pity</span>
                </span>
                <span className="sheet-kpi-meta">
                  4★ rate-up has no hard pity
                </span>
              </>
            )}
          </div>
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
