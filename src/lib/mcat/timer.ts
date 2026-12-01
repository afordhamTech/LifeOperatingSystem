// How the study timer relates to the plan days in a snapshot (spec §15.6).
// Shared by the actions (what Start, Mark done and Stop do with a timer) and
// the timer card (what it shows), so the two can't disagree.
import { toDateKey } from "@/lib/date-helpers";
import { activeSessionElapsedMs, activeSessionLastUsedAt, type ActiveMcatSession } from "@/lib/mcat/foundation";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { McatControlCenterSnapshot } from "@/lib/mcat/types";

type PlanDays = Pick<McatControlCenterSnapshot, "occurrences" | "sessions">;

/** The loaded plan day the timer is on, if any. */
export function timerPlanDay(timer: ActiveMcatSession, plan: PlanDays): McatPlanOccurrence | null {
  return timer.occurrenceId ? plan.occurrences.find((o) => o.id === timer.occurrenceId) ?? null : null;
}

/** The day already has its one session (perhaps logged from another device). */
export function planDayHasLog(plan: PlanDays, occurrenceId: string): boolean {
  return plan.sessions.some((s) => s.occurrenceId === occurrenceId);
}

/**
 * A plan day a timer's minutes may be logged against: loaded, under way or
 * finished, and not logged yet. A second session for a day fails on
 * mcat_sessions_occurrence_unique_idx, and a skipped, moved or not-yet-started
 * day isn't what the timer measured, so anything else is logged ad hoc.
 */
export function canLogPlanDay(plan: PlanDays, occurrenceId: string): boolean {
  const occurrence = plan.occurrences.find((o) => o.id === occurrenceId);
  return Boolean(
    occurrence &&
      (occurrence.status === "in_progress" || occurrence.status === "completed") &&
      !planDayHasLog(plan, occurrenceId),
  );
}

/**
 * The finished plan day a timer is still on: kept by Mark done for "log
 * later", or running when the day was finished in the Daily OS or on another
 * device. Such a timer only waits to be logged or discarded.
 */
export function timerFinishedDay(timer: ActiveMcatSession, plan: PlanDays): McatPlanOccurrence | null {
  const day = timerPlanDay(timer, plan);
  return day?.status === "completed" ? day : null;
}

/**
 * When a running timer's day was finished elsewhere, the study ended then, so
 * the clock stops at the day's completed_at instead of counting the idle time
 * until the next visit. Null when the clock runs to now.
 */
export function timerStopsAt(timer: ActiveMcatSession, plan: PlanDays): number | null {
  if (!timer.isRunning) return null;
  const finishedAt = Date.parse(timerFinishedDay(timer, plan)?.completed_at ?? "");
  return Number.isFinite(finishedAt) ? finishedAt : null;
}

/** Elapsed study time as of `now`, stopping at the day's finish (see timerStopsAt). */
export function timerElapsedMs(timer: ActiveMcatSession, plan: PlanDays, now: number): number {
  const stopsAt = timerStopsAt(timer, plan);
  return activeSessionElapsedMs(timer, stopsAt === null ? now : Math.min(now, stopsAt));
}

/**
 * The timer paused at its day's finish, once a snapshot shows that a running
 * timer's day was finished elsewhere. Saving it paused makes the stop final:
 * a later snapshot without that day (a restart on another device) can't start
 * the clock again. Null when the timer needs no change.
 */
export function timerPausedAtFinish(timer: ActiveMcatSession, plan: PlanDays, now: number): ActiveMcatSession | null {
  if (timerStopsAt(timer, plan) === null) return null;
  return { ...timer, elapsedMs: timerElapsedMs(timer, plan, now), isRunning: false, lastResumedAt: null, pausedAt: now };
}

/**
 * Both copies are the same timer in the same running stretch: started
 * together, on the same day, running since the same resume. A change worked
 * out from one copy without the person acting (the pause at a day's finish)
 * may replace only such a copy, never a timer changed elsewhere meanwhile.
 * saveMcatActiveSessionIfStillRunning applies the same test in Supabase.
 */
export function isSameRunningStretch(a: ActiveMcatSession | null, b: ActiveMcatSession | null): boolean {
  return Boolean(
    a &&
      b &&
      a.isRunning &&
      b.isRunning &&
      a.startedAt === b.startedAt &&
      a.lastResumedAt === b.lastResumedAt &&
      (a.occurrenceId ?? null) === (b.occurrenceId ?? null),
  );
}

/** Says what became of a leftover's minutes when it is dropped on load (see isStaleActiveSession). */
export function staleTimerMessage(saved: ActiveMcatSession): string {
  const since = new Date(activeSessionLastUsedAt(saved)).toLocaleDateString();
  const minutes = Math.round(saved.elapsedMs / 60_000);
  const addThem = "If those minutes should count, add them with Log session.";
  if (saved.isRunning) {
    // A clock left running for a day measured nothing real after its last
    // resume, but the minutes it held before then are real study.
    return minutes >= 1
      ? `Cleared a study timer left running since ${since}. It held ${minutes} min from before then. ${addThem}`
      : `Cleared a study timer left running since ${since}.`;
  }
  return minutes >= 1
    ? `Cleared an old paused study timer from ${since} (${minutes} min). ${addThem}`
    : `Cleared an old study timer from ${since}.`;
}

/**
 * A Study now session in progress: on no plan day, not left over from a day
 * that went away, and started today. Start and Mark done treat it as that
 * day's study; any other timer gives way or is left alone.
 */
export function isLiveStudyNow(timer: ActiveMcatSession, today: string): boolean {
  return !timer.occurrenceId && !timer.detachedFrom && toDateKey(new Date(timer.startedAt)) === today;
}
