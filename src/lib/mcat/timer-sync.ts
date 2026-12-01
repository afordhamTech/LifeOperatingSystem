// Which copy of the study timer wins when /mcat reads the saved one
// (spec §15.6). Supabase's copy wins, so a page left open picks up a timer
// changed on another device or in another tab, unless this page changed the
// timer and Supabase hasn't confirmed that yet. Kept out of the hook so the
// rule is testable in node.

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
