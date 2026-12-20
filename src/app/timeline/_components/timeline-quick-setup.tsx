"use client";

import { memo } from "react";
import { useAppearance } from "~/app/_components/appearance-control";
import { parseAppearance } from "~/app/_lib/appearance";
import { MainStoryOptions } from "./player-forecast-panel";
import { ForecastCountInput } from "./timeline-pull-forecast";

export const TimelineQuickSetup = memo(function TimelineQuickSetup({
  mainStoryWarId,
  totalLogins,
  reservePulls,
  autoConvertFragments,
  includeMonthlyTickets,
  includeWeeklyMissions,
  onMainStoryChange,
  onTotalLoginsChange,
  onReservePullsChange,
  onAutoConvertFragmentsChange,
  onMonthlyTicketsChange,
  onWeeklyMissionsChange,
  onOpenSettings,
  onOpenHelp,
}: {
  mainStoryWarId: number | null;
  totalLogins: number;
  reservePulls: number;
  autoConvertFragments: boolean;
  includeMonthlyTickets: boolean;
  includeWeeklyMissions: boolean;
  onMainStoryChange: (warId: number | null) => void;
  onTotalLoginsChange: (count: number) => void;
  onReservePullsChange: (reserve: number) => void;
  onAutoConvertFragmentsChange: (enabled: boolean) => void;
  onMonthlyTicketsChange: (enabled: boolean) => void;
  onWeeklyMissionsChange: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
}) {
  const { preference, setAppearance } = useAppearance();

  return (
    <section
      className="timeline-start-cell timeline-start-story"
      aria-label="Quick forecast setup"
    >
      <div className="timeline-start-inline-setup">
        <p className="timeline-start-eyebrow">Quick setup</p>
        <label className="timeline-start-field">
          <span>Main story progress</span>
          <select
            value={mainStoryWarId ?? ""}
            onChange={(event) =>
              onMainStoryChange(Number(event.target.value) || null)
            }
          >
            <MainStoryOptions />
          </select>
        </label>
        <div className="timeline-start-pair">
          <label className="timeline-start-field">
            <span>Total logins</span>
            <ForecastCountInput
              amount={totalLogins}
              onSave={onTotalLoginsChange}
            />
          </label>
          <label className="timeline-start-field">
            <span>Reserve pulls</span>
            <ForecastCountInput
              amount={reservePulls}
              onSave={onReservePullsChange}
            />
          </label>
        </div>
        <label className="timeline-start-field">
          <span>Appearance</span>
          <select
            value={preference}
            onChange={(event) =>
              setAppearance(parseAppearance(event.target.value))
            }
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <div className="timeline-start-checks">
          <label
            className="timeline-start-check"
            title="Includes every 7 SQ Fragments as 1 SQ in timeline pull totals"
          >
            <input
              type="checkbox"
              checked={autoConvertFragments}
              onChange={(event) =>
                onAutoConvertFragmentsChange(event.target.checked)
              }
            />
            <span>Count fragments in pulls</span>
          </label>
          <label className="timeline-start-check">
            <input
              type="checkbox"
              checked={includeMonthlyTickets}
              onChange={(event) => onMonthlyTicketsChange(event.target.checked)}
            />
            <span>MP tickets (5/mo)</span>
          </label>
          <label className="timeline-start-check">
            <input
              type="checkbox"
              checked={includeWeeklyMissions}
              onChange={(event) => onWeeklyMissionsChange(event.target.checked)}
            />
            <span>Weekly missions</span>
          </label>
        </div>
        <div className="timeline-start-actions">
          <button
            type="button"
            className="timeline-tonal-button"
            onClick={onOpenSettings}
          >
            All settings
          </button>
          <button
            id="timeline-start-help"
            type="button"
            className="timeline-tonal-button"
            onClick={onOpenHelp}
          >
            How it works
          </button>
        </div>
      </div>

      <div className="timeline-start-mobile-setup">
        <button
          id="timeline-start-setup"
          type="button"
          className="timeline-tonal-button timeline-start-mobile-trigger"
          onClick={onOpenSettings}
        >
          Balances &amp; setup
        </button>
        <button
          id="timeline-start-mobile-help"
          type="button"
          className="timeline-tonal-button timeline-start-mobile-trigger"
          onClick={onOpenHelp}
        >
          How it works
        </button>
      </div>
    </section>
  );
});
