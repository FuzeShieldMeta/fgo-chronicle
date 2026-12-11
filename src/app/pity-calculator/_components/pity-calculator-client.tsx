"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import {
  forecastPullBudget,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  calculateSummonProbabilities,
  formatSummonProbability,
  npTargets,
} from "~/app/timeline/_lib/summon-probability";

const RATE_PRESETS = [
  {
    id: "ssr-solo",
    label: "5★ (SSR) Solo Rate-Up (0.8%)",
    rate: 0.008,
    pity: 330,
  },
  {
    id: "sr-solo",
    label: "4★ (SR) Solo Rate-Up (1.5%)",
    rate: 0.015,
    pity: null,
  },
  {
    id: "sr-dual",
    label: "4★ (SR) Dual Rate-Up (1.2%)",
    rate: 0.012,
    pity: null,
  },
] as const;

function parseNonNegativeInt(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 100_000);
}

export function PityCalculatorClient() {
  const [sqInput, setSqInput] = useState("300");
  const [ticketsInput, setTicketsInput] = useState("10");
  const [fragmentsInput, setFragmentsInput] = useState("0");
  const [presetId, setPresetId] =
    useState<(typeof RATE_PRESETS)[number]["id"]>("ssr-solo");

  const sq = parseNonNegativeInt(sqInput);
  const tickets = parseNonNegativeInt(ticketsInput);
  const fragments = parseNonNegativeInt(fragmentsInput);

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
        startingGuaranteedCount: 0,
        guaranteedAfter: preset.pity,
      }),
    [budget.total, preset.pity, preset.rate],
  );

  const remainingRollsForPity =
    preset.pity !== null ? Math.max(0, summonPityThreshold - budget.total) : 0;
  // 11 rolls per 30 SQ multi; remaining singles cost 3 SQ each (capped at 10 -> 30 SQ).
  const remainingSqForPity =
    remainingRollsForPity > 0
      ? Math.floor(remainingRollsForPity / 11) * 30 +
        Math.min(remainingRollsForPity % 11, 10) * 3
      : 0;

  return (
    <section aria-label="Summon odds and pity calculator">
      <div
        style={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          marginBottom: "1.5rem",
        }}
      >
        <label
          style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}
        >
          <span>Saint Quartz (SQ)</span>
          <input
            type="number"
            min={0}
            max={100000}
            value={sqInput}
            onChange={(e) => setSqInput(e.target.value)}
            style={{
              padding: "0.5rem 0.65rem",
              border: "1px solid var(--md-outline)",
              borderRadius: "4px",
              background: "var(--md-surface)",
              color: "var(--md-on-surface)",
            }}
          />
        </label>

        <label
          style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}
        >
          <span>Summon Tickets</span>
          <input
            type="number"
            min={0}
            max={100000}
            value={ticketsInput}
            onChange={(e) => setTicketsInput(e.target.value)}
            style={{
              padding: "0.5rem 0.65rem",
              border: "1px solid var(--md-outline)",
              borderRadius: "4px",
              background: "var(--md-surface)",
              color: "var(--md-on-surface)",
            }}
          />
        </label>

        <label
          style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}
        >
          <span>SQ Fragments</span>
          <input
            type="number"
            min={0}
            max={100000}
            value={fragmentsInput}
            onChange={(e) => setFragmentsInput(e.target.value)}
            style={{
              padding: "0.5rem 0.65rem",
              border: "1px solid var(--md-outline)",
              borderRadius: "4px",
              background: "var(--md-surface)",
              color: "var(--md-on-surface)",
            }}
          />
        </label>

        <label
          style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}
        >
          <span>Rate-up</span>
          <select
            value={presetId}
            onChange={(e) =>
              setPresetId(e.target.value as (typeof RATE_PRESETS)[number]["id"])
            }
            style={{
              padding: "0.5rem 0.65rem",
              border: "1px solid var(--md-outline)",
              borderRadius: "4px",
              background: "var(--md-surface)",
              color: "var(--md-on-surface)",
            }}
          >
            {RATE_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        style={{
          padding: "1rem 1.25rem",
          border: "1px solid var(--md-outline-variant)",
          borderRadius: "6px",
          background: "var(--md-surface)",
          marginBottom: "1.5rem",
        }}
      >
        <p style={{ margin: "0 0 0.5rem" }}>
          <strong>Total rolls (10+1 included):</strong>{" "}
          {budget.total.toLocaleString("en-NZ")} ({budget.multis} multis,{" "}
          {budget.singles} singles)
        </p>
        {preset.pity !== null && (
          <p style={{ margin: 0 }}>
            <strong>330-pull pity:</strong>{" "}
            {remainingRollsForPity === 0
              ? "Pity reached (guaranteed NP1)."
              : `${remainingRollsForPity} rolls short (${remainingSqForPity.toLocaleString("en-NZ")} SQ).`}
          </p>
        )}
      </div>

      <div style={{ overflowX: "auto", marginBottom: "1.5rem" }}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
          }}
        >
          <thead>
            <tr>
              <th
                style={{
                  textAlign: "left",
                  padding: "0.5rem 0.75rem",
                  borderBottom: "1px solid var(--md-outline-variant)",
                }}
              >
                Copies
              </th>
              <th
                style={{
                  textAlign: "right",
                  padding: "0.5rem 0.75rem",
                  borderBottom: "1px solid var(--md-outline-variant)",
                }}
              >
                Chance
              </th>
            </tr>
          </thead>
          <tbody>
            {npTargets.map((np) => {
              const key = `NP${np}` as const;
              return (
                <tr key={key}>
                  <td
                    style={{
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    {key}+
                  </td>
                  <td
                    style={{
                      textAlign: "right",
                      padding: "0.5rem 0.75rem",
                      borderBottom: "1px solid var(--md-outline-variant)",
                    }}
                  >
                    {formatSummonProbability(probabilities.atLeast[key])}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p>
        Track upcoming NA banners and F2P income on the{" "}
        <Link href="/">timeline planner</Link>.
      </p>
    </section>
  );
}
