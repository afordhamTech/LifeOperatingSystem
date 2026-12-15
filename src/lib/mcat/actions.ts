// Every MCAT mutation and timer operation, as plain functions over the
// current snapshot (spec §14.1). The React hook binds them to state, toasts,
// and query invalidation; keeping the logic here makes it testable in node.
import {
  applyMcatSrsReview,
  type ActiveMcatSession,
  type McatSrsRating,
  type McatTopic,
  type McatTopicStatus,
} from "@/lib/mcat/foundation";
import { buildOccurrenceTaskPayload, localMidnightIso } from "@/lib/mcat/materialize";
import { planMcatPickUp, type McatPickUpMove } from "@/lib/mcat/pick-up";
import { applyErrorToTopic, applySessionToTopic, topicToProgressRow } from "@/lib/mcat/progress";
import {
  deleteMcatCarsEntry,
  deleteMcatError,
  deleteMcatSession,
  dismissMcatOccurrenceLogging,
  insertMcatCarsEntry,
  rpcLogError,
  rpcLogSession,
  rpcMarkDone,
  rpcMoveOccurrence,
  rpcRestartPlan,
  rpcSeedPhase0,
  rpcSkipOccurrence,
  rpcStartOccurrence,
  setMcatErrorResolved,
  upsertMcatTopicProgress,
} from "@/lib/mcat/repository";
import { buildSeedPayload, seedStartFor } from "@/lib/mcat/seed";
import { planDayStudyDate } from "@/lib/mcat/snapshot";
import {
  canLogPlanDay,
  describeReplacedTimer,
  isLiveStudyNow,
  planDayHasLog,
  timerElapsedMs,
  timerFinishedDay,
  type McatPlanDays,
  type McatReplacedTimer,
} from "@/lib/mcat/timer";
import { topicIdForOccurrence } from "@/lib/mcat/topic-map";
import type { McatControlCenterSnapshot, McatPlanInstance } from "@/lib/mcat/types";

/** What "Pick up from today" did: the days moved, and where the plan now runs. */
export type McatPickUpResult = { moved: number; startsOn: string; endsOn: string } | null;

/** Moves at once for "Pick up from today": quick, without flooding the API. */
const PICK_UP_CONCURRENCY = 4;

/**
 * Runs every move, a few at a time. On a failure it starts no more, lets the
 * ones under way finish, and says how far it got. Each move is one row, so a
 * partial run leaves a consistent plan that a second run completes.
 */
async function moveDays(moves: McatPickUpMove[], move: (m: McatPickUpMove) => Promise<void>): Promise<number> {
  let next = 0;
  let moved = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (failure === null && next < moves.length) {
      const m = moves[next++];
      try {
        await move(m);
        moved += 1;
      } catch (error) {
        failure ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PICK_UP_CONCURRENCY, moves.length) }, worker));
  if (failure !== null) {
    const reason = failure instanceof Error ? failure.message : "unknown error";
    throw new Error(`moved ${moved} of ${moves.length} days, then ${reason}. Press it again to move the rest.`);
  }
  return moved;
}

export type McatTimerStore = {
  get(): ActiveMcatSession | null;
  /** Persist the timer (state, localStorage mirror, Supabase). */
  set(next: ActiveMcatSession | null): void;
};

export type McatActionDeps = {
  userId: string;
  today: string;
  snapshot: McatControlCenterSnapshot;
  planInstance: McatPlanInstance | null;
  timer: McatTimerStore;
  now(): number;
  /**
   * The newest plan days loaded, for judging a timer after an await: a read
   * of the saved timer may have brought in another device's timer, and its
   * day, since `snapshot` was taken. Defaults to `snapshot`.
   */
  latestPlan?: () => McatPlanDays;
};

/**
 * What the log dialog opens with after Mark done or Stop (spec §15.6).
 * `timerStartedAt` names the timer the minutes came from, so logging them
 * clears that timer and never a newer one taken from another device while
 * the dialog was open.
 */
export type McatLogPrefill = { occurrenceId: string | null; topicId: string | null; minutes: number; timerStartedAt: number };

export type { McatReplacedTimer };

export type McatLogSessionInput = {
  topicId: string;
  occurrenceId: string | null;
  minutes: number;
  questionsAttempted: number;
  questionsCorrect: number;
  confidenceBefore: number | null;
  confidenceAfter: number | null;
  mistakeTypes: string[];
  notes: string;
  flashcardsMade: number;
  /** The log closes out the running timer. */
  fromTimer?: boolean;
  /**
   * The timer the minutes came from (its startedAt), when they came from one.
   * Logging clears that timer only, whatever timer is current by then.
   */
  timerStartedAt?: number | null;
};

export type McatCarsInput = {
  passages: number;
  questionsAttempted: number;
  questionsCorrect: number;
  errorTypes: string[];
  minutes: number;
};

function wholeMinutes(ms: number): number {
  return Math.max(1, Math.round(ms / 60_000));
}

function nonNegativeInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

export function createMcatActions(deps: McatActionDeps) {
  const { userId, today, snapshot, timer } = deps;

  const topicById = (topicId: string): McatTopic => {
    const topic = snapshot.topics.find((t) => t.id === topicId);
    if (!topic) throw new Error(`Unknown topic: ${topicId}`);
    return topic;
  };

  const occurrenceById = (occurrenceId: string) => {
    const occurrence = snapshot.occurrences.find((o) => o.id === occurrenceId);
    if (!occurrence) throw new Error("That plan day is no longer loaded. Refresh and try again.");
    return occurrence;
  };

  /** Elapsed time as of now; a timer whose day was finished elsewhere stops at that finish. */
  const elapsedOf = (current: ActiveMcatSession) => timerElapsedMs(current, snapshot, deps.now());

  /**
   * Logging a second session for a day fails on
   * mcat_sessions_occurrence_unique_idx, so a day that can't take one is
   * logged ad hoc instead.
   */
  const canLogAgainst = (occurrenceId: string): boolean => canLogPlanDay(snapshot, occurrenceId);

  const startTimer = (topicId: string, occurrenceId: string | null) => {
    const at = deps.now();
    timer.set({ topicId, elapsedMs: 0, isRunning: true, lastResumedAt: at, startedAt: at, pausedAt: null, occurrenceId, detachedFrom: null });
  };

  const pauseTimer = () => {
    const current = timer.get();
    if (!current || !current.isRunning) return;
    timer.set({ ...current, elapsedMs: elapsedOf(current), isRunning: false, lastResumedAt: null, pausedAt: deps.now() });
  };

  /** Resuming a leftover makes it a session in progress again. */
  const resumeTimer = () => {
    const current = timer.get();
    if (!current || current.isRunning) return;
    timer.set({ ...current, isRunning: true, lastResumedAt: deps.now(), detachedFrom: null });
  };

  /** Pause and hand back what the log dialog needs; logging then clears it. */
  const stopTimer = (): McatLogPrefill | null => {
    const current = timer.get();
    if (!current) return null;
    const elapsed = elapsedOf(current);
    const occurrenceId = current.occurrenceId && canLogAgainst(current.occurrenceId) ? current.occurrenceId : null;
    // Taken off a day it can't be logged against, it is a leftover from then on.
    const detachedFrom = current.occurrenceId && !occurrenceId ? current.occurrenceId : current.detachedFrom ?? null;
    timer.set({ ...current, occurrenceId, detachedFrom, elapsedMs: elapsed, isRunning: false, lastResumedAt: null, pausedAt: deps.now() });
    return { occurrenceId, topicId: current.topicId || null, minutes: wholeMinutes(elapsed), timerStartedAt: current.startedAt };
  };

  const cancelTimer = () => timer.set(null);

  /**
   * Keep the studied minutes but take the timer off a plan day that is going
   * away (skipped, moved, nothing to log, or archived by a restart). Its clock
   * stops there. Stop & log still logs it ad hoc, and the next Start replaces
   * it instead of counting those minutes toward a different day.
   */
  const detachTimer = (occurrenceId: string | null) => {
    const current = timer.get();
    if (!current?.occurrenceId || (occurrenceId !== null && current.occurrenceId !== occurrenceId)) return;
    timer.set({
      ...current,
      occurrenceId: null,
      detachedFrom: current.occurrenceId,
      elapsedMs: elapsedOf(current),
      isRunning: false,
      lastResumedAt: null,
      pausedAt: deps.now(),
    });
  };

  /** Point the running (or paused) timer at a different topic. */
  const setTimerTopic = (topicId: string) => {
    const current = timer.get();
    if (current) timer.set({ ...current, topicId });
  };

  /** What a timer about to be replaced held, for the caller to report; null under a minute. */
  const replacing = (current: ActiveMcatSession | null): McatReplacedTimer | null =>
    describeReplacedTimer(current, deps.latestPlan?.() ?? snapshot, deps.now());

  return {
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
    cancelTimer,
    setTimerTopic,

    async seedPlan(): Promise<void> {
      await rpcSeedPhase0(buildSeedPayload(seedStartFor(deps.planInstance, today)));
    },

    async restartPlan(startDate: string): Promise<void> {
      await rpcRestartPlan(buildSeedPayload(startDate));
      detachTimer(null);
    },

    /**
     * Starts the day and its timer (spec §14.1 meta, §15.6). A Study now
     * session from today becomes the day's timer, keeping its minutes and
     * topic. Any other timer gives way to a new one, and what it held is
     * returned so the caller can say so.
     */
    async startOccurrence(occurrenceId: string): Promise<McatReplacedTimer | null> {
      const occurrence = occurrenceById(occurrenceId);
      await rpcStartOccurrence(occurrence.id, buildOccurrenceTaskPayload(occurrence, today));
      const dayTopicId = topicIdForOccurrence(occurrence, snapshot.topics) ?? "";
      // A day that already has its session (Stop & log earlier) takes no
      // timer: nothing more can be logged against it, so leave any timer as is.
      if (planDayHasLog(snapshot, occurrence.id)) return null;
      const current = timer.get();
      if (current?.occurrenceId === occurrence.id) {
        resumeTimer();
        return null;
      }
      if (current && isLiveStudyNow(current, today)) {
        timer.set({
          ...current,
          topicId: current.topicId || dayTopicId,
          occurrenceId: occurrence.id,
          isRunning: true,
          lastResumedAt: current.isRunning ? current.lastResumedAt : deps.now(),
        });
        return null;
      }
      // Giving way: a timer kept for a finished day ("log later"), a leftover
      // from a skipped or dismissed day, a Study now session from an earlier
      // day, or a timer on another day, which this start moves back to
      // available (one day in progress at a time).
      const replaced = replacing(current);
      startTimer(dayTopicId, occurrence.id);
      return replaced;
    },

    /**
     * Returns a log prefill when the day's own timer, or a Study now session
     * from today, was going (spec §15.6). The timer is paused and kept on the
     * day, not cleared, so closing the dialog ("log later") keeps the minutes
     * for Log results. Logging the day clears it. A day that already has a
     * session (Stop & log before Mark done) takes no prefill, since a second
     * session for it would fail.
     */
    async markDone(occurrenceId: string): Promise<McatLogPrefill | null> {
      await rpcMarkDone(occurrenceId, null);
      const current = timer.get();
      if (!current || !canLogAgainst(occurrenceId)) return null;
      if (current.occurrenceId !== occurrenceId && !isLiveStudyNow(current, today)) return null;
      const elapsed = elapsedOf(current);
      timer.set({
        ...current,
        occurrenceId,
        detachedFrom: null,
        elapsedMs: elapsed,
        isRunning: false,
        lastResumedAt: null,
        pausedAt: deps.now(),
      });
      return { occurrenceId, topicId: current.topicId || null, minutes: wholeMinutes(elapsed), timerStartedAt: current.startedAt };
    },

    /**
     * Topic details "Start session": points the timer in progress at the
     * topic, keeping its minutes and day. A timer that only waits to log a
     * finished day is never retargeted; it gives way to a new session, and
     * what it held is returned so the caller can say so.
     */
    startTopicSession(topicId: string): McatReplacedTimer | null {
      const current = timer.get();
      if (current && !timerFinishedDay(current, snapshot)) {
        setTimerTopic(topicId);
        return null;
      }
      const replaced = replacing(current);
      startTimer(topicId, null);
      return replaced;
    },

    async skipOccurrence(occurrenceId: string, reason: string): Promise<void> {
      const trimmed = reason.trim();
      if (!trimmed) throw new Error("A reason is required to skip a day.");
      await rpcSkipOccurrence(occurrenceId, trimmed);
      detachTimer(occurrenceId);
    },

    async moveOccurrence(occurrenceId: string, newDate: string): Promise<void> {
      await rpcMoveOccurrence(occurrenceId, newDate, localMidnightIso(newDate));
      // The moved day goes back to planned, so a timer on it stops there.
      detachTimer(occurrenceId);
    },

    /**
     * "Pick up from today" (pick-up.ts): lays the remaining plan days out
     * again from today with mcat_move_occurrence. Planned from the newest
     * load, so pressing it again after a partial failure moves only what is
     * left. A timer on a day that starts over stops there, as with Reschedule.
     */
    async pickUpFromToday(): Promise<McatPickUpResult> {
      const pickUp = planMcatPickUp((deps.latestPlan?.() ?? snapshot).occurrences, today);
      if (!pickUp) return null;
      const moved = await moveDays(pickUp.moves, async (m) => {
        await rpcMoveOccurrence(m.occurrenceId, m.to, localMidnightIso(m.to));
        detachTimer(m.occurrenceId);
      });
      return { moved, startsOn: pickUp.startsOn, endsOn: pickUp.endsOn };
    },

    async dismissLogging(occurrenceId: string): Promise<void> {
      await dismissMcatOccurrenceLogging(userId, occurrenceId);
      // Nothing to log for the day, but a timer still on it keeps its minutes.
      detachTimer(occurrenceId);
    },

    async logSession(input: McatLogSessionInput): Promise<void> {
      const topic = topicById(input.topicId);
      const attempted = nonNegativeInt(input.questionsAttempted);
      const correct = Math.min(nonNegativeInt(input.questionsCorrect), attempted);
      // A plan day logged late counts toward the day it was finished.
      const studiedOn = input.occurrenceId
        ? planDayStudyDate(snapshot.occurrences.find((o) => o.id === input.occurrenceId), today)
        : today;
      const next = applySessionToTopic(
        topic,
        { questionsAttempted: attempted, questionsCorrect: correct, flashcardsMade: input.flashcardsMade, confidenceAfter: input.confidenceAfter },
        studiedOn,
      );
      await rpcLogSession(
        {
          occurrence_id: input.occurrenceId,
          date: studiedOn,
          topic_id: topic.id,
          minutes: nonNegativeInt(input.minutes),
          questions_attempted: attempted,
          questions_correct: correct,
          confidence_before: input.confidenceBefore,
          confidence_after: input.confidenceAfter,
          mistake_types: input.mistakeTypes,
          notes: input.notes,
          flashcards_made: nonNegativeInt(input.flashcardsMade),
        },
        topicToProgressRow(next),
      );
      const current = timer.get();
      if (!current) return;
      // A log made from a timer closes out that timer only. The dialog may
      // have stayed open while this page took a newer timer saved on another
      // device, which these minutes don't cover.
      if (input.timerStartedAt != null) {
        if (current.startedAt === input.timerStartedAt) timer.set(null);
        return;
      }
      if (input.fromTimer || (input.occurrenceId && current.occurrenceId === input.occurrenceId)) timer.set(null);
    },

    async addError(input: { topicId: string; type: string; note: string }): Promise<void> {
      const topic = topicById(input.topicId);
      await rpcLogError(
        { date: today, topic_id: topic.id, type: input.type, note: input.note },
        topicToProgressRow(applyErrorToTopic(topic)),
      );
    },

    async resolveError(errorId: string, resolved: boolean): Promise<void> {
      await setMcatErrorResolved(userId, errorId, resolved);
    },

    async addCarsEntry(input: McatCarsInput): Promise<void> {
      const attempted = nonNegativeInt(input.questionsAttempted);
      await insertMcatCarsEntry({
        userId,
        date: today,
        passages: nonNegativeInt(input.passages),
        questionsAttempted: attempted,
        questionsCorrect: Math.min(nonNegativeInt(input.questionsCorrect), attempted),
        errorTypes: input.errorTypes,
        minutes: nonNegativeInt(input.minutes),
      });
    },

    async setTopicStatus(topicId: string, status: McatTopicStatus): Promise<void> {
      await upsertMcatTopicProgress(userId, topicToProgressRow({ ...topicById(topicId), status }));
    },

    async deleteSession(sessionId: string): Promise<void> {
      await deleteMcatSession(userId, sessionId);
    },

    async deleteCarsEntry(entryId: string): Promise<void> {
      await deleteMcatCarsEntry(userId, entryId);
    },

    async deleteError(errorId: string): Promise<void> {
      await deleteMcatError(userId, errorId);
    },

    async reviewTopic(topicId: string, rating: McatSrsRating): Promise<void> {
      await upsertMcatTopicProgress(userId, topicToProgressRow(applyMcatSrsReview(topicById(topicId), rating, today)));
    },
  };
}

export type McatActions = ReturnType<typeof createMcatActions>;
