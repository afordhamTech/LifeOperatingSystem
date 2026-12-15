// Local-first workout store. Every change is written to this device at once
// (so a reload, a locked phone or a dead connection loses nothing) and then
// sent to the account. The account copy only counts once the account has
// confirmed it.
//
// No duplicates: a workout's id is made on the device, so a retried save
// updates the same row. No stale overwrites: each write names the account
// version it was based on; if another device wrote in between, the two
// copies are merged set by set and the write is tried again.
import { fingerprint, mergeSessions } from "./merge";
import type { WorkoutSession } from "./types";

export type StorageState =
  /** Signed out: kept on this device only. */
  | "device"
  /** Signed in, first contact with the account hasn't finished. */
  | "checking"
  /** Signed in and everything shown is in the account. */
  | "account"
  /** Signed in, but the account can't hold workouts yet (migration not applied). */
  | "no-table"
  /** Signed in, the account can't be reached right now. */
  | "offline"
  /** Signed in, the account answered with an error. */
  | "error";

export type RemoteRow = { id: string; rev: number; body: WorkoutSession };

export type WorkoutRemote = {
  fetchRecent(limit: number): Promise<RemoteRow[]>;
  fetchOne(id: string): Promise<RemoteRow | null>;
  /** False when a row with this id already exists. */
  insert(
    userId: string,
    session: WorkoutSession,
    rev: number
  ): Promise<boolean>;
  /** False when the account's version is no longer `expectedRev`. */
  update(
    userId: string,
    session: WorkoutSession,
    expectedRev: number,
    nextRev: number
  ): Promise<boolean>;
};

type Item = {
  session: WorkoutSession;
  /** The account's version this copy is based on; null if never stored there. */
  rev: number | null;
  /** Changed here and not yet confirmed by the account. */
  dirty: boolean;
};

export type WorkoutSnapshot = {
  owner: string | null;
  /** Not discarded, newest first. */
  sessions: WorkoutSession[];
  storage: StorageState;
  errorMessage: string | null;
  lastSyncedAt: string | null;
  /** Ids changed here that the account hasn't confirmed. */
  pendingIds: string[];
  /** Workouts saved here before signing in, not yet moved to the account. */
  deviceOnlyCount: number;
  /** The last write to this device failed (storage full or blocked). */
  deviceWriteFailed: boolean;
};

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const DEVICE = "device";
const KEY_PREFIX = "lifeos.workouts.v1:";
export const FETCH_LIMIT = 60;
/** Finished workouts kept on the device beyond what the account holds. */
const KEEP_FINISHED_LOCALLY = 40;
const MAX_ATTEMPTS = 4;

function errorCode(error: unknown): string {
  return typeof error === "object" && error && "code" in error
    ? String((error as { code: unknown }).code)
    : "";
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error)
    return String((error as { message: unknown }).message);
  return String(error);
}

export function classifyRemoteError(
  error: unknown,
  online = true
): { storage: StorageState; message: string } {
  const code = errorCode(error);
  const text = errorText(error);
  if (
    code === "PGRST205" ||
    code === "PGRST204" ||
    code === "42P01" ||
    code === "42703" ||
    /could not find the .*(table|column)|does not exist/i.test(text)
  ) {
    return {
      storage: "no-table",
      message:
        "Your account can't hold workouts yet (the database change hasn't been applied).",
    };
  }
  if (
    !online ||
    /failed to fetch|networkerror|load failed|network request failed|fetch failed|timed out/i.test(
      text
    )
  ) {
    return {
      storage: "offline",
      message: "Can't reach your account right now.",
    };
  }
  return {
    storage: "error",
    message: text || "Your account answered with an error.",
  };
}

function isSession(value: unknown): value is WorkoutSession {
  const s = value as WorkoutSession;
  return (
    !!s &&
    s.v === 1 &&
    typeof s.id === "string" &&
    Array.isArray(s.blocks) &&
    typeof s.date === "string"
  );
}

function sortNewest(sessions: WorkoutSession[]): WorkoutSession[] {
  return [...sessions].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.startedAt ?? b.createdAt).localeCompare(a.startedAt ?? a.createdAt) ||
      b.id.localeCompare(a.id)
  );
}

export type WorkoutStoreOptions = {
  remote: WorkoutRemote | null;
  storage: KeyValueStorage | null;
  now?: () => Date;
  isOnline?: () => boolean;
};

export function createWorkoutStore(options: WorkoutStoreOptions) {
  const now = options.now ?? (() => new Date());
  const isOnline = options.isOnline ?? (() => true);
  const listeners = new Set<() => void>();

  const read = (owner: string): Map<string, Item> => {
    const map = new Map<string, Item>();
    try {
      const raw = options.storage?.getItem(KEY_PREFIX + owner);
      if (!raw) return map;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return map;
      for (const entry of parsed) {
        const item = entry as Item;
        if (item && isSession(item.session)) {
          map.set(item.session.id, {
            session: item.session,
            rev: typeof item.rev === "number" ? item.rev : null,
            dirty: !!item.dirty,
          });
        }
      }
    } catch {
      // A damaged copy reads as empty; the account copy can still come back.
    }
    return map;
  };

  const trim = (items: Map<string, Item>): Item[] => {
    const list = [...items.values()];
    const keep = new Set<string>();
    const finishedClean = sortNewest(
      list
        .filter(item => item.session.status === "finished" && !item.dirty)
        .map(item => item.session)
    );
    finishedClean.slice(0, KEEP_FINISHED_LOCALLY).forEach(s => keep.add(s.id));
    return list.filter(
      item =>
        item.dirty ||
        item.session.status !== "finished" ||
        keep.has(item.session.id)
    );
  };

  const write = (owner: string, items: Map<string, Item>): boolean => {
    if (!options.storage) return false;
    try {
      options.storage.setItem(KEY_PREFIX + owner, JSON.stringify(trim(items)));
      return true;
    } catch {
      return false;
    }
  };

  let items = read(DEVICE);
  let snapshot: WorkoutSnapshot = build(
    null,
    items,
    "device",
    null,
    null,
    false
  );

  function build(
    owner: string | null,
    map: Map<string, Item>,
    storage: StorageState,
    errorMessage: string | null,
    lastSyncedAt: string | null,
    deviceWriteFailed: boolean
  ): WorkoutSnapshot {
    const list = [...map.values()];
    return {
      owner,
      sessions: sortNewest(
        list.filter(item => !item.session.deletedAt).map(item => item.session)
      ),
      storage,
      errorMessage,
      lastSyncedAt,
      pendingIds: owner
        ? list.filter(item => item.dirty).map(item => item.session.id)
        : [],
      deviceOnlyCount: owner
        ? [...read(DEVICE).values()].filter(item => !item.session.deletedAt)
            .length
        : 0,
      deviceWriteFailed,
    };
  }

  const ownerKey = () => snapshot.owner ?? DEVICE;

  function publish(
    patch: Partial<Omit<WorkoutSnapshot, "sessions" | "pendingIds">> = {}
  ) {
    const next = { ...snapshot, ...patch };
    snapshot = build(
      next.owner,
      items,
      next.storage,
      next.errorMessage,
      next.lastSyncedAt,
      next.deviceWriteFailed
    );
    listeners.forEach(listener => listener());
  }

  // -------------------------------------------------------------------------
  // Sync

  let inFlight: Promise<void> | null = null;
  let again = false;

  async function pushOne(owner: string, id: string): Promise<void> {
    const remote = options.remote!;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const item = items.get(id);
      if (!item || !item.dirty || snapshot.owner !== owner) return;
      const sending = item.session;
      const sentPrint = fingerprint(sending);
      let ok: boolean;
      let newRev: number;
      if (item.rev == null) {
        newRev = 1;
        ok = await remote.insert(owner, sending, newRev);
      } else {
        newRev = item.rev + 1;
        ok = await remote.update(owner, sending, item.rev, newRev);
      }
      if (snapshot.owner !== owner) return;
      if (ok) {
        // Changes made here while the write was in flight stay pending.
        const current = items.get(id) ?? item;
        const stillDirty = fingerprint(current.session) !== sentPrint;
        items.set(id, {
          session: current.session,
          rev: newRev,
          dirty: stillDirty,
        });
        if (stillDirty) again = true;
        return;
      }
      // Someone else wrote first: merge their copy in and try again.
      const theirs = await remote.fetchOne(id);
      if (snapshot.owner !== owner) return;
      const current = items.get(id) ?? item;
      if (!theirs) {
        items.set(id, { ...current, rev: null });
        continue;
      }
      const merged = mergeSessions(current.session, theirs.body);
      items.set(id, {
        session: merged,
        rev: theirs.rev,
        dirty: fingerprint(merged) !== fingerprint(theirs.body),
      });
    }
    again = true;
  }

  async function runSync(): Promise<void> {
    const owner = snapshot.owner;
    if (!owner) return publish({ storage: "device", errorMessage: null });
    if (!options.remote) {
      return publish({
        storage: "error",
        errorMessage: "This build isn't connected to account storage.",
      });
    }
    try {
      const rows = await options.remote.fetchRecent(FETCH_LIMIT);
      if (snapshot.owner !== owner) return;
      for (const row of rows) {
        if (!isSession(row.body)) continue;
        const local = items.get(row.id);
        if (!local) {
          items.set(row.id, { session: row.body, rev: row.rev, dirty: false });
          continue;
        }
        if (local.rev != null && local.rev >= row.rev && !local.dirty) continue;
        const merged = mergeSessions(local.session, row.body);
        items.set(row.id, {
          session: merged,
          rev: Math.max(row.rev, local.rev ?? 0),
          dirty: local.dirty || fingerprint(merged) !== fingerprint(row.body),
        });
      }
      for (const [id, item] of [...items]) {
        if (item.dirty) await pushOne(owner, id);
        if (snapshot.owner !== owner) return;
      }
      const wrote = write(owner, items);
      publish({
        storage: "account",
        errorMessage: null,
        lastSyncedAt: now().toISOString(),
        deviceWriteFailed: !wrote && !!options.storage,
      });
    } catch (error) {
      if (snapshot.owner !== owner) return;
      write(owner, items);
      const { storage, message } = classifyRemoteError(error, isOnline());
      publish({ storage, errorMessage: message });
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

  let timer: ReturnType<typeof setTimeout> | null = null;
  function syncSoon(delay = 400) {
    if (!snapshot.owner) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void sync();
    }, delay);
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Switch to the signed-in user's workouts (or this device's when null). */
    setOwner(userId: string | null) {
      if (userId === snapshot.owner) return;
      items = read(userId ?? DEVICE);
      snapshot = build(
        userId,
        items,
        userId ? "checking" : "device",
        null,
        null,
        false
      );
      listeners.forEach(listener => listener());
      if (userId) void sync();
    },

    sync,

    /** Saves a new or changed workout here, then to the account. False if this device wouldn't store it. */
    save(session: WorkoutSession): boolean {
      const owner = ownerKey();
      const existing = items.get(session.id);
      items.set(session.id, {
        session,
        rev: existing?.rev ?? null,
        dirty: true,
      });
      const ok = write(owner, items);
      publish({ deviceWriteFailed: !ok });
      syncSoon();
      return ok;
    },

    get(id: string): WorkoutSession | null {
      return items.get(id)?.session ?? null;
    },

    /** Another tab wrote to this device's copy. */
    reloadFromDevice() {
      const fresh = read(ownerKey());
      for (const [id, item] of fresh) {
        const mine = items.get(id);
        if (!mine) items.set(id, item);
        else {
          const merged = mergeSessions(mine.session, item.session);
          items.set(id, {
            session: merged,
            rev: Math.max(mine.rev ?? 0, item.rev ?? 0) || null,
            dirty: mine.dirty || item.dirty,
          });
        }
      }
      publish();
    },

    /** Move workouts saved here before sign-in into the account. */
    moveDeviceSessions(): number {
      const owner = snapshot.owner;
      if (!owner) return 0;
      const device = read(DEVICE);
      let moved = 0;
      for (const [id, item] of device) {
        if (item.session.deletedAt) continue;
        if (!items.has(id)) {
          items.set(id, { session: item.session, rev: null, dirty: true });
          moved++;
        }
      }
      if (!write(owner, items)) return 0;
      try {
        options.storage?.removeItem(KEY_PREFIX + DEVICE);
      } catch {
        // Left in place; it will be offered again.
      }
      publish();
      syncSoon(0);
      return moved;
    },

    deviceKey: () => KEY_PREFIX + ownerKey(),
  };
}

export type WorkoutStore = ReturnType<typeof createWorkoutStore>;
