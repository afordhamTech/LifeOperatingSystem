import { describe, expect, test } from "vitest";
import { DAY12_LOG } from "./fixtures/day12";
import { liveBlocks, liveSets } from "./format";
import { fingerprint, mergeSessions } from "./merge";
import {
  actualFromPlan,
  confirmSet,
  createSession,
  setBlockNote,
  skipSet,
} from "./session";
import {
  classifyRemoteError,
  createWorkoutStore,
  type RemoteRow,
  type WorkoutRemote,
} from "./store";
import { testClock } from "./test-clock";
import type { WorkoutSession } from "./types";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Behaves like the table: one row per id, writes only on the expected version. */
function memoryRemote() {
  const rows = new Map<
    string,
    { rev: number; body: WorkoutSession; user: string }
  >();
  const remote: WorkoutRemote & {
    rows: typeof rows;
    fail: unknown;
    inserts: number;
    /** Runs before an update is applied, to simulate another device writing first. */
    beforeUpdate: (() => void) | null;
  } = {
    rows,
    fail: null,
    inserts: 0,
    beforeUpdate: null,
    async fetchRecent() {
      if (remote.fail) throw remote.fail;
      return [...rows.entries()].map(
        ([id, row]): RemoteRow => ({
          id,
          rev: row.rev,
          body: structuredClone(row.body),
        })
      );
    },
    async fetchOne(id) {
      if (remote.fail) throw remote.fail;
      const row = rows.get(id);
      return row ? { id, rev: row.rev, body: structuredClone(row.body) } : null;
    },
    async insert(user, session, rev) {
      if (remote.fail) throw remote.fail;
      if (rows.has(session.id)) return false;
      remote.inserts++;
      rows.set(session.id, { rev, body: structuredClone(session), user });
      return true;
    },
    async update(user, session, expectedRev, nextRev) {
      if (remote.fail) throw remote.fail;
      const hook = remote.beforeUpdate;
      remote.beforeUpdate = null;
      hook?.();
      const row = rows.get(session.id);
      if (!row || row.rev !== expectedRev) return false;
      rows.set(session.id, {
        rev: nextRev,
        body: structuredClone(session),
        user,
      });
      return true;
    },
  };
  return remote;
}

function firstPending(s: WorkoutSession, blockIndex: number, setIndex: number) {
  const block = liveBlocks(s)[blockIndex];
  const set = liveSets(block)[setIndex];
  return { pos: { blockId: block.id, setId: set.id }, set };
}

function confirmAsPlanned(
  s: WorkoutSession,
  b: number,
  i: number,
  clock = testClock()
) {
  const { pos, set } = firstPending(s, b, i);
  return confirmSet(s, pos, actualFromPlan(set.plan!), clock);
}

describe("saving on this device", () => {
  test("a change is on the device at once and survives a reload", () => {
    const storage = memoryStorage();
    const store = createWorkoutStore({ remote: null, storage });
    const s = createSession({
      planText: DAY12_LOG,
      date: "2026-12-15",
      clock: testClock(),
    });
    expect(store.save(confirmAsPlanned(s, 0, 0))).toBe(true);
    const reloaded = createWorkoutStore({ remote: null, storage });
    const back = reloaded.getSnapshot().sessions[0];
    expect(back.id).toBe(s.id);
    expect(liveSets(liveBlocks(back)[0])[0].status).toBe("done");
  });

  test("a storage failure is reported, not hidden", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
      removeItem: () => {},
    };
    const store = createWorkoutStore({ remote: null, storage });
    expect(
      store.save(
        createSession({
          planText: "Squat 3x5",
          date: "2026-12-15",
          clock: testClock(),
        })
      )
    ).toBe(false);
    expect(store.getSnapshot().deviceWriteFailed).toBe(true);
  });
});

describe("syncing with the account", () => {
  test("only reports the account once the account confirmed it; retries add no duplicate", async () => {
    const remote = memoryRemote();
    const store = createWorkoutStore({ remote, storage: memoryStorage() });
    store.setOwner("user-1");
    await store.sync();
    const s = createSession({
      planText: DAY12_LOG,
      date: "2026-12-15",
      clock: testClock(),
    });
    store.save(s);
    expect(store.getSnapshot().pendingIds).toEqual([s.id]);
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({
      storage: "account",
      pendingIds: [],
    });
    store.save(confirmAsPlanned(store.get(s.id)!, 0, 0));
    await store.sync();
    await store.sync();
    expect(remote.rows.size).toBe(1);
    expect(remote.inserts).toBe(1);
    expect(remote.rows.get(s.id)!.rev).toBe(2);
  });

  test("offline: kept on the device, said so, and sent when the account is back", async () => {
    const remote = memoryRemote();
    const store = createWorkoutStore({
      remote,
      storage: memoryStorage(),
      isOnline: () => false,
    });
    store.setOwner("user-1");
    remote.fail = new TypeError("Failed to fetch");
    const s = createSession({
      planText: DAY12_LOG,
      date: "2026-12-15",
      clock: testClock(),
    });
    store.save(confirmAsPlanned(s, 0, 0));
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({
      storage: "offline",
      pendingIds: [s.id],
    });
    remote.fail = null;
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({
      storage: "account",
      pendingIds: [],
    });
    expect(liveSets(liveBlocks(remote.rows.get(s.id)!.body)[0])[0].status).toBe(
      "done"
    );
  });

  test("no table yet: says the account can't hold workouts, keeps everything here", async () => {
    const remote = memoryRemote();
    const store = createWorkoutStore({ remote, storage: memoryStorage() });
    store.setOwner("user-1");
    remote.fail = {
      code: "PGRST204",
      message:
        "Could not find the 'body' column of 'workout_sessions' in the schema cache",
    };
    store.save(
      createSession({
        planText: "Squat 3x5",
        date: "2026-12-15",
        clock: testClock(),
      })
    );
    await store.sync();
    expect(store.getSnapshot().storage).toBe("no-table");
    expect(store.getSnapshot().sessions).toHaveLength(1);
  });

  test("two devices: neither overwrites the other's sets", async () => {
    const remote = memoryRemote();
    const phoneClock = testClock("2026-12-15T17:00:00.000Z", "p");
    const laptopClock = testClock("2026-12-15T17:00:00.000Z", "l");
    const phone = createWorkoutStore({ remote, storage: memoryStorage() });
    const laptop = createWorkoutStore({ remote, storage: memoryStorage() });
    phone.setOwner("user-1");
    laptop.setOwner("user-1");
    const s = createSession({
      planText: DAY12_LOG,
      date: "2026-12-15",
      clock: phoneClock,
    });
    phone.save(s);
    await phone.sync();
    await laptop.sync();
    expect(laptop.get(s.id)).not.toBeNull();

    // Phone confirms a set while the laptop (stale copy) adds a note.
    phone.save(confirmAsPlanned(phone.get(s.id)!, 0, 0, phoneClock));
    const pressId = liveBlocks(s)[0].id;
    laptop.save(
      setBlockNote(laptop.get(s.id)!, pressId, "bench was taken", laptopClock)
    );
    await phone.sync();
    await laptop.sync(); // its write is based on rev 1, the account is at rev 2: merge and retry
    await phone.sync();
    for (const copy of [
      remote.rows.get(s.id)!.body,
      phone.get(s.id)!,
      laptop.get(s.id)!,
    ]) {
      const press = liveBlocks(copy)[0];
      expect(liveSets(press)[0].status).toBe("done");
      expect(press.note).toBe("bench was taken");
    }
    expect(remote.rows.size).toBe(1);
  });

  test("a write that loses the race is merged and retried, not dropped", async () => {
    const remote = memoryRemote();
    const clock = testClock();
    const store = createWorkoutStore({ remote, storage: memoryStorage() });
    store.setOwner("user-1");
    const s = createSession({ planText: DAY12_LOG, date: "2026-12-15", clock });
    store.save(s);
    await store.sync();
    store.save(confirmAsPlanned(store.get(s.id)!, 0, 0, clock));
    remote.beforeUpdate = () => {
      const row = remote.rows.get(s.id)!;
      const { pos } = firstPending(row.body, 1, 0);
      row.body = skipSet(row.body, pos, clock);
      row.rev += 1;
    };
    await store.sync();
    const body = remote.rows.get(s.id)!.body;
    expect(liveSets(liveBlocks(body)[0])[0].status).toBe("done");
    expect(liveSets(liveBlocks(body)[1])[0].status).toBe("skipped");
    expect(store.getSnapshot().pendingIds).toEqual([]);
  });

  test("an older copy from another device doesn't undo a newer change", () => {
    const clock = testClock();
    const s = createSession({ planText: DAY12_LOG, date: "2026-12-15", clock });
    const stale = structuredClone(s);
    const newer = confirmAsPlanned(s, 0, 0, clock);
    const merged = mergeSessions(stale, newer);
    expect(fingerprint(merged)).toBe(fingerprint(newer));
    expect(fingerprint(mergeSessions(newer, stale))).toBe(fingerprint(newer));
  });

  test("workouts saved before sign-in can be moved into the account", async () => {
    const remote = memoryRemote();
    const storage = memoryStorage();
    const store = createWorkoutStore({ remote, storage });
    const s = createSession({
      planText: "Squat 3x5",
      date: "2026-12-15",
      clock: testClock(),
    });
    store.save(s);
    store.setOwner("user-1");
    expect(store.getSnapshot().deviceOnlyCount).toBe(1);
    expect(store.moveDeviceSessions()).toBe(1);
    await store.sync();
    expect(remote.rows.has(s.id)).toBe(true);
    expect(store.getSnapshot().deviceOnlyCount).toBe(0);
  });

  test("signed-in workouts aren't shown to another account on the same device", async () => {
    const remote = memoryRemote();
    const storage = memoryStorage();
    const store = createWorkoutStore({ remote, storage });
    store.setOwner("user-1");
    store.save(
      createSession({
        planText: "Squat 3x5",
        date: "2026-12-15",
        clock: testClock(),
      })
    );
    store.setOwner("user-2");
    expect(store.getSnapshot().sessions).toEqual([]);
    store.setOwner(null);
    expect(store.getSnapshot().sessions).toEqual([]);
  });
});

describe("classifyRemoteError", () => {
  test("missing table or column, offline, other", () => {
    expect(
      classifyRemoteError({
        code: "42703",
        message: "column workout_sessions.body does not exist",
      }).storage
    ).toBe("no-table");
    expect(
      classifyRemoteError(new Error("The account timed out.")).storage
    ).toBe("offline");
    expect(
      classifyRemoteError({ code: "42501", message: "permission denied" })
        .storage
    ).toBe("error");
  });
});
