// Which copy of the study timer wins when /mcat reads the saved one
// (spec §15.6). Supabase's copy wins, so a page left open picks up a timer
// changed on another device or in another tab, unless this page changed the
// timer and Supabase hasn't confirmed that yet. Kept out of the hook so the
// rule and the read itself are testable in node.
import type { ActiveMcatSession } from "@/lib/mcat/foundation";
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

/** What one read of the saved timer works with; useMcatControlCenter supplies them. */
export type McatTimerReadHooks = {
  /** Loads the saved timer from Supabase. */
  fetchSaved(): Promise<ActiveMcatSession | null>;
  /** This page's copy of the timer right now. */
  current(): ActiveMcatSession | null;
  /**
   * Reloads the plan days. The other device that changed the timer (Start,
   * Mark done) changed its day too, and this page's plan may be up to a
   * minute old, so a timer from elsewhere is shown against the days as they
   * are now. Without it, a day finished on the phone would still look under
   * way here, and its timer would look resumable.
   */
  reloadPlan(): Promise<unknown>;
  /** False once the page has moved on (unmounted, or another sign-in). */
  wanted(): boolean;
  /** Makes the saved timer this page's copy. */
  adopt(saved: ActiveMcatSession | null): void;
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

/**
 * Reads the saved timer, for when /mcat opens or comes back into view. A call
 * while a read is under way does nothing.
 */
export function createMcatTimerReader(sync: McatTimerSync, hooks: McatTimerReadHooks): () => Promise<void> {
  let reading = false;
  return async () => {
    if (reading) return;
    reading = true;
    const outcome = sync.beginRead();
    const before = hooks.current();
    try {
      let saved: ActiveMcatSession | null;
      try {
        saved = await hooks.fetchSaved();
      } catch {
        return; // Offline or failed: keep this page's copy.
      }
      if (!hooks.wanted()) return;
      if (!isSameTimerState(saved, hooks.current())) {
        try {
          await hooks.reloadPlan();
        } catch {
          // Show it against the plan this page has; the next load corrects it.
        }
        if (!hooks.wanted()) return;
      }
      // Asked only now, so a change the person made while the plan reloaded
      // still counts as theirs.
      const result = outcome();
      if (result === "use-saved") {
        hooks.adopt(saved);
      } else if (result === "changed-during-read") {
        // The person changed the timer meanwhile; make sure that copy is saved.
        hooks.resave();
        const now = hooks.current();
        if (saved && saved.startedAt !== before?.startedAt && saved.startedAt !== now?.startedAt) hooks.overwrote(saved);
      }
      // On "unsaved-change" this page's copy stays; its next save goes out as usual.
    } finally {
      reading = false;
      if (hooks.wanted()) hooks.finished();
    }
  };
}
