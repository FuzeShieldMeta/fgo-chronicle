"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { incomeResourceLabels } from "~/app/timeline/_lib/income-ledger";
import {
  defaultTotalLoginCount,
  emptyForecastBalances,
  forecastResourceTypes,
  playerForecastProfileSchema,
  type PlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";
import { useStoryCatalogue } from "./story-catalogue-provider";
import { recurringIncomeRules } from "~/app/timeline/_lib/recurring-income-rules";
import { formatCalendarDay } from "../_lib/schedule-date";
import { ForecastCountInput } from "./timeline-pull-forecast";

export function MainStoryOptions() {
  const catalogue = useStoryCatalogue();
  return (
    <>
      <option value="">Not set</option>
      {catalogue
        .filter(({ optional }) => !optional)
        .map((chapter) => (
          <option key={chapter.warId} value={chapter.warId}>
            {chapter.name}
          </option>
        ))}
    </>
  );
}

function LoginDayOptions() {
  return (
    <>
      <option value="">Estimate from total logins</option>
      {Array.from(
        { length: recurringIncomeRules.consecutiveLogin.cycleLengthDays },
        (_, index) => index + 1,
      ).map((day) => (
        <option key={day} value={day}>
          Day {day}
        </option>
      ))}
    </>
  );
}

export function PlayerForecastPanel({
  profile,
  today,
  onSave,
  settingsOnly = false,
  onMainStoryChange,
  onOptionalStoriesChange,
  onTotalLoginsChange,
  onConsecutiveLoginDayChange,
  onMonthlyTicketsChange,
  onWeeklyMissionsChange,
  onReservePullsChange,
}: {
  profile: PlayerForecastProfile | null;
  today: string;
  onSave: (profile: PlayerForecastProfile) => void;
  settingsOnly?: boolean;
  onMainStoryChange?: (warId: number | null) => void;
  onOptionalStoriesChange?: (warIds: number[]) => void;
  onTotalLoginsChange?: (total: number) => void;
  onConsecutiveLoginDayChange?: (day: number | null) => void;
  onMonthlyTicketsChange?: (enabled: boolean) => void;
  onWeeklyMissionsChange?: (enabled: boolean) => void;
  onReservePullsChange?: (reserve: number) => void;
}) {
  const catalogue = useStoryCatalogue();
  const optionalStoryChapters = catalogue.filter((chapter) => chapter.optional);
  const profileOptionalIds = profile?.storyProgress?.optionalWarIds;
  const [localOptionalStories, setLocalOptionalStories] = useState(
    profileOptionalIds ?? [],
  );
  useEffect(() => {
    setLocalOptionalStories(profileOptionalIds ?? []);
  }, [profileOptionalIds]);
  const selectedOptionalStories = onOptionalStoriesChange
    ? (profileOptionalIds ?? [])
    : localOptionalStories;
  const setSelectedOptionalStories = (next: number[]) => {
    setLocalOptionalStories(next);
  };
  const allOptionalSelected = optionalStoryChapters.every((chapter) =>
    selectedOptionalStories.includes(chapter.warId),
  );
  const [editing, setEditing] = useState(profile === null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const fieldId = useId();
  const fieldAttributes = (name: string) => ({
    "aria-invalid": fieldErrors[name] ? true : undefined,
    "aria-describedby": fieldErrors[name]
      ? `${fieldId}-${name}-error`
      : undefined,
  });
  const fieldError = (name: string) =>
    fieldErrors[name] ? (
      <span
        id={`${fieldId}-${name}-error`}
        className="timeline-field-error"
        role="alert"
      >
        {fieldErrors[name]}
      </span>
    ) : null;

  if (profile && !editing && !settingsOnly) {
    return (
      <section className="timeline-profile-summary">
        <h3>Forecast starting point</h3>
        <p>
          Balances are counted from{" "}
          <time dateTime={profile.snapshot.effectiveDate}>
            {formatCalendarDay(profile.snapshot.effectiveDate)}
          </time>
          .
        </p>
        <button
          type="button"
          onClick={() => {
            setSelectedOptionalStories(
              profile.storyProgress?.optionalWarIds ?? [],
            );
            setEditing(true);
          }}
        >
          Edit starting balances
        </button>
      </section>
    );
  }

  return (
    <form
      className="timeline-profile-form"
      onInvalid={(event) => {
        const input = event.target;
        if (!(
          input instanceof HTMLInputElement ||
          input instanceof HTMLSelectElement
        ))
          return;
        if (input.name)
          setFieldErrors((current) => ({
            ...current,
            [input.name]: input.validationMessage,
          }));
      }}
      onChange={(event) => {
        const input = event.target;
        if (!(
          input instanceof HTMLInputElement ||
          input instanceof HTMLSelectElement
        ))
          return;
        if (fieldErrors[input.name])
          setFieldErrors((current) => {
            const next = { ...current };
            delete next[input.name];
            return next;
          });
        setError(null);
      }}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const balances = { ...emptyForecastBalances };

        for (const itemType of forecastResourceTypes) {
          balances[itemType] = Number(data.get(itemType));
        }

        const consecutiveLoginValue = data.get("consecutiveLoginDay");
        const consecutiveLoginEntry =
          typeof consecutiveLoginValue === "string"
            ? consecutiveLoginValue.trim()
            : "";
        const result = playerForecastProfileSchema.safeParse({
          version: 2,
          autoConvertFragments: profile?.autoConvertFragments,
          pullDisplay: profile?.pullDisplay,
          classicStacking: profile?.classicStacking,
          reservePulls: settingsOnly
            ? Number(data.get("reservePulls"))
            : profile?.reservePulls,
          storyProgress: {
            mainWarId: data.get("mainStory")
              ? Number(data.get("mainStory"))
              : null,
            optionalWarIds: data.getAll("optionalStory").map(Number),
          },
          snapshot:
            settingsOnly && profile
              ? profile.snapshot
              : { effectiveDate: today, balances },
          cumulativeLoginCount: Number(data.get("cumulativeLoginCount")),
          consecutiveLoginDay: consecutiveLoginEntry
            ? Number(consecutiveLoginEntry)
            : null,
          includeMonthlyManaPrismTickets: data.has(
            "includeMonthlyManaPrismTickets",
          ),
          includeWeeklyMasterMissions: data.has("includeWeeklyMasterMissions"),
        });

        if (!result.success) {
          const errors: Record<string, string> = {};
          for (const issue of result.error.issues) {
            const name =
              issue.path[0] === "snapshot"
                ? String(issue.path[2])
                : issue.path[0] === "storyProgress"
                  ? issue.path[1] === "mainWarId"
                    ? "mainStory"
                    : "optionalStory"
                  : String(issue.path[0]);
            errors[name] ??= issue.message;
          }
          setFieldErrors(errors);
          setError("Check the highlighted fields.");
          const control = event.currentTarget.elements.namedItem(
            Object.keys(errors)[0] ?? "",
          );
          if (control instanceof HTMLElement) control.focus();
          return;
        }

        onSave(result.data);
        setError(null);
        setFieldErrors({});
        setEditing(false);
      }}
    >
      {!settingsOnly ? (
        <>
          <p>
            Enter your balances as of{" "}
            <time dateTime={today}>{formatCalendarDay(today)}</time>.
          </p>

          <fieldset className="timeline-form-group">
            <legend>Resources</legend>
            <div className="timeline-balance-fields">
              {forecastResourceTypes.map((itemType) => (
                <label key={itemType}>
                  {incomeResourceLabels[itemType]}
                  <input
                    type="number"
                    name={itemType}
                    required
                    min="0"
                    step="1"
                    inputMode="numeric"
                    defaultValue={profile?.snapshot.balances[itemType] ?? 0}
                    {...fieldAttributes(itemType)}
                  />
                  {fieldError(itemType)}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      ) : null}

      <section
        className="timeline-form-group timeline-story-progress"
        aria-labelledby="timeline-story-progress-heading"
      >
        <h4 id="timeline-story-progress-heading">Story progress</h4>
        <label>
          Main story completed through
          <select
            name="mainStory"
            {...(onMainStoryChange
              ? {
                  value: profile?.storyProgress?.mainWarId ?? "",
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                    onMainStoryChange(Number(event.target.value) || null),
                }
              : { defaultValue: profile?.storyProgress?.mainWarId ?? "" })}
            {...fieldAttributes("mainStory")}
          >
            <MainStoryOptions />
          </select>
          {fieldError("mainStory")}
        </label>
        <small>Earlier main stories are included.</small>
        <details>
          <summary>Other completed stories</summary>
          <button
            type="button"
            onClick={() => {
              const next = allOptionalSelected
                ? []
                : optionalStoryChapters.map((chapter) => chapter.warId);
              setSelectedOptionalStories(next);
              onOptionalStoriesChange?.(next);
            }}
          >
            {allOptionalSelected ? "Clear all" : "Select all"}
          </button>
          {optionalStoryChapters.map((chapter) => (
            <label className="timeline-profile-checkbox" key={chapter.warId}>
              <input
                type="checkbox"
                name="optionalStory"
                value={chapter.warId}
                checked={selectedOptionalStories.includes(chapter.warId)}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...selectedOptionalStories, chapter.warId]
                    : selectedOptionalStories.filter(
                        (id) => id !== chapter.warId,
                      );
                  setSelectedOptionalStories(next);
                  onOptionalStoriesChange?.(next);
                }}
              />
              {chapter.name}
            </label>
          ))}
        </details>
        {fieldError("optionalStory")}
      </section>

      <fieldset className="timeline-form-group">
        <legend>Login progress</legend>
        <label>
          Total login count <small>Rewards start at day 100</small>
          {onTotalLoginsChange ? (
            <ForecastCountInput
              name="cumulativeLoginCount"
              required
              amount={profile?.cumulativeLoginCount ?? defaultTotalLoginCount}
              onSave={onTotalLoginsChange}
              {...fieldAttributes("cumulativeLoginCount")}
            />
          ) : (
            <input
              type="number"
              name="cumulativeLoginCount"
              min="0"
              step="1"
              inputMode="numeric"
              required
              defaultValue={
                profile?.cumulativeLoginCount ?? defaultTotalLoginCount
              }
              {...fieldAttributes("cumulativeLoginCount")}
            />
          )}
          {fieldError("cumulativeLoginCount")}
        </label>

        <label>
          Current consecutive login day
          <small>
            Optional. Without this, the seven-day cycle is estimated from your
            total login count.
          </small>
          <select
            name="consecutiveLoginDay"
            {...(onConsecutiveLoginDayChange
              ? {
                  value: profile?.consecutiveLoginDay ?? "",
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                    onConsecutiveLoginDayChange(
                      event.target.value ? Number(event.target.value) : null,
                    ),
                }
              : { defaultValue: profile?.consecutiveLoginDay ?? "" })}
            {...fieldAttributes("consecutiveLoginDay")}
          >
            <LoginDayOptions />
          </select>
          {fieldError("consecutiveLoginDay")}
        </label>
      </fieldset>

      <fieldset className="timeline-form-group">
        <legend>Recurring income</legend>
        <label className="timeline-profile-checkbox">
          <input
            type="checkbox"
            name="includeMonthlyManaPrismTickets"
            {...(onMonthlyTicketsChange
              ? {
                  checked: profile?.includeMonthlyManaPrismTickets ?? true,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                    onMonthlyTicketsChange(event.target.checked),
                }
              : {
                  defaultChecked:
                    profile?.includeMonthlyManaPrismTickets ?? true,
                })}
          />
          <span>
            Include all{" "}
            {recurringIncomeRules.monthlyManaPrismExchange.maximumTickets}{" "}
            monthly Mana Prism tickets
            <small>
              {" "}
              Costs{" "}
              {recurringIncomeRules.monthlyManaPrismExchange.maximumTickets *
                recurringIncomeRules.monthlyManaPrismExchange
                  .manaPrismCostEach}{" "}
              Mana Prisms in total.
            </small>
          </span>
        </label>

        <label className="timeline-profile-checkbox">
          <input
            type="checkbox"
            name="includeWeeklyMasterMissions"
            {...(onWeeklyMissionsChange
              ? {
                  checked: profile?.includeWeeklyMasterMissions ?? true,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                    onWeeklyMissionsChange(event.target.checked),
                }
              : {
                  defaultChecked: profile?.includeWeeklyMasterMissions ?? true,
                })}
          />
          Include all weekly Master Mission fragments
        </label>
      </fieldset>
      {settingsOnly ? (
        <label>
          Reserve pulls
          {onReservePullsChange ? (
            <ForecastCountInput
              name="reservePulls"
              amount={profile?.reservePulls ?? 0}
              onSave={onReservePullsChange}
              {...fieldAttributes("reservePulls")}
            />
          ) : (
            <input
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              name="reservePulls"
              defaultValue={profile?.reservePulls ?? 0}
              {...fieldAttributes("reservePulls")}
            />
          )}
          <small>Use 0 to turn the reserve warning off.</small>
          {fieldError("reservePulls")}
        </label>
      ) : null}

      {error ? (
        <p className="timeline-form-error" role="alert">
          {error}
        </p>
      ) : null}

      {!settingsOnly ? (
        <div className="timeline-form-actions">
          <button type="submit">Save balances</button>
          {profile ? (
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
