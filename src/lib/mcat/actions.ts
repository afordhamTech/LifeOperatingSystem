// Every MCAT mutation and timer operation, as plain functions over the
// current snapshot (spec §14.1). The React hook binds them to state, toasts,
// and query invalidation; keeping the logic here makes it testable in node.
import {
  activeSessionElapsedMs,
  applyMcatSrsReview,
  type ActiveMcatSession,
  type McatSrsRating,
  type McatTopic,
  type McatTopicStatus,
} from "@/lib/mcat/foundation";
import { buildOccurrenceTaskPayload, localMidnightIso } from "@/lib/mcat/materialize";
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
import { topicIdForOccurrence } from "@/lib/mcat/topic-map";
import type { McatControlCenterSnapshot, McatPlanInstance } from "@/lib/mcat/types";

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
};

/** What the log dialog opens with after Mark done or Stop (spec §15.6). */
export type McatLogPrefill = { occurrenceId: string | null; topicId: string | null; minutes: number };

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

  const startTimer = (topicId: string, occurrenceId: string | null) => {
    const at = deps.now();
    timer.set({ topicId, elapsedMs: 0, isRunning: true, lastResumedAt: at, startedAt: at, occurrenceId });
  };

  const pauseTimer = () => {
    const current = timer.get();
    if (!current || !current.isRunning) return;
    timer.set({ ...current, elapsedMs: activeSessionElapsedMs(current, deps.now()), isRunning: false, lastResumedAt: null });
  };

  const resumeTimer = () => {
    const current = timer.get();
    if (!current || current.isRunning) return;
    timer.set({ ...current, isRunning: true, lastResumedAt: deps.now() });
  };

  /** Pause and hand back what the log dialog needs; logging then clears it. */
  const stopTimer = (): McatLogPrefill | null => {
    const current = timer.get();
    if (!current) return null;
    const elapsed = activeSessionElapsedMs(current, deps.now());
    timer.set({ ...current, elapsedMs: elapsed, isRunning: false, lastResumedAt: null });
    return { occurrenceId: current.occurrenceId ?? null, topicId: current.topicId || null, minutes: wholeMinutes(elapsed) };
  };

  const cancelTimer = () => timer.set(null);

  /**
   * Keep the studied minutes but detach the timer from a plan day that is
   * going away (skipped, or archived by a restart), so they are logged as an
   * ad-hoc session rather than against that day.
   */
  const unlinkTimer = (occurrenceId: string | null) => {
    const current = timer.get();
    if (current?.occurrenceId && (occurrenceId === null || current.occurrenceId === occurrenceId)) {
      timer.set({ ...current, occurrenceId: null });
    }
  };

  /** Point the running (or paused) timer at a different topic. */
  const setTimerTopic = (topicId: string) => {
    const current = timer.get();
    if (current) timer.set({ ...current, topicId });
  };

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
      unlinkTimer(null);
    },

    async startOccurrence(occurrenceId: string): Promise<void> {
      const occurrence = occurrenceById(occurrenceId);
      await rpcStartOccurrence(occurrence.id, buildOccurrenceTaskPayload(occurrence, today));
      // Start's timer (spec §14.1 meta); never clobber one already running.
      if (!timer.get()) startTimer(topicIdForOccurrence(occurrence, snapshot.topics) ?? "", occurrence.id);
    },

    /** Returns a log prefill when a timer was running for this day. */
    async markDone(occurrenceId: string): Promise<McatLogPrefill | null> {
      await rpcMarkDone(occurrenceId, null);
      const current = timer.get();
      if (!current || current.occurrenceId !== occurrenceId) return null;
      const minutes = wholeMinutes(activeSessionElapsedMs(current, deps.now()));
      timer.set(null);
      return { occurrenceId, topicId: current.topicId || null, minutes };
    },

    async skipOccurrence(occurrenceId: string, reason: string): Promise<void> {
      const trimmed = reason.trim();
      if (!trimmed) throw new Error("A reason is required to skip a day.");
      await rpcSkipOccurrence(occurrenceId, trimmed);
      unlinkTimer(occurrenceId);
    },

    async moveOccurrence(occurrenceId: string, newDate: string): Promise<void> {
      await rpcMoveOccurrence(occurrenceId, newDate, localMidnightIso(newDate));
    },

    async dismissLogging(occurrenceId: string): Promise<void> {
      await dismissMcatOccurrenceLogging(userId, occurrenceId);
    },

    async logSession(input: McatLogSessionInput): Promise<void> {
      const topic = topicById(input.topicId);
      const attempted = nonNegativeInt(input.questionsAttempted);
      const correct = Math.min(nonNegativeInt(input.questionsCorrect), attempted);
      const next = applySessionToTopic(
        topic,
        { questionsAttempted: attempted, questionsCorrect: correct, flashcardsMade: input.flashcardsMade, confidenceAfter: input.confidenceAfter },
        today,
      );
      await rpcLogSession(
        {
          occurrence_id: input.occurrenceId,
          date: today,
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
      if (input.fromTimer || (current && input.occurrenceId && current.occurrenceId === input.occurrenceId)) timer.set(null);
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
