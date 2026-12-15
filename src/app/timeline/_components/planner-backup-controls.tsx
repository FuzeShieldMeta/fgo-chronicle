"use client";

import { useRef, useState } from "react";
import {
  plannerStatePayloadSchema,
  prettyPlannerStateJson,
  type PlannerStatePayload,
} from "../_lib/planner-state";
import { formatCalendarDay } from "../_lib/schedule-date";

const maxBackupFileBytes = 2 * 1024 * 1024;

function backupFileName(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `fgo-chronicle-planner-${year}-${month}-${day}.json`;
}

export function PlannerBackupControls({
  payload,
  onRestore,
  onReset,
  signedIn = false,
}: {
  payload: PlannerStatePayload;
  onRestore: (payload: PlannerStatePayload) => void;
  onReset?: () => void;
  signedIn?: boolean;
}) {
  const [pending, setPending] = useState<PlannerStatePayload | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const importRequest = useRef(0);

  function download() {
    const blob = new Blob([prettyPlannerStateJson(payload)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName();
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function readBackup(file: File) {
    const request = ++importRequest.current;
    setPending(null);
    setConfirmingReset(false);
    setNotice("");
    setError(false);
    if (file.size > maxBackupFileBytes) {
      setError(true);
      setNotice("This backup file is too large (maximum 2 MB).");
      return;
    }
    try {
      const raw: unknown = JSON.parse(await file.text());
      if (request !== importRequest.current) return;
      const backup = plannerStatePayloadSchema.parse(raw);
      if (
        new Set(backup.summonSessions.map(({ id }) => id)).size !==
        backup.summonSessions.length
      ) {
        throw new Error("Duplicate summon plans");
      }
      if (
        new Set(backup.wishlist.map(({ key }) => key)).size !==
        backup.wishlist.length
      ) {
        throw new Error("Duplicate wishlist items");
      }
      setPending(backup);
    } catch {
      if (request !== importRequest.current) return;
      setError(true);
      setNotice("This file is not a valid FGO Chronicle planner backup.");
    }
  }

  const pendingRewardOverrideCount = pending
    ? Object.keys(pending.rewardPreferences.includedByRewardId).length
    : 0;
  const pendingGssrRatingCount = pending
    ? Object.keys(pending.gssrRatings).length
    : 0;
  const pendingDestinyLineupCount = pending
    ? Object.values(pending.destinyOrderPicks).filter(
        (picks) => Object.keys(picks).length > 0,
      ).length
    : 0;

  return (
    <div className="timeline-backup-actions">
      <div className="timeline-backup-button-row">
        <button
          type="button"
          className="timeline-tonal-button"
          onClick={download}
        >
          Export JSON
        </button>
        <label className="timeline-tonal-button timeline-file-button">
          Import JSON
          <input
            type="file"
            className="sr-only"
            accept=".json,application/json"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void readBackup(file);
            }}
          />
        </label>
        {onReset ? (
          <button
            type="button"
            className="timeline-tonal-button timeline-danger-button"
            onClick={() => {
              setPending(null);
              setNotice("");
              setError(false);
              setConfirmingReset(true);
            }}
          >
            Reset planner
          </button>
        ) : null}
      </div>
      {notice ? <p role={error ? "alert" : "status"}>{notice}</p> : null}
      {confirmingReset && onReset ? (
        <div
          className="timeline-details-message"
          role="alertdialog"
          aria-label="Confirm planner reset"
        >
          <p>
            Reset all planner data on this device? This clears your starting
            balances, saved summon plans, wishlist items, reward overrides, GSSR
            ratings, and Destiny Order picks.
            {signedIn
              ? " Your synced cloud copy will also be cleared so old data does not return on the next sync."
              : ""}
          </p>
          <div className="timeline-form-actions">
            <button
              type="button"
              className="timeline-tonal-button timeline-danger-button"
              onClick={() => {
                onReset();
                setConfirmingReset(false);
                setError(false);
                setNotice(
                  signedIn
                    ? "Planner data cleared on this device and queued to clear cloud sync."
                    : "Planner data cleared.",
                );
              }}
            >
              Confirm reset
            </button>
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => setConfirmingReset(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {pending ? (
        <div className="timeline-details-message">
          <p>
            Replace the planner on this device? This file contains{" "}
            {pending.summonSessions.length} saved{" "}
            {pending.summonSessions.length === 1 ? "summon" : "summons"},{" "}
            {pendingRewardOverrideCount} reward{" "}
            {pendingRewardOverrideCount === 1 ? "override" : "overrides"}, and{" "}
            {pending.wishlist.length} wishlist{" "}
            {pending.wishlist.length === 1 ? "item" : "items"}
            {pendingGssrRatingCount > 0 || pendingDestinyLineupCount > 0
              ? `, ${pendingGssrRatingCount} GSSR ${pendingGssrRatingCount === 1 ? "rating" : "ratings"}, and ${pendingDestinyLineupCount} Destiny Order ${pendingDestinyLineupCount === 1 ? "lineup" : "lineups"}`
              : ""}
            .
          </p>
          {pending.profile ? (
            <p className="summon-helper-text">
              Starting balance:{" "}
              {pending.profile.snapshot.balances.SAINT_QUARTZ.toLocaleString(
                "en",
              )}{" "}
              SQ ·{" "}
              {pending.profile.snapshot.balances.SUMMON_TICKET.toLocaleString(
                "en",
              )}{" "}
              {pending.profile.snapshot.balances.SUMMON_TICKET === 1
                ? "ticket"
                : "tickets"}{" "}
              (from {formatCalendarDay(pending.profile.snapshot.effectiveDate)})
            </p>
          ) : null}
          <div className="timeline-form-actions">
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => {
                onRestore(pending);
                setPending(null);
                setNotice("Planner restored.");
              }}
            >
              Replace planner
            </button>
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
