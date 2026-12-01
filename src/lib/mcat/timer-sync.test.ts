import { afterEach, describe, expect, test, vi } from "vitest";
import type { ActiveMcatSession } from "./foundation";
import {
  MCAT_TIMER_READ_GIVES_WAY_MS,
  MCAT_TIMER_RELOAD_WAIT_MS,
  createMcatTimerReader,
  createMcatTimerSync,
  type McatTimerReadHooks,
} from "./timer-sync";

// A page left open on one device reads the saved timer again when it comes
// back into view (fourth review). The read wins unless this page has a
// change Supabase hasn't confirmed, so it never undoes the person's own action.
describe("which timer copy a read of the saved timer keeps", () => {
  test("with nothing changed here, the saved timer wins (another device's newer timer shows)", () => {
    const sync = createMcatTimerSync();
    const done = sync.beginRead();
    expect(done()).toBe("use-saved");
  });

  test("a change made here during the read is newer than what the read returned", () => {
    const sync = createMcatTimerSync();
    const done = sync.beginRead();
    sync.saving();
    expect(done()).toBe("changed-during-read");
  });

  test("a read that began while a save was unanswered may predate it, so it doesn't win", () => {
    const sync = createMcatTimerSync();
    const answered = sync.saving();
    const done = sync.beginRead();
    answered(true);
    expect(done()).toBe("unsaved-change");
    // A read that begins after the save was confirmed sees it.
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("after a failed save, this page's copy is the newer one until a later save goes through", () => {
    const sync = createMcatTimerSync();
    sync.saving()(false);
    expect(sync.beginRead()()).toBe("unsaved-change");
    sync.saving()(true);
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("an earlier save answering late doesn't hide that the latest one failed", () => {
    const sync = createMcatTimerSync();
    const first = sync.saving();
    const second = sync.saving();
    second(false);
    first(true);
    expect(sync.beginRead()()).toBe("unsaved-change");
  });

  test("the latest save succeeding settles an earlier failed one", () => {
    const sync = createMcatTimerSync();
    const first = sync.saving();
    const second = sync.saving();
    first(false);
    second(true);
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("answering a save twice counts once", () => {
    const sync = createMcatTimerSync();
    const answered = sync.saving();
    answered(false);
    answered(true);
    expect(sync.beginRead()()).toBe("unsaved-change");
  });

  test("a new sign-in forgets earlier saves, so its read wins as before", () => {
    const sync = createMcatTimerSync();
    const stillOut = sync.saving();
    sync.saving()(false);
    sync.reset();
    expect(sync.beginRead()()).toBe("use-saved");
    // A save from before the sign-in answering now changes nothing.
    stillOut(false);
    expect(sync.beginRead()()).toBe("use-saved");
  });
});

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Mid-morning on the test day: every timer below was used within the last hour. */
const NOW = new Date(2026, 11, 1, 10, 0).getTime();
const timer = (startedAt: number, patch: Partial<ActiveMcatSession> = {}): ActiveMcatSession => ({
  topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: startedAt, startedAt, pausedAt: null, occurrenceId: null, detachedFrom: null,
  ...patch,
});
const S = NOW - 60 * 60_000;
const A = NOW - 30 * 60_000;
/** What the phone left: a day marked done, its timer kept for "log later". */
const phoneTimer = timer(A, { isRunning: false, lastResumedAt: null, elapsedMs: 40 * 60_000, pausedAt: NOW - 5 * 60_000, occurrenceId: "occ-1" });

/** One /mcat page: its timer copy, and a log of what each read did with it. */
function page(initial: ActiveMcatSession | null) {
  const sync = createMcatTimerSync();
  const log: string[] = [];
  const fetches: Deferred<ActiveMcatSession | null>[] = [];
  const reloads: Deferred<void>[] = [];
  const state = { timer: initial, wanted: true, now: NOW };
  const hooks: McatTimerReadHooks = {
    now: () => state.now,
    fetchSaved: () => {
      log.push("fetch");
      fetches.push(deferred());
      return fetches[fetches.length - 1].promise;
    },
    current: () => state.timer,
    reloadPlan: () => {
      log.push("reload plan");
      reloads.push(deferred());
      return reloads[reloads.length - 1].promise;
    },
    wanted: () => state.wanted,
    adopt: (saved) => {
      state.timer = saved;
      log.push(`adopt ${saved ? saved.startedAt - NOW : "none"}`);
    },
    dropLeftover: (saved) => {
      state.timer = null;
      log.push(`drop leftover ${saved.startedAt - NOW}`);
    },
    resave: () => log.push("resave"),
    overwrote: (saved) => log.push(`toast: replaced ${saved.startedAt - NOW}`),
    finished: () => log.push("finished"),
  };
  /** A change the person makes here: persistTimer's save, answered later. */
  const change = (next: ActiveMcatSession | null) => {
    state.timer = next;
    return sync.saving();
  };
  return { read: createMcatTimerReader(sync, hooks), state, log, fetches, reloads, change };
}
/** Log entries name timers by their start, in ms relative to NOW. */
const at = (t: number) => t - NOW;

describe("one read of the saved timer (fifth review)", () => {
  afterEach(() => vi.useRealTimers());

  test("a saved copy like this page's changes nothing and reloads nothing", async () => {
    const p = page(timer(S));
    const done = p.read();
    p.fetches[0].resolve(timer(S));
    await done;
    expect(p.log).toEqual(["fetch", "finished"]);
  });

  test("a timer this page doesn't have shows only once the plan has reloaded, so its finished day shows finished", async () => {
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    expect(p.log).toEqual(["fetch", "reload plan"]);
    expect(p.state.timer).toBeNull();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", `adopt ${at(A)}`, "finished"]);
    expect(p.state.timer).toEqual(phoneTimer);
  });

  test("a reload that hangs (a paused retry, a dead connection) is waited on for a few seconds only", async () => {
    vi.useFakeTimers();
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await vi.advanceTimersByTimeAsync(MCAT_TIMER_RELOAD_WAIT_MS - 1);
    expect(p.log).toEqual(["fetch", "reload plan"]);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", `adopt ${at(A)}`, "finished"]);
  });

  test("the same timer changed on the other device shows at once, with the plan reloading alongside", async () => {
    // Acting on the old running copy while the plan reloads would undo the
    // phone's pause and count the time since as study.
    const p = page(timer(A, { occurrenceId: "occ-1" }));
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    // Shown while the plan days are still on their way.
    expect(p.log).toEqual(["fetch", "reload plan", `adopt ${at(A)}`, "finished"]);
    expect(p.state.timer).toEqual(phoneTimer);
    await done;
  });

  test("no timer saved (logged or discarded elsewhere) shows at once too", async () => {
    const p = page(phoneTimer);
    const done = p.read();
    p.fetches[0].resolve(null);
    await flush();
    expect(p.log).toEqual(["fetch", "reload plan", "adopt none", "finished"]);
    await done;
  });

  test("a change made while the plan reloads keeps this page's copy, and says what it replaced", async () => {
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    p.change(timer(NOW)); // Study now, clicked before the phone's timer showed
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", `toast: replaced ${at(A)}`, "finished"]);
    expect(p.state.timer?.startedAt).toBe(NOW);
  });

  test("the click that brings the window back, landing before the read answers, says what it replaced", async () => {
    const p = page(null);
    const done = p.read(); // window focus
    p.change(timer(NOW)); // the same click: Study now
    p.fetches[0].resolve(phoneTimer);
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", `toast: replaced ${at(A)}`, "finished"]);
  });

  test("no toast for this page's own change read back", async () => {
    const p = page(null);
    const done = p.read();
    p.change(timer(NOW));
    p.fetches[0].resolve(timer(NOW)); // its save landed before the read
    await done;
    expect(p.log).toEqual(["fetch", "resave", "finished"]);
  });

  test("no toast for the timer the page was showing, changed here while the read was out", async () => {
    const p = page(timer(S));
    const done = p.read();
    p.change(timer(S, { isRunning: false, lastResumedAt: null, elapsedMs: 60_000, pausedAt: NOW })); // Pause
    p.fetches[0].resolve(timer(S));
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "finished"]);
  });

  test("no second toast when the person replaced the timer the page was showing (Start announces that one)", async () => {
    const shown = timer(S, { isRunning: false, lastResumedAt: null, elapsedMs: 30 * 60_000, pausedAt: NOW - 60_000 });
    const p = page(shown);
    const done = p.read();
    p.change(timer(NOW, { occurrenceId: "occ-2" })); // Start on today's day
    p.fetches[0].resolve(shown);
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "finished"]);
  });

  test("a change Supabase hasn't confirmed keeps this page's copy, with no toast and no reload", async () => {
    const p = page(null);
    const answered = p.change(timer(NOW));
    const done = p.read();
    answered(true);
    p.fetches[0].resolve(phoneTimer); // the read may predate that save
    await done;
    expect(p.log).toEqual(["fetch", "finished"]);
    expect(p.state.timer?.startedAt).toBe(NOW);
  });

  test("a leftover saved timer is cleared with its toast, not shown", async () => {
    const leftover = timer(NOW - 3 * 24 * 60 * 60_000, { isRunning: false, lastResumedAt: null, elapsedMs: 5 * 60_000 });
    const p = page(leftover);
    const done = p.read();
    p.fetches[0].resolve(leftover);
    await done;
    expect(p.log).toEqual(["fetch", `drop leftover ${at(leftover.startedAt)}`, "finished"]);
  });

  test("a failed read keeps this page's copy", async () => {
    const p = page(timer(S));
    const done = p.read();
    p.fetches[0].reject(new Error("offline"));
    await done;
    expect(p.log).toEqual(["fetch", "finished"]);
    expect(p.state.timer?.startedAt).toBe(S);
  });

  test("a read the page no longer wants (signed out, left /mcat) does nothing, even mid-reload", async () => {
    const p = page(null);
    const done = p.read();
    p.state.wanted = false;
    p.fetches[0].resolve(phoneTimer);
    await done;
    expect(p.log).toEqual(["fetch"]);

    const q = page(null);
    const done2 = q.read();
    q.fetches[0].resolve(phoneTimer);
    await flush();
    q.state.wanted = false;
    q.reloads[0].resolve();
    await done2;
    expect(q.log).toEqual(["fetch", "reload plan"]);
    expect(q.state.timer).toBeNull();
  });

  test("one read at a time; the next one starts once it ends", async () => {
    const p = page(null);
    const first = p.read();
    await p.read(); // focus and visibilitychange together
    expect(p.fetches).toHaveLength(1);
    p.fetches[0].resolve(null);
    await first;
    const second = p.read();
    expect(p.fetches).toHaveLength(2);
    p.fetches[1].resolve(null);
    await second;
    expect(p.log).toEqual(["fetch", "finished", "fetch", "finished"]);
  });

  test("a read stuck for a while gives way to a new one, and its late answer is ignored", async () => {
    const p = page(null);
    const stuck = p.read(); // the laptop wakes; the request hangs
    p.state.now += MCAT_TIMER_READ_GIVES_WAY_MS - 1;
    await p.read();
    expect(p.fetches).toHaveLength(1);
    p.state.now += 1; // back in view later: this read replaces the stuck one
    const fresh = p.read();
    expect(p.fetches).toHaveLength(2);
    p.fetches[1].resolve(null); // the phone logged its timer meanwhile
    await fresh;
    p.fetches[0].resolve(phoneTimer); // what the stuck read would have shown
    await stuck;
    expect(p.log).toEqual(["fetch", "fetch", "finished"]);
    expect(p.state.timer).toBeNull();
  });

  test("a clock set back while a read is stuck doesn't hold back the next read", async () => {
    const p = page(null);
    const stuck = p.read();
    p.state.now -= 60 * 60_000; // the device's clock is corrected back an hour
    const fresh = p.read();
    expect(p.fetches).toHaveLength(2);
    p.fetches[1].resolve(null);
    await fresh;
    p.fetches[0].resolve(phoneTimer);
    await stuck;
    expect(p.log).toEqual(["fetch", "fetch", "finished"]);
    expect(p.state.timer).toBeNull();
  });
});
