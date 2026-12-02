import { mergeLocalDraftsWithRemote } from "@/lib/local-draft-merge";
import type { DirectionData } from "@/lib/direction-persistence";

/**
 * Pure state helpers for the direction layer. Signed out, changes live only in
 * memory as drafts owned by LOCAL_DRAFT_USER (nothing goes to localStorage).
 * On sign-in, drafts are merged with the saved rows and uploaded once.
 */

export const LOCAL_DRAFT_USER = "local-draft";

export const EMPTY_DIRECTION: DirectionData = {
  ambitions: [],
  experiments: [],
  evidence: [],
};

type Row = { id: string; user_id: string; created_at: string; updated_at: string };

/** Replaces rows with the same id, appends new ones, keeps the rest. */
export function upsertById<T extends { id: string }>(
  list: readonly T[],
  rows: readonly T[]
): T[] {
  const incoming = new Map(rows.map(row => [row.id, row]));
  const next = list.map(row => incoming.get(row.id) ?? row);
  for (const row of rows) {
    if (!list.some(existing => existing.id === row.id)) next.push(row);
  }
  return next;
}

export function removeById<T extends { id: string }>(
  list: readonly T[],
  id: string
): T[] {
  return list.filter(row => row.id !== id);
}

/**
 * Undoes an optimistic change after a failed save. Only rows that are still
 * the exact objects this save wrote are touched (a later save of the same row
 * wins): each goes back to its last saved version, or is removed if it was
 * never saved.
 */
export function rollbackById<T extends { id: string }>(
  list: readonly T[],
  attempted: ReadonlyMap<string, T>,
  confirmed: ReadonlyMap<string, T>
): T[] {
  return list.flatMap(row => {
    if (attempted.get(row.id) !== row) return [row];
    const saved = confirmed.get(row.id);
    return saved ? [saved] : [];
  });
}

export function isDraftRow(row: { user_id: string }): boolean {
  return row.user_id === LOCAL_DRAFT_USER;
}

/** Only the signed-out drafts from a state snapshot. */
export function draftsOnly(data: DirectionData): DirectionData {
  return {
    ambitions: data.ambitions.filter(isDraftRow),
    experiments: data.experiments.filter(isDraftRow),
    evidence: data.evidence.filter(isDraftRow),
  };
}

export function hasDrafts(data: DirectionData): boolean {
  return (
    data.ambitions.length + data.experiments.length + data.evidence.length > 0
  );
}

function mergeTable<T extends Row>(
  remote: readonly T[],
  drafts: readonly T[],
  userId: string
): { items: T[]; upload: T[] } {
  const owned = drafts.map(row => ({ ...row, user_id: userId }));
  const { items, itemsToUpload } = mergeLocalDraftsWithRemote({
    remote: [...remote],
    local: owned,
  });
  const byOldest = (a: T, b: T) =>
    a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
  return {
    items: [...items].sort(byOldest),
    upload: [...itemsToUpload].sort(byOldest),
  };
}

/**
 * Clears draft links to rows that no longer exist, so one removed draft can't
 * make the whole sign-in upload fail on a foreign key. A link to a missing
 * ambition is dropped; a note on a missing experiment is dropped with it.
 */
export function dropDanglingDraftLinks(
  remote: DirectionData,
  drafts: DirectionData
): DirectionData {
  const ambitionIds = new Set(
    [...remote.ambitions, ...drafts.ambitions].map(row => row.id)
  );
  const experimentIds = new Set(
    [...remote.experiments, ...drafts.experiments].map(row => row.id)
  );
  return {
    ambitions: drafts.ambitions.map(row =>
      row.revised_from_id && !ambitionIds.has(row.revised_from_id)
        ? { ...row, revised_from_id: null }
        : row
    ),
    experiments: drafts.experiments.map(row =>
      row.ambition_id && !ambitionIds.has(row.ambition_id)
        ? { ...row, ambition_id: null }
        : row
    ),
    evidence: drafts.evidence.filter(row => experimentIds.has(row.experiment_id)),
  };
}

/**
 * Merges signed-out drafts into the signed-in user's saved rows. Only rows
 * that were drafts are ever uploaded, so one account's rows can never be
 * written into another account.
 */
export function mergeDirectionDrafts(
  remote: DirectionData,
  drafts: DirectionData,
  userId: string
): { data: DirectionData; upload: DirectionData } {
  const linked = dropDanglingDraftLinks(remote, draftsOnly(drafts));
  const ambitions = mergeTable(remote.ambitions, linked.ambitions, userId);
  const experiments = mergeTable(remote.experiments, linked.experiments, userId);
  const evidence = mergeTable(remote.evidence, linked.evidence, userId);
  return {
    data: {
      ambitions: ambitions.items,
      experiments: experiments.items,
      evidence: evidence.items,
    },
    upload: {
      ambitions: ambitions.upload,
      experiments: experiments.upload,
      evidence: evidence.upload,
    },
  };
}
