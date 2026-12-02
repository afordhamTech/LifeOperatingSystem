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
  isDraftRow,
  mergeDirectionDrafts,
  removeById,
  rollbackById,
  upsertById,
} from "@/lib/direction-sync";

/**
 * Signed-out drafts, shared by both pages for the life of the tab so moving
 * between Direction and Development doesn't drop them. Memory only: a reload
 * clears them, and nothing is written to localStorage.
 */
let tabDrafts: DirectionData = EMPTY_DIRECTION;

/**
 * Drafts already uploaded to an account during a sign-in. Kept for the tab, so
 * no page (including one mounted while the upload ran) treats them as drafts
 * again and uploads them into a different account.
 */
const uploadedDraftIds = new Set<string>();

/** The drafts in a snapshot that still need uploading. */
function pendingDrafts(data: DirectionData): DirectionData {
  const drafts = draftsOnly(data);
  if (!uploadedDraftIds.size) return drafts;
  const pending = <T extends { id: string }>(rows: T[]) =>
    rows.filter(row => !uploadedDraftIds.has(row.id));
  return {
    ambitions: pending(drafts.ambitions),
    experiments: pending(drafts.experiments),
    evidence: pending(drafts.evidence),
  };
}

const TABLE_KEY: Record<DirectionTable, keyof DirectionData> = {
  life_ambitions: "ambitions",
  capability_experiments: "experiments",
  capability_evidence: "evidence",
};

type DirectionKey = keyof DirectionData;
type AnyRow = { id: string; user_id: string };

function allRows(data: DirectionData): AnyRow[] {
  return [...data.ambitions, ...data.experiments, ...data.evidence];
}

function rowsOf(data: DirectionData, key: DirectionKey): AnyRow[] {
  return data[key] as AnyRow[];
}

function withRows(data: DirectionData, key: DirectionKey, rows: AnyRow[]): DirectionData {
  return { ...data, [key]: rows };
}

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
  /** The last version of each row the database confirmed, for rollbacks. */
  const confirmedRef = useRef(new Map<string, AnyRow>());

  useEffect(() => {
    dataRef.current = data;
    // Only signed-out drafts outlive the page; saved rows are refetched.
    tabDrafts = pendingDrafts(data);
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
        confirmedRef.current = new Map();
        setData(current => pendingDrafts(current));
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return;
      }
      setSyncStatus("loading");
      try {
        const remote = await fetchDirection(userId);
        if (!active) return;
        const { data: merged, upload } = mergeDirectionDrafts(
          remote,
          pendingDrafts(dataRef.current),
          userId
        );
        // Once a step commits, its drafts belong to this account. Re-own them
        // straight away, even if the load was cancelled or a later step
        // fails, so they are never uploaded again (and never into another
        // account, which RLS would reject on every retry).
        const markUploaded = (key: DirectionKey, rows: readonly AnyRow[]) => {
          const ids = new Set(rows.map(row => row.id));
          if (!ids.size) return;
          for (const id of ids) uploadedDraftIds.add(id);
          const reown = (source: DirectionData) =>
            withRows(
              source,
              key,
              rowsOf(source, key).map(row =>
                ids.has(row.id) && isDraftRow(row) ? { ...row, user_id: userId } : row
              )
            );
          tabDrafts = pendingDrafts(tabDrafts);
          setData(current =>
            active
              ? reown(current)
              : withRows(
                  current,
                  key,
                  rowsOf(current, key).filter(row => !(ids.has(row.id) && isDraftRow(row)))
                )
          );
        };
        // Parents before children, so the owner-scoped foreign keys hold.
        await upsertAmbitions(userId, upload.ambitions);
        markUploaded("ambitions", upload.ambitions);
        await upsertExperiments(userId, upload.experiments);
        markUploaded("experiments", upload.experiments);
        await upsertEvidence(userId, upload.evidence);
        markUploaded("evidence", upload.evidence);
        if (!active) return;
        tabDrafts = EMPTY_DIRECTION;
        confirmedRef.current = new Map(allRows(merged).map(row => [row.id, row]));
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

  /**
   * Shows the change straight away, then saves it. If the save fails, the
   * page goes back to what is actually stored, so it never shows a change
   * that a reload would undo.
   */
  const saveRows = useCallback(
    async <T extends AnyRow>(
      key: DirectionKey,
      rows: T[],
      upsert: (uid: string, rows: T[]) => Promise<T[]>
    ) => {
      const attempted = new Map<string, AnyRow>(rows.map(row => [row.id, row]));
      setData(current => withRows(current, key, upsertById(rowsOf(current, key), rows)));
      const result = await persist(uid => upsert(uid, rows));
      if (!result.ok) {
        setData(current =>
          withRows(
            current,
            key,
            rollbackById(rowsOf(current, key), attempted, confirmedRef.current)
          )
        );
        return false;
      }
      const saved = result.data;
      if (userId) {
        for (const row of saved?.length ? saved : rows) {
          confirmedRef.current.set(row.id, row);
        }
      }
      if (saved?.length) {
        setData(current => withRows(current, key, upsertById(rowsOf(current, key), saved)));
      }
      return true;
    },
    [persist, userId]
  );

  const saveAmbitions = useCallback(
    (rows: LifeAmbitionRow[]) => saveRows("ambitions", rows, upsertAmbitions),
    [saveRows]
  );

  const saveExperiments = useCallback(
    (rows: CapabilityExperimentRow[]) => saveRows("experiments", rows, upsertExperiments),
    [saveRows]
  );

  const saveEvidence = useCallback(
    (rows: CapabilityEvidenceRow[]) => saveRows("evidence", rows, upsertEvidence),
    [saveRows]
  );

  /**
   * Soft delete. The row leaves the page; the database keeps it archived.
   * An experiment's notes leave with it, so no note is left pointing at it.
   * If the save fails, the row and its notes come back.
   */
  const archive = useCallback(
    async (table: DirectionTable, id: string) => {
      const key = TABLE_KEY[table];
      const removed = rowsOf(dataRef.current, key).filter(row => row.id === id);
      const removedNotes =
        table === "capability_experiments"
          ? dataRef.current.evidence.filter(row => row.experiment_id === id)
          : [];
      setData(current => ({
        ...withRows(current, key, removeById(rowsOf(current, key), id)),
        ...(table === "capability_experiments"
          ? { evidence: current.evidence.filter(row => row.experiment_id !== id) }
          : {}),
      }));
      const result = await persist(uid =>
        archiveDirectionRow(table, uid, id, new Date().toISOString())
      );
      if (!result.ok) {
        // Put back what was removed, as last saved, unless it is back already.
        const missing = <T extends AnyRow>(list: readonly T[], rows: readonly T[]) =>
          rows
            .filter(row => !list.some(existing => existing.id === row.id))
            .map(row => (confirmedRef.current.get(row.id) as T | undefined) ?? row);
        setData(current => {
          const restored = withRows(
            current,
            key,
            upsertById(rowsOf(current, key), missing(rowsOf(current, key), removed))
          );
          return removedNotes.length
            ? {
                ...restored,
                evidence: upsertById(
                  restored.evidence,
                  missing(restored.evidence, removedNotes)
                ),
              }
            : restored;
        });
      } else {
        confirmedRef.current.delete(id);
        for (const note of removedNotes) confirmedRef.current.delete(note.id);
      }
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
