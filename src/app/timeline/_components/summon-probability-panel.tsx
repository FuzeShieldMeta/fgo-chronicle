"use client";

import {
  memo,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  calculateSummonProbabilities,
  findMinimumSummonPlan,
  formatSummonProbability,
  npTargets,
  summonResultsForPlan,
  type NpTarget,
} from "~/app/timeline/_lib/summon-probability";
import {
  quartzPerMulti,
  quartzPerSingle,
  summonPityThreshold,
} from "../_lib/summon-cost";
import { standardSoloSsrRate, standardSummonRates } from "../_lib/summon-rate";
import { DecimalRangeInput } from "./decimal-range-input";

const multiPresets = [1, 3, 5, 10, 20, 30] as const;
const probabilityPresets = [50, 80, 90, 95, 99] as const;
const srEstimateRate = standardSummonRates[1].rate;

export type SummonProbabilitySettings = {
  startingNp: number;
  currentGuaranteedCount: number;
  rate: number;
  guaranteedEligible: boolean;
};

export const SummonProbabilityPanel = memo(function SummonProbabilityPanel({
  settings,
  onUsePlan,
  plannedMultis = 12,
  plannedSingles = 0,
  startingBonusCount = 0,
}: {
  settings: SummonProbabilitySettings;
  onUsePlan: (plan: { multis: number; singles: number }) => void;
  plannedMultis?: number;
  plannedSingles?: number;
  startingBonusCount?: number;
}) {
  const matrixDialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"FORWARD" | "INVERSE">("FORWARD");
  const [customMultis, setCustomMultis] = useState(plannedMultis);
  const [customSingles, setCustomSingles] = useState(plannedSingles);
  useEffect(() => {
    setCustomMultis(plannedMultis);
    setCustomSingles(plannedSingles);
  }, [plannedMultis, plannedSingles]);
  const [desiredNp, setDesiredNp] = useState<NpTarget>(1);
  const [desiredPercent, setDesiredPercent] = useState(90);
  const [rateMode, setRateMode] = useState<"target" | "ssr" | "sr">("target");
  const calculatedSettings = useMemo(() => {
    if (rateMode === "target") return settings;
    return {
      startingNp: 0,
      currentGuaranteedCount: 0,
      rate: rateMode === "ssr" ? standardSoloSsrRate : srEstimateRate,
      guaranteedEligible: rateMode === "ssr",
    };
  }, [rateMode, settings]);
  const deferredSettings = useDeferredValue(calculatedSettings);
  const deferredCustomMultis = useDeferredValue(customMultis);
  const deferredCustomSingles = useDeferredValue(customSingles);
  const deferredDesiredNp = useDeferredValue(desiredNp);
  const deferredDesiredPercent = useDeferredValue(desiredPercent);
  const guaranteedAfter = deferredSettings.guaranteedEligible
    ? summonPityThreshold
    : null;
  const startingGuaranteedCount = deferredSettings.guaranteedEligible
    ? deferredSettings.currentGuaranteedCount
    : 0;

  const rows = useMemo(() => {
    const plans = [
      ...multiPresets.map((multis) => ({ multis, singles: 0 })),
      { multis: deferredCustomMultis, singles: deferredCustomSingles },
    ].filter(
      (plan, index, values) =>
        Number.isSafeInteger(plan.multis) &&
        plan.multis >= 0 &&
        Number.isSafeInteger(plan.singles) &&
        plan.singles >= 0 &&
        values.findIndex(
          (candidate) =>
            candidate.multis === plan.multis &&
            candidate.singles === plan.singles,
        ) === index,
    );
    return plans.map((plan) => {
      const summonResults =
        summonResultsForPlan({
          multis: plan.multis,
          singles: plan.singles + startingBonusCount,
        }) - startingBonusCount;
      return {
        ...plan,
        summonResults,
        result: calculateSummonProbabilities({
          rate: deferredSettings.rate,
          summonResults,
          startingCopies: deferredSettings.startingNp,
          startingGuaranteedCount,
          guaranteedAfter,
        }),
      };
    });
  }, [
    deferredCustomMultis,
    deferredCustomSingles,
    deferredSettings.rate,
    deferredSettings.startingNp,
    guaranteedAfter,
    startingGuaranteedCount,
    startingBonusCount,
  ]);
  const currentPlan = rows.find(
    ({ multis, singles }) =>
      multis === deferredCustomMultis && singles === deferredCustomSingles,
  );

  const inverse = useMemo(() => {
    if (mode !== "INVERSE") return null;
    return findMinimumSummonPlan({
      rate: deferredSettings.rate,
      target: deferredDesiredNp,
      desiredProbability: deferredDesiredPercent / 100,
      startingCopies: deferredSettings.startingNp,
      startingGuaranteedCount,
      guaranteedAfter,
      maximumPaidSummons: 1_800,
      startingBonusCount,
    });
  }, [
    deferredDesiredNp,
    deferredDesiredPercent,
    deferredSettings.rate,
    deferredSettings.startingNp,
    guaranteedAfter,
    mode,
    startingBonusCount,
    startingGuaranteedCount,
  ]);

  return (
    <section
      className="summon-probability-panel"
      aria-labelledby="probability-heading"
    >
      <div className="summon-section-heading">
        <h3 id="probability-heading">Summon probability</h3>
      </div>

      <label className="summon-field">
        Rate
        <select
          value={rateMode}
          onChange={(event) => {
            const mode = event.target.value;
            if (mode === "target" || mode === "ssr" || mode === "sr") {
              setRateMode(mode);
            }
          }}
        >
          <option value="target">
            Current target · {(settings.rate * 100).toLocaleString("en-NZ")}%
          </option>
          <option value="ssr">SSR estimate · 0.8%</option>
          <option value="sr">SR estimate · 2.1%</option>
        </select>
      </label>

      <div
        className="summon-mode-switch"
        role="group"
        aria-label="Probability lookup direction"
      >
        <button
          type="button"
          aria-pressed={mode === "FORWARD"}
          onClick={() => setMode("FORWARD")}
        >
          Summons to probability
        </button>
        <button
          type="button"
          aria-pressed={mode === "INVERSE"}
          onClick={() => setMode("INVERSE")}
        >
          Probability to summons
        </button>
      </div>

      {mode === "FORWARD" ? (
        <>
          <div className="summon-field-grid">
            <label className="summon-field">
              Multis
              <input
                type="number"
                min="0"
                max="180"
                step="1"
                inputMode="numeric"
                value={customMultis}
                onChange={(event) =>
                  setCustomMultis(
                    Math.min(
                      180,
                      Math.max(0, Math.floor(Number(event.target.value))),
                    ),
                  )
                }
              />
            </label>
            <label className="summon-field">
              Single summons
              <input
                type="number"
                min="0"
                max="1800"
                step="1"
                inputMode="numeric"
                value={customSingles}
                onChange={(event) =>
                  setCustomSingles(
                    Math.min(
                      1_800,
                      Math.max(0, Math.floor(Number(event.target.value))),
                    ),
                  )
                }
              />
            </label>
          </div>
          {currentPlan ? (
            <div className="summon-cost-summary summon-prob-sheet">
              <div className="summon-prob-kpi-grid">
                <div className="summon-prob-kpi-cell">
                  <span className="sheet-kpi-label">Total Pulls (10+1)</span>
                  <span className="sheet-kpi-value">
                    {currentPlan.summonResults.toLocaleString("en-NZ")}
                  </span>
                </div>
                <div className="summon-prob-kpi-cell">
                  <span className="sheet-kpi-label">SQ Cost</span>
                  <span className="sheet-kpi-value">
                    {(
                      currentPlan.multis * quartzPerMulti +
                      currentPlan.singles * quartzPerSingle
                    ).toLocaleString("en-NZ")}{" "}
                    SQ
                  </span>
                </div>
                <div className="summon-prob-kpi-cell">
                  <span className="sheet-kpi-label">330-Pull Pity</span>
                  {guaranteedAfter !== null ? (
                    (() => {
                      const remaining = Math.max(
                        0,
                        guaranteedAfter -
                          (currentPlan.summonResults + startingGuaranteedCount),
                      );
                      return (
                        <span
                          className="sheet-kpi-value"
                          data-tone={remaining === 0 ? "positive" : undefined}
                        >
                          {remaining === 0
                            ? "Pity reached"
                            : `${remaining.toLocaleString("en-NZ")} short`}
                        </span>
                      );
                    })()
                  ) : (
                    <span className="sheet-kpi-value">No pity</span>
                  )}
                </div>
              </div>
              <ul
                className="sheet-prob-ledger summon-prob-ledger"
                aria-label="NP1 through NP6 summon probabilities"
              >
                {npTargets.map((target) => {
                  const key = `NP${target}` as const;
                  const probability = currentPlan.result.atLeast[key];
                  const pct = Math.max(0, Math.min(100, probability * 100));
                  return (
                    <li key={target} className="sheet-prob-row">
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
          ) : null}
          <div className="summon-prob-actions">
            {currentPlan ? (
              <button
                type="button"
                className="summon-prob-use-plan"
                onClick={() =>
                  onUsePlan({
                    multis: currentPlan.multis,
                    singles: currentPlan.singles,
                  })
                }
              >
                Use this plan
              </button>
            ) : null}
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => matrixDialog.current?.showModal()}
            >
              Expand full matrix
            </button>
          </div>
          <dialog
            ref={matrixDialog}
            className="summon-matrix-dialog"
            aria-labelledby="summon-matrix-heading"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                matrixDialog.current?.close();
              }
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <div className="summon-matrix-header">
              <h3 id="summon-matrix-heading">Summon probability matrix</h3>
              <button
                type="button"
                className="timeline-close-button"
                onClick={() => matrixDialog.current?.close()}
              >
                Close
              </button>
            </div>
            <div
              className="summon-probability-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Full summon probability table"
            >
              <table className="summon-probability-table">
                <caption>
                  Chance of reaching NP1 through NP6 by summon plan
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Multis</th>
                    <th scope="col">Singles</th>
                    <th scope="col">SQ</th>
                    <th scope="col">Summons</th>
                    {npTargets.map((target) => (
                      <th key={target} scope="col">
                        NP{target}
                      </th>
                    ))}
                    <th scope="col">Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ multis, singles, summonResults, result }) => (
                    <tr
                      key={`${multis}:${singles}`}
                      data-custom={
                        multis === deferredCustomMultis &&
                        singles === deferredCustomSingles
                          ? "true"
                          : undefined
                      }
                    >
                      <th scope="row">{multis}</th>
                      <td>{singles}</td>
                      <td>
                        {multis * quartzPerMulti + singles * quartzPerSingle}
                      </td>
                      <td>{summonResults}</td>
                      {npTargets.map((target) => (
                        <td key={target}>
                          {formatSummonProbability(
                            result.atLeast[`NP${target}`],
                          )}
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          onClick={() => {
                            onUsePlan({ multis, singles });
                            matrixDialog.current?.close();
                          }}
                        >
                          Use
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </dialog>
        </>
      ) : (
        <div className="summon-inverse-form">
          <label className="summon-field">
            Desired NP level
            <select
              value={desiredNp}
              onChange={(event) =>
                setDesiredNp(Number(event.target.value) as NpTarget)
              }
            >
              {npTargets.map((target) => (
                <option key={target} value={target}>
                  NP{target}
                  {target === 6 ? " · sixth copy" : ""}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="summon-preset-fieldset">
            <legend>Desired probability</legend>
            <div className="summon-preset-actions">
              {probabilityPresets.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={desiredPercent === value}
                  onClick={() => setDesiredPercent(value)}
                >
                  {value}%
                </button>
              ))}
            </div>
          </fieldset>
          <label className="summon-field">
            Custom probability
            <span className="summon-input-suffix">
              <DecimalRangeInput
                value={desiredPercent}
                min={0.01}
                max={100}
                onChange={setDesiredPercent}
              />
              <span aria-hidden="true">%</span>
            </span>
          </label>

          {inverse ? (
            inverse.paidSummons === 0 ? (
              <div className="summon-result-summary" role="status">
                <strong>NP{deferredDesiredNp} is already reached</strong>
                <span>100.00% chance · 0 additional pulls needed</span>
              </div>
            ) : (
              <div className="summon-result-summary" role="status">
                <strong>
                  {inverse.multis} {inverse.multis === 1 ? "multi" : "multis"} +{" "}
                  {inverse.singles}{" "}
                  {inverse.singles === 1 ? "single" : "singles"} ·{" "}
                  {inverse.summonResults}{" "}
                  {inverse.summonResults === 1 ? "summon" : "summons"}
                </strong>
                <span>
                  {(inverse.paidSummons * quartzPerSingle).toLocaleString(
                    "en-NZ",
                  )}{" "}
                  SQ · {formatSummonProbability(inverse.probability)} chance
                </span>
                <small>
                  One fewer roll gives{" "}
                  {formatSummonProbability(inverse.previousProbability)}.
                </small>
                <button
                  type="button"
                  onClick={() =>
                    onUsePlan({
                      multis: inverse.multis,
                      singles: inverse.singles,
                    })
                  }
                >
                  Use this plan
                </button>
              </div>
            )
          ) : (
            <p className="timeline-form-error" role="alert">
              Needs more than 5,400 SQ (1,980 pulls).
            </p>
          )}
        </div>
      )}
      <p className="summon-helper-text">
        NP6 means the sixth obtained copy. Noble Phantasm level remains capped
        at NP5.
      </p>
    </section>
  );
});
