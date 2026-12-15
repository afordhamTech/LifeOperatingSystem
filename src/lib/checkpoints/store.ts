// Local-first checkpoint store. A save lands on this device first and goes
// to the account when it can. The snapshot always says which of those is
// true, and it only reports "account" after the account confirmed the write.
import { isRecentDuplicate, mergeCheckpoints, sortCheckpoints } from "./merge";
import { normalizeThread } from "./thread";
import { GENERAL_THREAD, MAX_BODY_LENGTH, type Checkpoint, type CheckpointSource, type StoredCheckpoint } from "./types";

export type StorageState =
  /** Signed out: kept on this device only. */
  | "device"
  /** Signed in, first contact with the account hasn't finished. */
  | "checking"
  /** Signed in and everything shown is in the account. */
  | "account"
  /** Signed in, but the account has no checkpoint storage yet. */
  | "no-table"
  /** Signed in, the account can't be reached right now. */
  | "offline"
  /** Signed in, the account answered with an error. */
  | "error";

export type CheckpointSnapshot = {
  owner: string | null;
  items: StoredCheckpoint[];
  storage: StorageState;
  errorMessage: string | null;
  lastSyncedAt: string | null;
  /** Saved on this device before sign-in and not yet moved or kept. */
  deviceOnlyCount: number;
  /** Changes here the account hasn't confirmed. */
  pendingCount: number;
  /** The checkpoint the share sheet just saved, until it's dismissed. */
  lastShareId: string | null;
};

export type SaveResult =
  | { status: "saved"; item: StoredCheckpoint }
  | { status: "duplicate" }
  | { status: "failed"; reason: string };

export type AccountRow = Checkpoint & { user_id: string };

/** The account side, kept behind an interface so tests can stand in for it. */
export type CheckpointRemote = {
  fetchRecent(limit: number): Promise<Checkpoint[]>;
  upsert(rows: AccountRow[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
};

type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

const DEVICE = "device";
const KEY_PREFIX = "lifeos.checkpoints.v1:";
const KEEP_DEVICE_PREFIX = "lifeos.checkpoints.v1.keep-device:";
export const FETCH_LIMIT = 500;

function isStored(value: unknown): value is StoredCheckpoint {
  const row = value as StoredCheckpoint;
  return (
    !!row &&
    typeof row.id === "string" &&
    typeof row.thread === "string" &&
    typeof row.body === "string" &&
    typeof row.saved_at === "string" &&
    typeof row.updated_at === "string"
  );
}

function errorCode(error: unknown): string {
  return typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

export function classifyRemoteError(error: unknown, online = true): { storage: StorageState; message: string } {
  const code = errorCode(error);
  const text = errorText(error);
  if (code === "PGRST205" || code === "42P01" || /could not find the table|does not exist/i.test(text)) {
    return { storage: "no-table", message: "Account storage for checkpoints isn't switched on yet." };
  }
  if (!online || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(text)) {
    return { storage: "offline", message: "Can't reach your account right now." };
  }
  return { storage: "error", message: text || "Your account answered with an error." };
}

export type CheckpointStoreOptions = {
  remote: CheckpointRemote | null;
  storage: KeyValueStorage | null;
  newId?: () => string;
  now?: () => Date;
  isOnline?: () => boolean;
};

export function createCheckpointStore(options: CheckpointStoreOptions) {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const now = options.now ?? (() => new Date());
  const isOnline = options.isOnline ?? (() => true);
  const listeners = new Set<() => void>();

  const read = (owner: string): StoredCheckpoint[] => {
    try {
      const raw = options.storage?.getItem(KEY_PREFIX + owner);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isStored) : [];
    } catch {
      return [];
    }
  };
  const write = (owner: string, items: StoredCheckpoint[]): boolean => {
    if (!options.storage) return false;
    try {
      options.storage.setItem(KEY_PREFIX + owner, JSON.stringify(items));
      return true;
    } catch {
      return false;
    }
  };
  const keptOnDevice = (owner: string) => {
    try {
      return options.storage?.getItem(KEEP_DEVICE_PREFIX + owner) === "1";
    } catch {
      return false;
    }
  };
  const countDeviceOnly = (owner: string | null) =>
    owner && !keptOnDevice(owner) ? read(DEVICE).filter((item) => !item.deleted).length : 0;

  let snapshot: CheckpointSnapshot = {
    owner: null,
    items: read(DEVICE),
    storage: "device",
    errorMessage: null,
    lastSyncedAt: null,
    deviceOnlyCount: 0,
    pendingCount: 0,
    lastShareId: null,
  };
  let inFlight: Promise<void> | null = null;
  let again = false;

  const ownerKey = () => snapshot.owner ?? DEVICE;
  const set = (patch: Partial<CheckpointSnapshot>) => {
    const next = { ...snapshot, ...patch };
    next.pendingCount = next.owner ? next.items.filter((item) => item.pending).length : 0;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  async function runSync(): Promise<void> {
    const owner = snapshot.owner;
    if (!owner) return set({ storage: "device", errorMessage: null });
    if (!options.remote) {
      return set({ storage: "error", errorMessage: "This build isn't connected to account storage." });
    }
    const before = read(owner);
    try {
      const remote = await options.remote.fetchRecent(FETCH_LIMIT);
      if (snapshot.owner !== owner) return;
      const { items, toUpsert, toDelete } = mergeCheckpoints(before, remote, remote.length < FETCH_LIMIT);
      if (toUpsert.length > 0) {
        await options.remote.upsert(
          toUpsert.map(({ id, thread, body, source, saved_at, updated_at, archived_at }) => ({
            id,
            user_id: owner,
            thread,
            body,
            source,
            saved_at,
            updated_at,
            archived_at,
          })),
        );
      }
      if (toDelete.length > 0) await options.remote.remove(toDelete);
      if (snapshot.owner !== owner) return;

      // The account confirmed these exact versions.
      const confirmed = new Map(toUpsert.map((item) => [item.id, item.updated_at]));
      const gone = new Set(toDelete);
      const result = new Map<string, StoredCheckpoint>();
      for (const item of items) {
        if (gone.has(item.id)) continue;
        result.set(item.id, confirmed.get(item.id) === item.updated_at ? { ...item, pending: false, synced: true } : item);
      }
      // Changes made here while the sync ran stay as they are, still pending.
      const versionBefore = new Map(before.map((item) => [item.id, `${item.updated_at}|${item.deleted ? 1 : 0}`]));
      for (const item of read(owner)) {
        if (versionBefore.get(item.id) !== `${item.updated_at}|${item.deleted ? 1 : 0}`) result.set(item.id, item);
      }
      const merged = sortCheckpoints([...result.values()]);
      write(owner, merged);
      const stillPending = merged.some((item) => item.pending);
      set({
        items: merged,
        storage: "account",
        errorMessage: null,
        lastSyncedAt: now().toISOString(),
        deviceOnlyCount: countDeviceOnly(owner),
      });
      if (stillPending) again = true;
    } catch (error) {
      if (snapshot.owner !== owner) return;
      const { storage, message } = classifyRemoteError(error, isOnline());
      set({ items: read(owner), storage, errorMessage: message });
    }
  }

  function sync(): Promise<void> {
    if (inFlight) {
      again = true;
      return inFlight;
    }
    inFlight = runSync().finally(() => {
      inFlight = null;
      if (again) {
        again = false;
        void sync();
      }
    });
    return inFlight;
  }

  function change(mutate: (items: StoredCheckpoint[]) => StoredCheckpoint[]): boolean {
    const owner = ownerKey();
    const items = sortCheckpoints(mutate(read(owner)));
    if (!write(owner, items)) return false;
    set({ items });
    if (snapshot.owner) void sync();
    return true;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Switch to the signed-in user's checkpoints (or this device's when null). */
    setOwner(userId: string | null) {
      if (userId === snapshot.owner) return;
      set({
        owner: userId,
        items: read(userId ?? DEVICE),
        storage: userId ? "checking" : "device",
        errorMessage: null,
        lastSyncedAt: null,
        deviceOnlyCount: countDeviceOnly(userId),
        lastShareId: null,
      });
      if (userId) void sync();
    },

    sync,

    /** Another tab wrote to this device's copy. */
    reloadFromDevice() {
      set({ items: read(ownerKey()), deviceOnlyCount: countDeviceOnly(snapshot.owner) });
    },

    save(input: { body: string; thread?: string; source: CheckpointSource }): SaveResult {
      const body = input.body.trim();
      if (!body) return { status: "failed", reason: "There's nothing to save yet." };
      if (body.length > MAX_BODY_LENGTH) {
        return {
          status: "failed",
          reason: `That's ${body.length.toLocaleString()} characters; a checkpoint holds up to ${MAX_BODY_LENGTH.toLocaleString()}. Save the most recent part.`,
        };
      }
      const thread = normalizeThread(input.thread ?? GENERAL_THREAD);
      const at = now();
      if (isRecentDuplicate(read(ownerKey()), body, thread, at)) return { status: "duplicate" };
      const stamp = at.toISOString();
      const item: StoredCheckpoint = {
        id: newId(),
        thread,
        body,
        source: input.source,
        saved_at: stamp,
        updated_at: stamp,
        archived_at: null,
        pending: true,
      };
      if (!change((items) => [item, ...items])) {
        return {
          status: "failed",
          reason: "This browser wouldn't store it (storage is full or blocked). Copy the text somewhere safe for now.",
        };
      }
      if (input.source === "share") set({ lastShareId: item.id });
      return { status: "saved", item };
    },

    setThread(id: string, thread: string): boolean {
      const stamp = now().toISOString();
      const name = normalizeThread(thread);
      return change((items) =>
        items.map((item) => (item.id === id ? { ...item, thread: name, updated_at: stamp, pending: true } : item)),
      );
    },

    /** Hide (or bring back) every checkpoint of a thread. Nothing is deleted. */
    setThreadHidden(thread: string, hidden: boolean): boolean {
      const stamp = now().toISOString();
      return change((items) =>
        items.map((item) =>
          item.thread === thread && !item.deleted && Boolean(item.archived_at) !== hidden
            ? { ...item, archived_at: hidden ? stamp : null, updated_at: stamp, pending: true }
            : item,
        ),
      );
    },

    remove(id: string): StoredCheckpoint | null {
      const target = read(ownerKey()).find((item) => item.id === id) ?? null;
      if (!target) return null;
      const stamp = now().toISOString();
      const ok = change((items) =>
        snapshot.owner
          ? items.map((item) => (item.id === id ? { ...item, deleted: true, pending: true, updated_at: stamp } : item))
          : items.filter((item) => item.id !== id),
      );
      return ok ? target : null;
    },

    /** Undo a delete. */
    restore(item: StoredCheckpoint): boolean {
      const stamp = now().toISOString();
      return change((items) => [
        { ...item, deleted: false, pending: true, updated_at: stamp },
        ...items.filter((other) => other.id !== item.id),
      ]);
    },

    /** Move checkpoints saved here before sign-in into the account. */
    moveDeviceItems(): number {
      const owner = snapshot.owner;
      if (!owner) return 0;
      const stamp = now().toISOString();
      const moving = read(DEVICE)
        .filter((item) => !item.deleted)
        .map((item) => ({ ...item, pending: true, synced: false, updated_at: stamp }));
      if (moving.length === 0) return 0;
      if (!change((items) => [...moving, ...items.filter((item) => !moving.some((m) => m.id === item.id))])) return 0;
      write(DEVICE, []);
      set({ deviceOnlyCount: 0 });
      return moving.length;
    },

    dismissLastShare() {
      if (snapshot.lastShareId) set({ lastShareId: null });
    },

    /** Leave device-only checkpoints where they are and stop asking. */
    keepDeviceItems() {
      const owner = snapshot.owner;
      if (!owner) return;
      try {
        options.storage?.setItem(KEEP_DEVICE_PREFIX + owner, "1");
      } catch {
        // Nothing to do: the question just comes back next time.
      }
      set({ deviceOnlyCount: 0 });
    },

    /** The storage key a cross-tab listener should watch. */
    deviceKey: () => KEY_PREFIX + ownerKey(),
  };
}

export type CheckpointStore = ReturnType<typeof createCheckpointStore>;
