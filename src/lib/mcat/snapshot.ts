// The MCAT read model (spec §8, §15.7): a pure, total function from what the
// loader fetched to everything the page and the AI export show. Plan progress
// comes from occurrences, task actionability from linked tasks, analytics from
// sessions / errors / topics / CARS. It never throws.
import { getWeekStartDateKey, toDateKey } from "@/lib/date-helpers";
import { getFoundationProgress, getMcatSummary, getStudyStreak, type McatFoundationState } from "@/lib/mcat/foundation";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import { planMcatPickUp } from "@/lib/mcat/pick-up";
import { successConditionForLearningType, type McatPlanOccurrence } from "@/lib/mcat/plan";
import { rankRecentErrors, rankWeakTopics } from "@/lib/mcat/ranking";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import type {
  McatControlCenterSnapshot,
  McatPlanState,
  McatSnapshotInput,
  McatTodayCommand,
  McatWeeklyProgress,
} from "@/lib/mcat/types";

const TOTAL_DAYS = 70;
/** Days behind at which the plan counts as far behind (spec §15.1). */
export const MCAT_STALE_DAYS_BEHIND = 7;
/**
 * How long a finished, unlogged day is still asked about. Past a week the
 * results are hard to recall, so the page stops asking; the day stays done.
 */
export const MCAT_LOGGING_WINDOW_DAYS = 7;

/** Not started and not finished: what overdue detection counts (spec §8). */
function isOpen(o: McatPlanOccurrence): boolean {
  return o.status === "planned" || o.status === "available";
}

function byDayIndex(a: McatPlanOccurrence, b: McatPlanOccurrence): number {
  return a.template_day_index - b.template_day_index;
}

// Local-calendar week of a YYYY-MM-DD date (spec §14.3). A bare
// `YYYY-MM-DDT00:00:00` parses as local time, so no UTC shift.
function weekKey(dateKey: string): string {
  return getWeekStartDateKey(new Date(`${dateKey}T00:00:00`));
}

function weekTarget(weekIndex: number | null): number | null {
  if (weekIndex == null) return null;
  return MCAT_PHASE_0_TEMPLATE.weekly_minute_targets[weekIndex - 1] ?? null;
}

/** The chronological queue position: in progress, else the first open day. */
function queuePosition(occurrences: McatPlanOccurrence[]): McatPlanOccurrence | null {
  const ordered = [...occurrences].sort(byDayIndex);
  return ordered.find((o) => o.status === "in_progress") ?? ordered.find(isOpen) ?? null;
}

function buildPlanState(input: McatSnapshotInput, behind: McatPlanOccurrence[]): McatPlanState {
  const { occurrences, planInstance } = input;
  const base = {
    totalDays: TOTAL_DAYS,
    seedStartDate: planInstance?.seed_start_date ?? null,
    seedEndDate: planInstance?.seed_end_date ?? null,
  };
  if (occurrences.length === 0) {
    return {
      ...base, seeded: false, status: "not_started", dayIndex: null, weekIndex: null,
      daysCompleted: 0, daysSkipped: 0, daysRemaining: TOTAL_DAYS, daysBehind: 0, isStale: false,
      currentWeekTargetMinutes: null, statusLabel: "Not started",
      explanation: "Phase 0 isn't set up yet. Start the plan to generate your 70 study days.",
    };
  }

  const completed = occurrences.filter((o) => o.status === "completed").length;
  const skipped = occurrences.filter((o) => o.status === "skipped").length;
  const remaining = Math.max(0, TOTAL_DAYS - completed - skipped);
  const position = queuePosition(occurrences);
  const dayIndex = position?.template_day_index ?? null;
  const weekIndex = position?.template_week_index ?? null;
  const target = weekTarget(weekIndex);
  const daysBehind = behind.length;
  const isStale = daysBehind >= MCAT_STALE_DAYS_BEHIND;
  const status: McatPlanState["status"] =
    occurrences.length < TOTAL_DAYS ? "partial" : remaining === 0 || !position ? "complete" : "active";

  let explanation: string;
  if (status === "partial") {
    explanation = `The plan is only partly set up (${occurrences.length} of 70 days). Resume seeding to add the missing days.`;
  } else if (status === "complete") {
    explanation = `Phase 0 is finished: ${completed} of 70 days done${skipped ? `, ${skipped} skipped` : ""}.`;
  } else {
    // How far behind the dates are is the pick-up offer's business, not a
    // number to carry around (see pick-up.ts).
    explanation = `Day ${dayIndex} of 70 · Week ${weekIndex} · ${completed} done` + (daysBehind === 0 ? " · on track" : "");
  }

  return {
    ...base, seeded: true, status, dayIndex, weekIndex, daysCompleted: completed, daysSkipped: skipped,
    daysRemaining: remaining, daysBehind, isStale, currentWeekTargetMinutes: target,
    statusLabel:
      status === "partial" ? "Partly set up"
      : status === "complete" ? "Complete"
      : daysBehind === 0 ? "On track"
      : isStale ? "Far behind"
      : "Behind",
    explanation,
  };
}

/** The local calendar date an ISO instant falls on. */
function localDateOf(instant: string | null | undefined): string | null {
  if (!instant) return null;
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? null : toDateKey(date);
}

/**
 * The day a plan day's session counts toward: the local day it was finished,
 * so a day done Sunday and logged Monday still counts for Sunday's streak and
 * week. A day not finished yet, or a bad timestamp, counts for today; a
 * finish time in the future (clock skew) never moves it past today.
 */
export function planDayStudyDate(occurrence: Pick<McatPlanOccurrence, "completed_at"> | null | undefined, today: string): string {
  const finished = localDateOf(occurrence?.completed_at);
  return finished && finished < today ? finished : today;
}

function needsLog(o: McatPlanOccurrence, logged: Set<string>): boolean {
  return o.status === "completed" && !logged.has(o.id) && !o.logging_dismissed_at;
}

/** Finished within MCAT_LOGGING_WINDOW_DAYS of today (a day with no finish time counts). */
function finishedRecently(o: McatPlanOccurrence, today: string): boolean {
  const finished = localDateOf(o.completed_at);
  if (!finished) return true;
  const cutoff = new Date(`${today}T12:00:00`);
  cutoff.setDate(cutoff.getDate() - MCAT_LOGGING_WINDOW_DAYS);
  return finished >= toDateKey(cutoff);
}

function currentOccurrence(input: McatSnapshotInput, logged: Set<string>): McatPlanOccurrence | null {
  const ordered = [...input.occurrences].sort(byDayIndex);
  const inProgress = ordered.find((o) => o.status === "in_progress");
  if (inProgress) return inProgress;
  // Just finished today and not logged yet: keep it current so "Log results"
  // is the next thing offered (spec §15.7).
  const finishedToday = ordered
    .filter((o) => needsLog(o, logged) && localDateOf(o.completed_at) === input.today)
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""))[0];
  if (finishedToday) return finishedToday;
  return ordered.find(isOpen) ?? null;
}

function buildTodayCommand(
  input: McatSnapshotInput,
  occurrence: McatPlanOccurrence | null,
  planState: McatPlanState,
): McatTodayCommand {
  const empty = { estimatedMinutes: null, topic: null, learningType: null, dayLabel: null };
  if (!planState.seeded) {
    return {
      ...empty,
      label: "Start the Phase 0 plan",
      description: "Generate your 70-day Phase 0 study plan to begin.",
      primaryAction: "Start Phase 0 plan",
      state: "unseeded",
      why: "Phase 0 builds the foundation the later MCAT phases sit on.",
      successCondition: "70 plan days are generated, starting today.",
      guidance: "Set up the plan first.",
    };
  }
  if (!occurrence) {
    return {
      ...empty,
      label: "Phase 0 is finished",
      description: "Every plan day is done or skipped. Start a new plan when you're ready for another round.",
      primaryAction: "Start a new plan",
      state: "plan_complete",
      why: "All 70 plan days are done or skipped.",
      successCondition: "Review your weakest topics before starting another round.",
      guidance: "Phase 0 is done. Review weak topics or start a new plan.",
    };
  }

  const dayLabel = `Day ${occurrence.template_day_index} of 70`;
  const overdue = (occurrence.status === "planned" || occurrence.status === "available") && occurrence.planned_date < input.today;
  const base = {
    label: occurrence.title,
    description: occurrence.description ?? "",
    estimatedMinutes: occurrence.estimated_minutes,
    topic: occurrence.topic,
    learningType: occurrence.learning_type,
    dayLabel,
    // No "it was planned for May 22": the old date only says what didn't happen.
    why: `${dayLabel} keeps Phase 0 chronological: start it, finish it, then advance.`,
    successCondition: successConditionForLearningType(occurrence.learning_type, occurrence.topic),
  };
  if (occurrence.status === "in_progress") {
    const startedOn = localDateOf(occurrence.started_at);
    return {
      ...base,
      primaryAction: "Mark done",
      state: "in_progress",
      guidance:
        startedOn && startedOn < input.today
          ? `You started this on ${formatDayLabel(startedOn)}. Mark it done if you finished it.`
          : "Finish this block, then mark it done.",
    };
  }
  if (occurrence.status === "completed") {
    return { ...base, primaryAction: "Log results", state: "completed_needs_logging", guidance: "Log what happened while it's fresh." };
  }
  if (overdue) {
    return { ...base, primaryAction: "Start", state: "overdue", guidance: "Next in your plan." };
  }
  const loggedToday =
    input.sessions.some((s) => s.date === input.today) || input.carsEntries.some((c) => c.date === input.today);
  return {
    ...base,
    primaryAction: "Start",
    state: "ready",
    guidance: loggedToday
      ? "You've already logged today. Review mistakes, or stop here."
      : "Do this first. Don't browse topics until it's logged.",
  };
}

function buildWeeklyProgress(input: McatSnapshotInput, planState: McatPlanState): McatWeeklyProgress {
  const thisWeek = weekKey(input.today);
  const inWeek = (dateKey: string) => weekKey(dateKey) === thisWeek;
  const weekDays = input.occurrences.filter((o) => inWeek(o.planned_date));
  const weekSessions = input.sessions.filter((s) => inWeek(s.date));
  const weekCars = input.carsEntries.filter((c) => inWeek(c.date));

  // The plan week scheduled for this calendar week; when no plan days fall in
  // it (a plan that is behind or not yet started), the queue position's week.
  const weekCounts = new Map<number, number>();
  for (const o of weekDays) weekCounts.set(o.template_week_index, (weekCounts.get(o.template_week_index) ?? 0) + 1);
  const scheduledWeek = [...weekCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  const weekIndex = scheduledWeek ?? planState.weekIndex;

  const minutesDone = weekSessions.reduce((sum, s) => sum + s.minutes, 0) + weekCars.reduce((sum, c) => sum + c.minutes, 0);
  const attempted = weekSessions.reduce((sum, s) => sum + s.questionsAttempted, 0) + weekCars.reduce((sum, c) => sum + c.questionsAttempted, 0);
  const correct = weekSessions.reduce((sum, s) => sum + s.questionsCorrect, 0) + weekCars.reduce((sum, c) => sum + c.questionsCorrect, 0);
  const minutesTarget = weekTarget(weekIndex) ?? 0;

  return {
    weekIndex,
    daysScheduled: weekDays.length,
    daysCompleted: weekDays.filter((o) => o.status === "completed").length,
    daysSkipped: weekDays.filter((o) => o.status === "skipped").length,
    minutesDone,
    minutesTarget,
    adherencePct: minutesTarget > 0 ? Math.round((minutesDone / minutesTarget) * 100) : 0,
    accuracyThisWeek: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
    sessionsThisWeek: weekSessions.length,
    questionsThisWeek: attempted,
  };
}

export function getMcatControlCenterSnapshot(input: McatSnapshotInput): McatControlCenterSnapshot {
  const logged = new Set(
    input.sessions.map((s) => s.occurrenceId).filter((id): id is string => typeof id === "string" && id !== ""),
  );
  const overdue = input.occurrences
    .filter((o) => isOpen(o) && o.planned_date < input.today)
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date) || byDayIndex(a, b));
  const needsLogging = input.occurrences
    .filter((o) => needsLog(o, logged) && finishedRecently(o, input.today))
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "") || byDayIndex(a, b));

  const planState = buildPlanState(input, overdue);
  const occurrence = currentOccurrence(input, logged);
  const committedTask =
    (occurrence &&
      (input.tasks.find((t) => t.mcat_occurrence_id === occurrence.id) ??
        (occurrence.linked_task_id ? input.tasks.find((t) => t.id === occurrence.linked_task_id) : undefined))) ??
    null;

  const state: McatFoundationState = {
    stage: "Foundation Builder",
    topics: input.topics,
    sessions: input.sessions,
    errors: input.errors,
    carsEntries: input.carsEntries,
    updatedAt: input.today,
  };
  // Local noon keeps the helpers' date math away from midnight edges.
  const todayNoon = new Date(`${input.today}T12:00:00`);
  const summary = getMcatSummary(state, todayNoon);

  return {
    asOfDate: input.today,
    planState,
    today: {
      occurrence,
      committedTask,
      command: buildTodayCommand(input, occurrence, planState),
      hasActiveSession: input.hasActiveSession,
      hasLoggedToday:
        input.sessions.some((s) => s.date === input.today) || input.carsEntries.some((c) => c.date === input.today),
    },
    weeklyProgress: buildWeeklyProgress(input, planState),
    overdue,
    pickUp: planMcatPickUp(input.occurrences, input.today),
    needsLogging,
    metrics: {
      foundationProgressPct: getFoundationProgress(state),
      overallAccuracy: summary.accuracy,
      streak: getStudyStreak(state, todayNoon),
      flashcardsDue: summary.flashcardsDue,
      totalMinutes:
        input.sessions.reduce((sum, s) => sum + s.minutes, 0) + input.carsEntries.reduce((sum, c) => sum + c.minutes, 0),
    },
    weakTopics: rankWeakTopics(input.topics, 5),
    recentErrors: rankRecentErrors(input.errors, 10),
    topics: input.topics,
    sessions: input.sessions,
    errors: input.errors,
    carsEntries: input.carsEntries,
    occurrences: input.occurrences,
  };
}
