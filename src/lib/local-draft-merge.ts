type MergeableDraft = {
  id: string;
  created_at?: string;
  updated_at?: string;
};

type MergeLocalDraftsInput<T extends MergeableDraft> = {
  remote: T[];
  local: T[];
};

type MergeLocalDraftsResult<T extends MergeableDraft> = {
  items: T[];
  itemsToUpload: T[];
};

function timestampMs(value: string | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function lastChangedMs(item: MergeableDraft): number {
  return timestampMs(item.updated_at) ?? timestampMs(item.created_at) ?? 0;
}

function sortNewestFirst<T extends MergeableDraft>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const changedDiff = lastChangedMs(b) - lastChangedMs(a);
    if (changedDiff !== 0) return changedDiff;
    return b.id.localeCompare(a.id);
  });
}

export function mergeLocalDraftsWithRemote<T extends MergeableDraft>({
  remote,
  local,
}: MergeLocalDraftsInput<T>): MergeLocalDraftsResult<T> {
  const mergedById = new Map<string, T>();
  const remoteById = new Map<string, T>();
  const itemsToUpload: T[] = [];

  for (const item of remote) {
    remoteById.set(item.id, item);
    mergedById.set(item.id, item);
  }

  for (const localItem of local) {
    const remoteItem = remoteById.get(localItem.id);
    if (!remoteItem) {
      mergedById.set(localItem.id, localItem);
      itemsToUpload.push(localItem);
      continue;
    }

    if (lastChangedMs(localItem) > lastChangedMs(remoteItem)) {
      mergedById.set(localItem.id, localItem);
      itemsToUpload.push(localItem);
    }
  }

  return {
    items: sortNewestFirst(Array.from(mergedById.values())),
    itemsToUpload: sortNewestFirst(itemsToUpload),
  };
}

// ---------------------------------------------------------------------------
// Sign-in sync: upload this browser's drafts once a user's saved rows load.

type DraftStorage = Pick<Storage, "getItem" | "setItem">;

function ownerKey(cache: string) {
  return `lifeee.draftOwner.v1.${cache}`;
}

function browserStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export type DraftUploadFailure<T> = { item: T; error: string };

export type DraftSyncResult<T> = {
  /** What to show and cache: the user's rows plus their drafts. */
  items: T[];
  /** Drafts that did not upload. They stay on this device and are tried again next load. */
  failed: DraftUploadFailure<T>[];
};

/**
 * Merges a cache of local drafts into the signed-in user's rows and uploads
 * what is newer locally.
 *
 * - The cache remembers which account it last synced with. A cache another
 *   account left in this browser is never uploaded into this one; it is
 *   replaced by this user's rows. Drafts written before any sign-in have no
 *   owner yet and are uploaded, as before.
 * - One upload that fails (offline, refused by the server) no longer fails
 *   the whole load: the rest still show, and the failure is returned.
 */
export async function syncLocalDrafts<T extends MergeableDraft>({
  cache,
  userId,
  remote,
  local,
  upload,
  storage = browserStorage(),
}: {
  cache: string;
  userId: string;
  remote: T[];
  local: T[];
  upload: (item: T) => Promise<T>;
  storage?: DraftStorage | null;
}): Promise<DraftSyncResult<T>> {
  const owner = storage?.getItem(ownerKey(cache)) ?? null;
  const mine = owner === null || owner === userId ? local : [];
  const merged = mergeLocalDraftsWithRemote({ remote, local: mine });

  const settled = await Promise.allSettled(merged.itemsToUpload.map((item) => upload(item)));
  const uploaded = new Map<string, T>();
  const failed: DraftUploadFailure<T>[] = [];
  settled.forEach((result, index) => {
    const item = merged.itemsToUpload[index];
    if (result.status === "fulfilled") uploaded.set(item.id, result.value);
    else
      failed.push({
        item,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
  });

  try {
    storage?.setItem(ownerKey(cache), userId);
  } catch {
    /* storage full or blocked: the next load simply checks again */
  }

  return {
    items: merged.items.map((item) => uploaded.get(item.id) ?? item),
    failed,
  };
}

/** One line for a sync badge when some drafts did not upload. */
export function describeDraftFailures(failed: DraftUploadFailure<unknown>[], noun: string): string | null {
  if (failed.length === 0) return null;
  const count = failed.length === 1 ? `1 ${noun}` : `${failed.length} ${noun}s`;
  return `${count} saved on this device didn't upload (${failed[0].error}). They stay here and are retried next time.`;
}
