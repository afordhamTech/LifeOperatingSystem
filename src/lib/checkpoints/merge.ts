// How this device's copy and the account's copy become one list.
// Rules, in order:
// - A change made here that the account hasn't seen goes up, unless the
//   account already holds a newer version of that checkpoint.
// - Anything the account holds and this device doesn't comes down.
// - A checkpoint the account confirmed before and no longer has was deleted
//   on another device, so it goes here too. Unconfirmed ones are never
//   dropped: they're the only copy.
import type { Checkpoint, StoredCheckpoint } from "./types";

export type MergeResult = {
  items: StoredCheckpoint[];
  /** Local versions the account should store (insert or update). */
  toUpsert: StoredCheckpoint[];
  /** Ids to delete from the account. */
  toDelete: string[];
};

function isNewer(a: string, b: string): boolean {
  return new Date(a).getTime() > new Date(b).getTime();
}

export function sortCheckpoints<T extends Checkpoint>(items: T[]): T[] {
  return [...items].sort((a, b) => b.saved_at.localeCompare(a.saved_at) || b.updated_at.localeCompare(a.updated_at));
}

/**
 * @param remoteComplete false when the account returned only its newest rows
 *   (a capped fetch): local rows older than the oldest one fetched are kept.
 */
export function mergeCheckpoints(
  local: readonly StoredCheckpoint[],
  remote: readonly Checkpoint[],
  remoteComplete = true,
): MergeResult {
  const remoteById = new Map(remote.map((row) => [row.id, row]));
  const oldestFetched = remote.reduce<string | null>(
    (oldest, row) => (oldest === null || row.saved_at < oldest ? row.saved_at : oldest),
    null,
  );
  const items: StoredCheckpoint[] = [];
  const toUpsert: StoredCheckpoint[] = [];
  const toDelete: string[] = [];
  const seen = new Set<string>();

  for (const mine of local) {
    seen.add(mine.id);
    const theirs = remoteById.get(mine.id);
    if (theirs) {
      if (mine.pending && !isNewer(theirs.updated_at, mine.updated_at)) {
        if (mine.deleted) toDelete.push(mine.id);
        else toUpsert.push(mine);
        items.push(mine);
      } else {
        // Not changed here, or changed later on another device: theirs wins.
        items.push({ ...theirs, synced: true });
      }
      continue;
    }
    if (mine.pending) {
      // Deleted here and already gone there: nothing left to do.
      if (mine.deleted) continue;
      toUpsert.push(mine);
      items.push(mine);
      continue;
    }
    const outsideWindow = !remoteComplete && oldestFetched !== null && mine.saved_at < oldestFetched;
    if (outsideWindow || !mine.synced) items.push(mine);
    // Otherwise it was confirmed before and is gone now: deleted elsewhere.
  }

  for (const theirs of remote) {
    if (!seen.has(theirs.id)) items.push({ ...theirs, synced: true });
  }

  return { items: sortCheckpoints(items), toUpsert, toDelete };
}

/** True when the same words were saved to the same thread a moment ago. */
export function isRecentDuplicate(
  items: readonly StoredCheckpoint[],
  body: string,
  thread: string,
  now: Date,
  windowMinutes = 10,
): boolean {
  const cutoff = now.getTime() - windowMinutes * 60_000;
  const words = body.trim();
  return items.some(
    (item) =>
      !item.deleted &&
      item.thread === thread &&
      item.body.trim() === words &&
      new Date(item.saved_at).getTime() >= cutoff,
  );
}

/** Newest visible checkpoint per thread, newest thread first. */
export function latestPerThread(items: readonly StoredCheckpoint[]): StoredCheckpoint[] {
  const byThread = new Map<string, StoredCheckpoint>();
  for (const item of sortCheckpoints(items.filter((row) => !row.deleted && !row.archived_at))) {
    if (!byThread.has(item.thread)) byThread.set(item.thread, item);
  }
  return [...byThread.values()];
}
