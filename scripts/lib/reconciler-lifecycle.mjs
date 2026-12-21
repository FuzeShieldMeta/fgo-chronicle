import { safeSyncFailure } from "./event-schedule-monitoring.mjs";

/**
 * Acquire a transaction-scoped PostgreSQL advisory lock, throwing if another
 * synchronisation holds the same lock ID.
 * @param {Record<string, any>} transaction
 * @param {number} lockId
 * @param {string} busyMessage
 */
export async function acquireReconcilerLock(transaction, lockId, busyMessage) {
  if (!Number.isSafeInteger(lockId)) {
    throw new RangeError("Advisory lock ID must be a safe integer.");
  }
  const [lock] = await transaction.$queryRawUnsafe(
    `SELECT pg_try_advisory_xact_lock(${lockId}) AS acquired`,
  );
  if (!lock?.acquired) {
    throw new Error(busyMessage);
  }
}

/**
 * Persist a sanitised FAILED SyncRun audit update, wrapping secondary audit
 * errors in an AggregateError without masking the original failure.
 * @param {Record<string, any>} db
 * @param {string} syncRunId
 * @param {unknown} error
 * @param {string} auditFailureMessage
 * @param {{ markRecorded?: boolean }} [options]
 */
export async function recordFailedSyncRun(
  db,
  syncRunId,
  error,
  auditFailureMessage,
  options = {},
) {
  try {
    await db.syncRun.update({
      where: { id: syncRunId },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: safeSyncFailure(error),
      },
    });
  } catch (auditError) {
    throw new AggregateError([error, auditError], auditFailureMessage);
  }
  if (options.markRecorded && error && typeof error === "object") {
    Object.defineProperty(error, "syncRunFailureRecorded", {
      value: true,
      enumerable: false,
    });
  }
}
