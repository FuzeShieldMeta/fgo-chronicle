"use client";

import { useEffect, useRef, useState } from "react";

import {
  clearPlannerSyncMarker,
  createEmptyPlannerStatePayload,
  hashPlannerState,
  hasMeaningfulPlannerData,
  loadAnyPlannerSyncMarker,
  loadPlannerLocalOwner,
  loadPlannerSyncMarker,
  reconcilePlannerCopies,
  savePlannerLocalOwner,
  savePlannerSyncMarker,
  type PlannerCloudSnapshot,
  type PlannerStatePayload,
  type PlannerSyncMarker,
} from "~/app/timeline/_lib/planner-state";
import { clearPlannerMirror } from "~/app/timeline/_lib/planner-storage-mirror";
import { api } from "~/trpc/react";

export type PlannerSyncStatus =
  "LOCAL" | "LOADING" | "SAVING" | "SAVED" | "LOCAL_ONLY" | "CONFLICT";

export type PlannerSyncConflict = {
  cloud: PlannerCloudSnapshot;
  open: boolean;
};

function isConflictError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "data" in error &&
    (error as { data?: { code?: unknown } }).data?.code === "CONFLICT"
  );
}

export function usePlannerStateSync({
  userId,
  localReady,
  payload,
  replaceLocal,
}: {
  userId: string | null;
  localReady: boolean;
  payload: PlannerStatePayload;
  replaceLocal: (payload: PlannerStatePayload) => void;
}) {
  const [status, setStatus] = useState<PlannerSyncStatus>(
    userId ? "LOADING" : "LOCAL",
  );
  const [conflict, setConflict] = useState<PlannerSyncConflict | null>(null);
  const [hasPendingLocalEdits, setHasPendingLocalEdits] = useState(false);
  const reconciledUserRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<PlannerSyncMarker | null>(null);
  const lastFailedHashRef = useRef<string | null>(null);
  const suspendedRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const payloadRef = useRef(payload);
  const replaceLocalRef = useRef(replaceLocal);
  payloadRef.current = payload;
  replaceLocalRef.current = replaceLocal;

  const cloudQuery = api.plannerState.get.useQuery(undefined, {
    enabled: Boolean(userId && localReady),
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const saveMutation = api.plannerState.save.useMutation();

  async function rememberSnapshot(
    activeUserId: string,
    snapshot: PlannerCloudSnapshot,
  ) {
    const marker = {
      version: 1,
      userId: activeUserId,
      revision: snapshot.revision,
      payloadHash: await hashPlannerState(snapshot.payload),
    } as const;
    savePlannerSyncMarker(window.localStorage, marker);
    savePlannerLocalOwner(window.localStorage, activeUserId);
    lastSyncedRef.current = marker;
    setHasPendingLocalEdits(false);
  }

  async function showLatestConflict(activeUserId: string) {
    try {
      const result = await cloudQuery.refetch();
      if (result.isError || !result.data) {
        setStatus("LOCAL_ONLY");
        return;
      }
      const [localHash, cloudHash] = await Promise.all([
        hashPlannerState(payloadRef.current),
        hashPlannerState(result.data.payload),
      ]);
      if (localHash === cloudHash) {
        await rememberSnapshot(activeUserId, result.data);
        lastFailedHashRef.current = null;
        setConflict(null);
        setStatus("SAVED");
        return;
      }
      setConflict({ cloud: result.data, open: true });
      setStatus("CONFLICT");
    } catch {
      setStatus("LOCAL_ONLY");
    }
  }

  async function saveCloud(
    activeUserId: string,
    localPayload: PlannerStatePayload,
    expectedRevision: number | null,
  ) {
    setStatus("SAVING");
    try {
      const saved = await saveMutation.mutateAsync({
        payload: localPayload,
        expectedRevision,
      });
      await rememberSnapshot(activeUserId, saved);
      lastFailedHashRef.current = null;
      setConflict(null);
      setStatus("SAVED");
    } catch (error) {
      if (isConflictError(error)) {
        await showLatestConflict(activeUserId);
      } else {
        try {
          lastFailedHashRef.current = await hashPlannerState(localPayload);
        } catch {
          lastFailedHashRef.current = null;
        }
        setStatus("LOCAL_ONLY");
      }
    }
  }
  const saveCloudRef = useRef(saveCloud);
  saveCloudRef.current = saveCloud;

  useEffect(() => {
    if (!userId) {
      reconciledUserRef.current = null;
      lastSyncedRef.current = null;
      setConflict(null);
      setStatus("LOCAL");
      return;
    }
    if (!localReady || !cloudQuery.isSuccess) {
      if (cloudQuery.isError) setStatus("LOCAL_ONLY");
      else setStatus("LOADING");
      return;
    }
    if (reconciledUserRef.current === userId) return;
    reconciledUserRef.current = userId;

    let cancelled = false;
    void (async () => {
      const localPayload = payloadRef.current;
      const cloud = cloudQuery.data;
      const localHash = await hashPlannerState(localPayload);
      const cloudHash = cloud ? await hashPlannerState(cloud.payload) : null;
      const anyMarker = loadAnyPlannerSyncMarker(window.localStorage);
      const localOwnerUserId =
        loadPlannerLocalOwner(window.localStorage) ?? anyMarker?.userId ?? null;
      const marker = anyMarker?.userId === userId ? anyMarker : null;
      if (cancelled) return;
      lastSyncedRef.current = marker;

      const decision = reconcilePlannerCopies({
        localMeaningful: hasMeaningfulPlannerData(localPayload),
        localHash,
        cloud,
        cloudHash,
        marker,
        localOwnerUserId,
        userId,
      });

      if (decision.action === "IDLE") {
        savePlannerLocalOwner(window.localStorage, userId);
        setHasPendingLocalEdits(false);
        setStatus("SAVED");
      } else if (decision.action === "CLEAR_LOCAL") {
        replaceLocalRef.current(createEmptyPlannerStatePayload());
        clearPlannerSyncMarker(window.localStorage);
        savePlannerLocalOwner(window.localStorage, userId);
        void clearPlannerMirror();
        lastSyncedRef.current = null;
        if (!cancelled) {
          setConflict(null);
          setHasPendingLocalEdits(false);
          setStatus("SAVED");
        }
      } else if (decision.action === "ACCEPT_CLOUD") {
        if (cloud) await rememberSnapshot(userId, cloud);
        if (!cancelled) setStatus("SAVED");
      } else if (decision.action === "USE_CLOUD") {
        if (!cloud) return;
        replaceLocalRef.current(cloud.payload);
        await rememberSnapshot(userId, cloud);
        if (!cancelled) setStatus("SAVED");
      } else if (decision.action === "UPLOAD") {
        await saveCloudRef.current(
          userId,
          localPayload,
          decision.expectedRevision,
        );
      } else if (cloud) {
        setConflict({ cloud, open: true });
        setStatus("CONFLICT");
      }
    })().catch(() => {
      if (!cancelled) setStatus("LOCAL_ONLY");
    });

    return () => {
      cancelled = true;
    };
  }, [
    cloudQuery.data,
    cloudQuery.dataUpdatedAt,
    cloudQuery.isError,
    cloudQuery.isSuccess,
    localReady,
    userId,
  ]);

  useEffect(() => {
    if (
      !userId ||
      !localReady ||
      suspendedRef.current ||
      reconciledUserRef.current !== userId ||
      (status !== "SAVED" && status !== "LOCAL_ONLY")
    )
      return;

    let cancelled = false;
    void hashPlannerState(payloadRef.current)
      .then((localHash) => {
        if (cancelled || suspendedRef.current) return;
        const marker =
          lastSyncedRef.current ??
          loadPlannerSyncMarker(window.localStorage, userId);
        const isDirty = marker
          ? marker.payloadHash !== localHash
          : hasMeaningfulPlannerData(payloadRef.current);
        setHasPendingLocalEdits(isDirty);
      })
      .catch(() => undefined);

    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void (async () => {
        if (
          cancelled ||
          suspendedRef.current ||
          reconciledUserRef.current !== userId
        ) {
          return;
        }
        const localPayload = payloadRef.current;
        const localHash = await hashPlannerState(localPayload);
        if (
          cancelled ||
          suspendedRef.current ||
          reconciledUserRef.current !== userId
        ) {
          return;
        }
        if (
          status === "LOCAL_ONLY" &&
          lastFailedHashRef.current === localHash
        ) {
          return;
        }
        const storedMarker = loadPlannerSyncMarker(window.localStorage, userId);
        if (
          storedMarker &&
          (!lastSyncedRef.current ||
            storedMarker.revision >= lastSyncedRef.current.revision)
        ) {
          lastSyncedRef.current = storedMarker;
        }
        const marker = lastSyncedRef.current;
        if (!hasMeaningfulPlannerData(localPayload)) {
          // Never auto-upload an empty payload (e.g. after sign-out in this or another tab).
          // Explicit resets use syncReset() directly.
          if (!storedMarker) {
            lastSyncedRef.current = null;
          }
          setHasPendingLocalEdits(false);
          if (!marker && status === "LOCAL_ONLY") setStatus("SAVED");
          return;
        }
        if (marker?.payloadHash === localHash) {
          setHasPendingLocalEdits(false);
          if (status === "LOCAL_ONLY") setStatus("SAVED");
          return;
        }
        savePlannerLocalOwner(window.localStorage, userId);
        await saveCloudRef.current(
          userId,
          localPayload,
          marker?.revision ?? null,
        );
      })().catch(() => {
        if (!cancelled) setStatus("LOCAL_ONLY");
      });
    }, 700);
    autosaveTimerRef.current = timer;
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
    };
  }, [localReady, payload, status, userId]);

  async function retrySync() {
    if (
      !userId ||
      !localReady ||
      suspendedRef.current ||
      status === "SAVING" ||
      status === "LOADING"
    ) {
      return;
    }
    lastFailedHashRef.current = null;
    if (reconciledUserRef.current !== userId) {
      setStatus("LOADING");
      try {
        const result = await cloudQuery.refetch();
        if (result.isError || !result.isSuccess) {
          setStatus("LOCAL_ONLY");
        }
      } catch {
        setStatus("LOCAL_ONLY");
      }
      return;
    }
    const localPayload = payloadRef.current;
    const storedMarker = loadPlannerSyncMarker(window.localStorage, userId);
    const marker = storedMarker ?? lastSyncedRef.current;
    const localHash = await hashPlannerState(localPayload);
    if (marker?.payloadHash === localHash) {
      setHasPendingLocalEdits(false);
      setStatus("SAVED");
      return;
    }
    if (!hasMeaningfulPlannerData(localPayload) && !storedMarker) {
      setHasPendingLocalEdits(false);
      return;
    }
    await saveCloud(userId, localPayload, marker?.revision ?? null);
  }
  const retrySyncRef = useRef(retrySync);
  retrySyncRef.current = retrySync;

  useEffect(() => {
    if (!userId || status !== "LOCAL_ONLY") return;
    const onOnline = () => {
      void retrySyncRef.current();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [status, userId]);

  async function keepCloudCopy() {
    if (!userId || !conflict) return;
    try {
      replaceLocalRef.current(conflict.cloud.payload);
      await rememberSnapshot(userId, conflict.cloud);
      setConflict(null);
      setStatus("SAVED");
    } catch {
      setStatus("LOCAL_ONLY");
    }
  }

  async function keepDeviceCopy() {
    if (!userId || !conflict) return;
    await saveCloud(userId, payloadRef.current, conflict.cloud.revision);
  }

  async function resolveLatestRevision(): Promise<number | null> {
    try {
      const latest = await cloudQuery.refetch();
      if (latest.isSuccess) {
        return latest.data?.revision ?? null;
      }
    } catch {
      // Fall back to known revision below.
    }
    const storedMarker = userId
      ? loadPlannerSyncMarker(window.localStorage, userId)
      : null;
    return (
      conflict?.cloud.revision ??
      storedMarker?.revision ??
      lastSyncedRef.current?.revision ??
      null
    );
  }

  async function syncReset(emptyPayload: PlannerStatePayload) {
    if (!userId) return;
    lastFailedHashRef.current = null;
    const expectedRevision = await resolveLatestRevision();
    await saveCloud(userId, emptyPayload, expectedRevision);
  }

  async function syncRestored(restoredPayload: PlannerStatePayload) {
    if (!userId) return;
    lastFailedHashRef.current = null;
    const expectedRevision = await resolveLatestRevision();
    await saveCloud(userId, restoredPayload, expectedRevision);
  }

  const hasUnsyncedChanges = Boolean(
    userId &&
    (status === "SAVING" ||
      status === "LOCAL_ONLY" ||
      status === "CONFLICT" ||
      hasPendingLocalEdits),
  );

  function suspendSync() {
    suspendedRef.current = true;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }

  function resumeSync() {
    suspendedRef.current = false;
  }

  return {
    status,
    conflict,
    hasUnsyncedChanges,
    dismissConflict: () =>
      setConflict((current) => (current ? { ...current, open: false } : null)),
    openConflict: () =>
      setConflict((current) => (current ? { ...current, open: true } : null)),
    keepCloudCopy,
    keepDeviceCopy,
    retrySync,
    syncReset,
    syncRestored,
    suspendSync,
    resumeSync,
  };
}
