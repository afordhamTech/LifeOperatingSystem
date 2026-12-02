import { useCallback, useEffect, useRef, useState } from "react";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { runSupabasePersistence } from "@/lib/persistence-runner";
import type { LifeAmbitionRow } from "@/lib/ambitions";
import type {
  CapabilityEvidenceRow,
  CapabilityExperimentRow,
} from "@/lib/development";
import {
  archiveDirectionRow,
  describeDirectionError,
  fetchDirection,
  upsertAmbitions,
  upsertEvidence,
  upsertExperiments,
  type DirectionData,
  type DirectionTable,
} from "@/lib/direction-persistence";
import {
  EMPTY_DIRECTION,
  LOCAL_DRAFT_USER,
  draftsOnly,
  mergeDirectionDrafts,
  removeById,
  upsertById,
} from "@/lib/direction-sync";

/**
 * Signed-out drafts, shared by both pages for the life of the tab so moving
 * between Direction and Development doesn't drop them. Memory only: a reload
 * clears them, and nothing is written to localStorage.
 */
let tabDrafts: DirectionData = EMPTY_DIRECTION;

const TABLE_KEY: Record<DirectionTable, keyof DirectionData> = {
  life_ambitions: "ambitions",
  capability_experiments: "experiments",
  capability_evidence: "evidence",
};

/**
 * Ambitions, capability experiments and evidence notes for the Direction and
 * Development pages. Signed in, rows load from Supabase and every change is
 * saved straight away. Signed out, changes stay in this tab's memory as
 * drafts and are uploaded on the next sign-in; leaving an account drops its
 * rows from memory.
 */
export function useDirectionData() {
  const {
    hasSupabaseConfig,
    isLoading: sessionLoading,
    userId,
  } = useSupabaseSession();
  const { syncStatus, syncError, setSyncStatus, setSyncError } =
    useSyncStatus("loading");
  const [data, setData] = useState<DirectionData>(() => tabDrafts);
  const [remoteReady, setRemoteReady] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const remoteLoadedRef = useRef(false);
  const dataRef = useRef<DirectionData>(tabDrafts);

  useEffect(() => {
    dataRef.current = data;
    // Only signed-out drafts outlive the page; saved rows are refetched.
    tabDrafts = draftsOnly(data);
  }, [data]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (sessionLoading) {
        setSyncStatus("loading");
        return;
      }
      remoteLoadedRef.current = false;
      setRemoteReady(false);
      setSyncError(null);
      if (!hasSupabaseConfig || !userId) {
        // Signed out: keep only drafts, never a previous account's rows.
        setData(current => draftsOnly(current));
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return;
      }
      setSyncStatus("loading");
      try {
        const remote = await fetchDirection(userId);
        if (!active) return;
        const { data: merged, upload } = mergeDirectionDrafts(
          remote,
          draftsOnly(dataRef.current),
          userId
        );
        // Parents before children, so the owner-scoped foreign keys hold.
        await upsertAmbitions(userId, upload.ambitions);
        await upsertExperiments(userId, upload.experiments);
        await upsertEvidence(userId, upload.evidence);
        if (!active) return;
        tabDrafts = EMPTY_DIRECTION;
        setData(merged);
        remoteLoadedRef.current = true;
        setRemoteReady(true);
        setSyncStatus("saved");
      } catch (error) {
        if (!active) return;
        setSyncError(describeDirectionError(error));
        setSyncStatus("error");
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [
    hasSupabaseConfig,
    reloadKey,
    sessionLoading,
    setSyncError,
    setSyncStatus,
    userId,
  ]);

  const persist = useCallback(
    async <T>(
      operation: (uid: string) => Promise<T>
    ): Promise<{ ok: boolean; data?: T }> => {
      if (!userId) {
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return { ok: true };
      }
      setSyncStatus("saving");
      setSyncError(null);
      const result = await runSupabasePersistence({
        hasSupabaseConfig,
        userId,
        hasLoadedRemote: remoteLoadedRef.current,
        operation: () => operation(userId),
      });
      setSyncStatus(result.status);
      if (!result.ok) {
        setSyncError(result.error);
        return { ok: false };
      }
      return { ok: true, data: result.data };
    },
    [hasSupabaseConfig, setSyncError, setSyncStatus, userId]
  );

  const saveAmbitions = useCallback(
    async (rows: LifeAmbitionRow[]) => {
      setData(current => ({
        ...current,
        ambitions: upsertById(current.ambitions, rows),
      }));
      const result = await persist(uid => upsertAmbitions(uid, rows));
      const saved = result.data;
      if (saved?.length) {
        setData(current => ({
          ...current,
          ambitions: upsertById(current.ambitions, saved),
        }));
      }
      return result.ok;
    },
    [persist]
  );

  const saveExperiments = useCallback(
    async (rows: CapabilityExperimentRow[]) => {
      setData(current => ({
        ...current,
        experiments: upsertById(current.experiments, rows),
      }));
      const result = await persist(uid => upsertExperiments(uid, rows));
      const saved = result.data;
      if (saved?.length) {
        setData(current => ({
          ...current,
          experiments: upsertById(current.experiments, saved),
        }));
      }
      return result.ok;
    },
    [persist]
  );

  const saveEvidence = useCallback(
    async (rows: CapabilityEvidenceRow[]) => {
      setData(current => ({
        ...current,
        evidence: upsertById(current.evidence, rows),
      }));
      const result = await persist(uid => upsertEvidence(uid, rows));
      const saved = result.data;
      if (saved?.length) {
        setData(current => ({
          ...current,
          evidence: upsertById(current.evidence, saved),
        }));
      }
      return result.ok;
    },
    [persist]
  );

  /**
   * Soft delete. The row leaves the page; the database keeps it archived.
   * An experiment's notes leave with it, so no note is left pointing at it.
   */
  const archive = useCallback(
    async (table: DirectionTable, id: string) => {
      const key = TABLE_KEY[table];
      setData(current => ({
        ...current,
        [key]: removeById(current[key] as { id: string }[], id),
        ...(table === "capability_experiments"
          ? { evidence: current.evidence.filter(row => row.experiment_id !== id) }
          : {}),
      }));
      const result = await persist(uid =>
        archiveDirectionRow(table, uid, id, new Date().toISOString())
      );
      return result.ok;
    },
    [persist]
  );

  const retry = useCallback(() => setReloadKey(key => key + 1), []);

  const isSignedIn = Boolean(userId);
  const draftCount = isSignedIn
    ? 0
    : data.ambitions.length + data.experiments.length + data.evidence.length;
  return {
    data,
    /** Signed-out rows kept in this tab until sign-in. */
    draftCount,
    syncStatus,
    syncError,
    isSignedIn,
    /** False while a signed-in load is pending or failed, so edits can't race it. */
    canEdit: !sessionLoading && (!userId || remoteReady),
    isLoading: sessionLoading || (isSignedIn && !remoteReady && syncStatus === "loading"),
    hasSupabaseConfig,
    /** The user_id new rows should carry. */
    ownerId: userId ?? LOCAL_DRAFT_USER,
    retry,
    saveAmbitions,
    saveExperiments,
    saveEvidence,
    archive,
  };
}

export type DirectionStore = ReturnType<typeof useDirectionData>;
