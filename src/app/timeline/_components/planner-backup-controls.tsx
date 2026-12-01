"use client";

import { useRef, useState } from "react";
import {
  canonicalPlannerStateJson,
  plannerStatePayloadSchema,
  type PlannerStatePayload,
} from "../_lib/planner-state";

const maxBackupFileBytes = 2 * 1024 * 1024;

export function PlannerBackupControls({
  payload,
  onRestore,
}: {
  payload: PlannerStatePayload;
  onRestore: (payload: PlannerStatePayload) => void;
}) {
  const [pending, setPending] = useState<PlannerStatePayload | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const importRequest = useRef(0);

  function download() {
    const blob = new Blob([canonicalPlannerStateJson(payload)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "fgo-chronicle-planner.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function readBackup(file: File) {
    const request = ++importRequest.current;
    setPending(null);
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
      setPending(backup);
    } catch {
      if (request !== importRequest.current) return;
      setError(true);
      setNotice("This file is not a valid FGO Chronicle planner backup.");
    }
  }

  return (
    <div className="timeline-backup-actions">
      <button
        type="button"
        className="timeline-tonal-button"
        onClick={download}
      >
        Export JSON
      </button>
      <label className="summon-field">
        Import JSON
        <input
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void readBackup(file);
          }}
        />
      </label>
      {notice ? <p role={error ? "alert" : "status"}>{notice}</p> : null}
      {pending ? (
        <div className="timeline-details-message">
          <p>
            Replace the planner on this device? This file contains{" "}
            {pending.summonSessions.length} saved summons and{" "}
            {Object.keys(pending.rewardPreferences.includedByRewardId).length}{" "}
            reward overrides.
          </p>
          <div className="timeline-form-actions">
            <button
              type="button"
              onClick={() => {
                onRestore(pending);
                setPending(null);
                setNotice("Planner restored.");
              }}
            >
              Replace planner
            </button>
            <button type="button" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
