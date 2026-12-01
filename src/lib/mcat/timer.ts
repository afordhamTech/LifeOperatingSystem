// How the study timer relates to the plan days in a snapshot (spec §15.6).
// Shared by the actions (what Start, Mark done and Stop do with a timer) and
// the timer card (what it shows), so the two can't disagree.
import { toDateKey } from "@/lib/date-helpers";
import { activeSessionElapsedMs, type ActiveMcatSession } from "@/lib/mcat/foundation";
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
 * A Study now session in progress: on no plan day, not left over from a day
 * that went away, and started today. Start and Mark done treat it as that
 * day's study; any other timer gives way or is left alone.
 */
export function isLiveStudyNow(timer: ActiveMcatSession, today: string): boolean {
  return !timer.occurrenceId && !timer.detachedFrom && toDateKey(new Date(timer.startedAt)) === today;
}
