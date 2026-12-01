// Which copy of the study timer wins when /mcat reads the saved one
// (spec §15.6). Supabase's copy wins, so a page left open picks up a timer
// changed on another device or in another tab, unless this page changed the
// timer and Supabase hasn't confirmed that yet. Kept out of the hook so the
// rule, the read itself and when it runs are testable in node.
import { isStaleActiveSession, type ActiveMcatSession } from "@/lib/mcat/foundation";
import { isSameTimerState } from "@/lib/mcat/timer";

/** What a finished read of the saved timer may do with this page's copy. */
export type McatTimerReadOutcome =
  /** Replace this page's copy with the saved timer. */
  | "use-saved"
  /** The timer changed on this page during the read, so this page's copy is newer. */
  | "changed-during-read"
  /** A save from this page was still unanswered or had failed when the read began, so this page's copy is newer. */
  | "unsaved-change";

export type McatTimerSync = {
  /** A save of this page's copy is starting. Call the result once it succeeds or fails. */
  saving(): (saved: boolean) => void;
  /** Forget earlier saves, as on a new sign-in, whose read should win. */
  reset(): void;
  /** A read of the saved timer is starting. Call the result once it answers. */
  beginRead(): () => McatTimerReadOutcome;
};

export function createMcatTimerSync(): McatTimerSync {
  let started = 0;
  let confirmed = 0;
  let unanswered = 0;
  // Bumped by reset(), so saves from before it no longer count.
  let generation = 0;
  return {
    saving() {
      const save = ++started;
      const ownGeneration = generation;
      unanswered += 1;
      let answered = false;
      return (saved) => {
        if (answered || ownGeneration !== generation) return;
        answered = true;
        unanswered -= 1;
        if (saved) confirmed = Math.max(confirmed, save);
      };
    },
    reset() {
      generation += 1;
      unanswered = 0;
      confirmed = started;
    },
    beginRead() {
      const before = started;
      // Every save so far answered, the latest one successfully: Supabase
      // holds this page's copy, and the read sees anything newer from elsewhere.
      const settled = unanswered === 0 && confirmed === before;
      return () => (started !== before ? "changed-during-read" : settled ? "use-saved" : "unsaved-change");
    },
  };
}

/** How often /mcat reads the saved timer while it stays in view (spec §15.6). */
export const MCAT_TIMER_POLL_MS = 30_000;
/** A read still waiting this long gives way to a new one, so a stuck request can't block later reads. */
export const MCAT_TIMER_READ_GIVES_WAY_MS = 10_000;
/** The longest a read waits for the plan days before showing a different timer. */
export const MCAT_TIMER_RELOAD_WAIT_MS = 5_000;

/** What one read of the saved timer works with; useMcatControlCenter supplies them. */
export type McatTimerReadHooks = {
  now(): number;
  /** Loads the saved timer from Supabase. */
  fetchSaved(): Promise<ActiveMcatSession | null>;
  /** This page's copy of the timer right now. */
  current(): ActiveMcatSession | null;
  /**
   * Reloads the plan days. The other device that changed the timer (Start,
   * Mark done) changed its day too, and this page's plan may be up to a
   * minute old.
   */
  reloadPlan(): Promise<unknown>;
  /** False once the page has moved on (unmounted, or another sign-in). */
  wanted(): boolean;
  /** Makes the saved timer this page's copy. */
  adopt(saved: ActiveMcatSession | null): void;
  /** Clears a saved leftover (isStaleActiveSession) everywhere, and says so. */
  dropLeftover(saved: ActiveMcatSession): void;
  /** Saves this page's copy again: it changed during the read. */
  resave(): void;
  /**
   * This page's change replaced a saved timer the page never showed, one
   * started or kept on another device: the click that brought this window
   * back landed before the read answered. Says what became of its minutes.
   */
  overwrote(saved: ActiveMcatSession): void;
  /** Runs after every read the page still wants, answered or failed. */
  finished(): void;
};

/** Waits for `work`, but no longer than `ms`. */
async function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work.then(
        () => undefined,
        () => undefined,
      ),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Reads the saved timer, for when /mcat opens, comes back into view or back
 * online, and every MCAT_TIMER_POLL_MS while it stays in view. One read at a
 * time: a call while a read is under way does nothing, unless that read has
 * waited MCAT_TIMER_READ_GIVES_WAY_MS (or the clock was set back meanwhile),
 * in which case the new read replaces it and the old one's answer is ignored.
 */
export function createMcatTimerReader(sync: McatTimerSync, hooks: McatTimerReadHooks): () => Promise<void> {
  let latest = 0;
  let underWaySince: number | null = null;
  return async () => {
    const startedAt = hooks.now();
    // A clock set back while a read hangs mustn't hold back every later read.
    const waited = underWaySince === null ? null : startedAt - underWaySince;
    if (waited !== null && waited >= 0 && waited < MCAT_TIMER_READ_GIVES_WAY_MS) return;
    const id = ++latest;
    underWaySince = startedAt;
    const live = () => id === latest && hooks.wanted();
    const outcome = sync.beginRead();
    const before = hooks.current();
    try {
      let saved: ActiveMcatSession | null;
      try {
        saved = await hooks.fetchSaved();
      } catch {
        return; // Offline or failed: keep this page's copy.
      }
      if (!live()) return;
      const local = hooks.current();
      // Nothing to reload for when this page keeps its own copy anyway.
      if (!isSameTimerState(saved, local) && outcome() !== "unsaved-change") {
        if (saved && saved.startedAt !== local?.startedAt) {
          // A timer this page doesn't have: its day may have been started or
          // finished on the other device, so it shows only once the plan days
          // are fresh (a day marked done there then shows as waiting to be
          // logged, not as a paused session to resume). Not forever, though.
          await settleWithin(hooks.reloadPlan(), MCAT_TIMER_RELOAD_WAIT_MS);
          if (!live()) return;
        } else {
          // This same timer changed elsewhere, or no timer: it shows at once,
          // because acting on the old copy would undo the other device's
          // change. The plan days reload alongside. Until they land (about a
          // second), the page judges the timer against the days from before
          // the change, which matters where the other device changed the
          // timer's day too. Stop & log on a Study now session it just moved
          // onto a day logs it ad hoc and takes it off that day. A timer whose
          // day was just marked done there still acts as a paused session:
          // Topic details points it at another topic instead of starting a
          // new timer, and Start's toast says to add its minutes with Log
          // session, not in that day's log. Waiting wouldn't help: a click
          // would then act on the old copy, as one before the read answers
          // does (spec §15.6).
          void hooks.reloadPlan().catch(() => undefined);
        }
      }
      // Asked only now, so a change the person made while the plan reloaded
      // still counts as theirs.
      const result = outcome();
      if (result === "use-saved") {
        if (saved && isStaleActiveSession(saved, hooks.now())) hooks.dropLeftover(saved);
        else if (!isSameTimerState(saved, hooks.current())) hooks.adopt(saved);
      } else if (result === "changed-during-read") {
        // The person changed the timer meanwhile; make sure that copy is saved.
        hooks.resave();
        const now = hooks.current();
        if (saved && saved.startedAt !== before?.startedAt && saved.startedAt !== now?.startedAt) hooks.overwrote(saved);
      }
      // On "unsaved-change" this page's copy stays; its next save goes out as usual.
    } finally {
      if (id === latest) {
        underWaySince = null;
        if (hooks.wanted()) hooks.finished();
      }
    }
  };
}

/** Where reads of the saved timer are triggered: the page's window and document (tests pass fakes). */
export type McatTimerReadTriggers = {
  win: Pick<Window, "addEventListener" | "removeEventListener" | "setInterval" | "clearInterval">;
  doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
};

/**
 * Calls `read` now, whenever the page comes back into view (a tab switch,
 * window focus, the phone waking) or back online, and every
 * MCAT_TIMER_POLL_MS while it stays in view: a window that keeps focus fires
 * no event when the person comes back from the phone. Returns the cleanup.
 */
export function watchMcatTimerReads(read: () => void, { win, doc }: McatTimerReadTriggers): () => void {
  const readIfVisible = () => {
    if (doc.visibilityState === "visible") read();
  };
  read();
  doc.addEventListener("visibilitychange", readIfVisible);
  win.addEventListener("focus", read);
  win.addEventListener("online", read);
  const poll = win.setInterval(readIfVisible, MCAT_TIMER_POLL_MS);
  return () => {
    doc.removeEventListener("visibilitychange", readIfVisible);
    win.removeEventListener("focus", read);
    win.removeEventListener("online", read);
    win.clearInterval(poll);
  };
}
