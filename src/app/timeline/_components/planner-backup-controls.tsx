"use client";

import { useEffect, useRef, useState } from "react";
import {
  plannerStatePayloadSchema,
  prettyPlannerStateJson,
  type PlannerStatePayload,
} from "../_lib/planner-state";
import {
  isPersistentStorageSupported,
  isPlannerStoragePersisted,
  requestPersistentPlannerStorage,
} from "../_lib/planner-storage-mirror";
import { formatCalendarDay } from "../_lib/schedule-date";

type StoragePersistenceState =
  | "unsupported"
  | "checking"
  | "standard"
  | "requesting"
  | "persisted"
  | "declined";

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
  const [showPersistenceInfo, setShowPersistenceInfo] = useState(false);
  const [persistence, setPersistence] =
    useState<StoragePersistenceState>("unsupported");
  const importRequest = useRef(0);

  useEffect(() => {
    if (!isPersistentStorageSupported()) return;
    let cancelled = false;
    setPersistence("checking");
    void isPlannerStoragePersisted().then((persisted) => {
      if (cancelled) return;
      setPersistence(persisted ? "persisted" : "standard");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function protectBrowserStorage() {
    setPersistence("requesting");
    const granted = await requestPersistentPlannerStorage();
    setPersistence(granted ? "persisted" : "declined");
  }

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
      {persistence !== "unsupported" && persistence !== "checking" ? (
        <div className="timeline-backup-persistence">
          <div className="timeline-persistence-header">
            <span className="timeline-persistence-title">Browser storage</span>
            <span
              className="timeline-persistence-badge"
              data-state={
                persistence === "persisted" ? "persisted" : "standard"
              }
            >
              {persistence === "persisted" ? "Persistent" : "Standard"}
            </span>
            <button
              type="button"
              className="timeline-pull-info"
              aria-label="About persistent browser storage"
              aria-expanded={showPersistenceInfo}
              aria-controls="timeline-persistence-info"
              title="About persistent browser storage"
              onClick={() => setShowPersistenceInfo((open) => !open)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="6.5" />
                <path d="M8 7.25v4" strokeLinecap="round" />
                <circle
                  cx="8"
                  cy="4.75"
                  r="0.75"
                  fill="currentColor"
                  stroke="none"
                />
              </svg>
            </button>
          </div>
          {persistence === "standard" || persistence === "requesting" ? (
            <>
              <p className="summon-helper-text">
                Ask your browser not to automatically clear your saved planner
                data when disk space is low.
              </p>
              <button
                type="button"
                className="timeline-tonal-button"
                disabled={persistence === "requesting"}
                onClick={() => void protectBrowserStorage()}
              >
                {persistence === "requesting"
                  ? "Requesting…"
                  : "Request persistent storage"}
              </button>
            </>
          ) : persistence === "persisted" ? (
            <p className="summon-helper-text" role="status">
              Persistent storage is enabled in this browser.
            </p>
          ) : (
            <p className="summon-helper-text" role="status">
              The browser did not grant persistent storage. Sign in with Google
              or export a JSON backup to keep a safe copy.
            </p>
          )}
          {showPersistenceInfo ? (
            <div
              id="timeline-persistence-info"
              className="timeline-details-message timeline-persistence-info"
            >
              <p>
                Persistent storage tells the browser not to automatically evict
                this site&apos;s local data when disk space runs low. It does
                not prevent data loss if you manually clear site data, use
                private browsing, or switch devices.
              </p>
              <p>
                <strong>Firefox:</strong> Shows a permission prompt you can
                approve.
              </p>
              <p>
                <strong>Chrome / Edge:</strong> Decides automatically without a
                prompt, based on bookmarks, installed web app status, or regular
                visits.
              </p>
              <p>
                <strong>Safari:</strong> Mainly grants persistent storage for
                Home Screen web apps; normal tabs may still clear data after 7
                days of inactivity.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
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
