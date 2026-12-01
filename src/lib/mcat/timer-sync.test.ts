import { describe, expect, test } from "vitest";
import type { ActiveMcatSession } from "./foundation";
import { createMcatTimerReader, createMcatTimerSync, type McatTimerReadHooks } from "./timer-sync";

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

const timer = (startedAt: number, patch: Partial<ActiveMcatSession> = {}): ActiveMcatSession => ({
  topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: startedAt, startedAt, pausedAt: null, occurrenceId: null, detachedFrom: null,
  ...patch,
});
/** What the phone left: a day marked done, its timer kept for "log later". */
const phoneTimer = timer(1, { isRunning: false, lastResumedAt: null, elapsedMs: 40 * 60_000, pausedAt: 2_400_001, occurrenceId: "occ-1" });

/** One /mcat page: its timer copy, and a log of what each read did with it. */
function page(initial: ActiveMcatSession | null) {
  const sync = createMcatTimerSync();
  const log: string[] = [];
  const fetches: Deferred<ActiveMcatSession | null>[] = [];
  const reloads: Deferred<void>[] = [];
  const state = { timer: initial, wanted: true };
  const hooks: McatTimerReadHooks = {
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
      log.push(`adopt ${saved?.startedAt ?? "none"}`);
    },
    resave: () => log.push("resave"),
    overwrote: (saved) => log.push(`toast: replaced ${saved.startedAt}`),
    finished: () => log.push("finished"),
  };
  /** A change the person makes here: persistTimer's save, answered later. */
  const change = (next: ActiveMcatSession | null) => {
    state.timer = next;
    return sync.saving();
  };
  return { read: createMcatTimerReader(sync, hooks), state, log, fetches, reloads, change };
}

describe("one read of the saved timer (fifth review)", () => {
  test("a saved copy like this page's is taken without reloading the plan", async () => {
    const p = page(timer(1));
    const done = p.read();
    p.fetches[0].resolve(timer(1));
    await done;
    expect(p.log).toEqual(["fetch", "adopt 1", "finished"]);
  });

  test("a timer changed elsewhere shows only once the plan has reloaded, so its finished day shows finished", async () => {
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    expect(p.log).toEqual(["fetch", "reload plan"]);
    expect(p.state.timer).toBeNull();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "adopt 1", "finished"]);
    expect(p.state.timer).toEqual(phoneTimer);
  });

  test("a reload that fails still takes the saved timer", async () => {
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    p.reloads[0].reject(new Error("offline"));
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "adopt 1", "finished"]);
  });

  test("a change made while the plan reloads keeps this page's copy, and says what it replaced", async () => {
    const p = page(null);
    const done = p.read();
    p.fetches[0].resolve(phoneTimer);
    await flush();
    p.change(timer(2)); // Study now, clicked before the phone's timer showed
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "toast: replaced 1", "finished"]);
    expect(p.state.timer?.startedAt).toBe(2);
  });

  test("the click that brings the window back, landing before the read answers, says what it replaced", async () => {
    const p = page(null);
    const done = p.read(); // window focus
    p.change(timer(2)); // the same click: Study now
    p.fetches[0].resolve(phoneTimer);
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "toast: replaced 1", "finished"]);
  });

  test("no toast for this page's own change read back", async () => {
    const p = page(null);
    const done = p.read();
    p.change(timer(2));
    p.fetches[0].resolve(timer(2)); // its save landed before the read
    await done;
    expect(p.log).toEqual(["fetch", "resave", "finished"]);
  });

  test("no toast for the timer the page was showing, changed here while the read was out", async () => {
    const p = page(timer(1));
    const done = p.read();
    p.change(timer(1, { isRunning: false, lastResumedAt: null, elapsedMs: 60_000, pausedAt: 60_001 })); // Pause
    p.fetches[0].resolve(timer(1));
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "finished"]);
  });

  test("no second toast when the person replaced the timer the page was showing (Start announces that one)", async () => {
    const shown = timer(1, { isRunning: false, lastResumedAt: null, elapsedMs: 30 * 60_000, pausedAt: 1_800_001 });
    const p = page(shown);
    const done = p.read();
    p.change(timer(2, { occurrenceId: "occ-2" })); // Start on today's day
    p.fetches[0].resolve(shown);
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "resave", "finished"]);
  });

  test("a change Supabase hasn't confirmed keeps this page's copy, with no toast", async () => {
    const p = page(null);
    const answered = p.change(timer(2));
    const done = p.read();
    answered(true);
    p.fetches[0].resolve(phoneTimer); // the read may predate that save
    await flush();
    p.reloads[0].resolve();
    await done;
    expect(p.log).toEqual(["fetch", "reload plan", "finished"]);
    expect(p.state.timer?.startedAt).toBe(2);
  });

  test("a failed read keeps this page's copy", async () => {
    const p = page(timer(1));
    const done = p.read();
    p.fetches[0].reject(new Error("offline"));
    await done;
    expect(p.log).toEqual(["fetch", "finished"]);
    expect(p.state.timer?.startedAt).toBe(1);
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
    expect(p.log).toEqual(["fetch", "adopt none", "finished", "fetch", "adopt none", "finished"]);
  });
});
