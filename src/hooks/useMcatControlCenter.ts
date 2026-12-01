import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invalidateCanonicalPromptContext } from "@/hooks/useCanonicalPromptContext";
import { useMcatData } from "@/hooks/useMcatData";
import { createMcatActions, type McatActions, type McatCarsInput, type McatLogPrefill, type McatLogSessionInput } from "@/lib/mcat/actions";
import { readActiveSessionMirror, writeActiveSessionMirror } from "@/lib/mcat/active-session-mirror";
import { isStaleActiveSession, type ActiveMcatSession, type McatSrsRating, type McatTopicStatus } from "@/lib/mcat/foundation";
import { fetchMcatFoundationMeta, saveMcatActiveSession } from "@/lib/mcat/repository";

const wallClock = () => Date.now();

/** A timer from more than a day ago is a leftover; don't resume it. */
function freshTimer(session: ActiveMcatSession | null): ActiveMcatSession | null {
  return session && !isStaleActiveSession(session, wallClock()) ? session : null;
}

/**
 * The MCAT page's hook: the shared snapshot plus the running timer and every
 * mutation. Mutations wait for the server, then refetch; failures toast and
 * rethrow so dialogs can stay open (spec §14.7). There are no optimistic
 * updates: the RPCs own the state transitions and their guards.
 */
export function useMcatControlCenter() {
  const [activeSession, setActiveSession] = useState<ActiveMcatSession | null>(() => freshTimer(readActiveSessionMirror()));
  const data = useMcatData({ hasActiveSession: Boolean(activeSession) });
  const { userId, snapshot, today, queryKey, planInstance } = data;
  const queryClient = useQueryClient();

  const timerRef = useRef<ActiveMcatSession | null>(activeSession);
  const changedLocally = useRef(false);

  const persistTimer = useCallback(
    (next: ActiveMcatSession | null) => {
      changedLocally.current = true;
      timerRef.current = next;
      setActiveSession(next);
      writeActiveSessionMirror(next);
      if (userId) {
        void saveMcatActiveSession(userId, next).catch(() => {
          toast.error("The MCAT timer didn't sync. It's still saved on this device.");
        });
      }
    },
    [userId],
  );

  // Supabase is the timer's durable store: on sign-in its value replaces the
  // local mirror, unless the user already touched the timer meanwhile.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    changedLocally.current = false;
    fetchMcatFoundationMeta(userId)
      .then((meta) => {
        if (!active) return;
        if (changedLocally.current) {
          void saveMcatActiveSession(userId, timerRef.current).catch(() => undefined);
          return;
        }
        const saved = meta.activeSession;
        if (saved && !freshTimer(saved)) {
          // E.g. a timer the retired MCAT page left running in May. Clear it
          // everywhere so no device resumes it, and say so.
          persistTimer(null);
          toast.info(`Cleared an old study timer from ${new Date(saved.startedAt).toLocaleDateString()}.`);
          return;
        }
        timerRef.current = saved;
        setActiveSession(saved);
        writeActiveSessionMirror(saved);
      })
      .catch(() => {
        // Offline or failed: keep the local mirror.
      });
    return () => {
      active = false;
    };
  }, [userId, persistTimer]);

  // Built at call time (event handlers), never during render.
  const buildActions = useCallback((): McatActions | null => {
    if (!userId || !snapshot) return null;
    return createMcatActions({
      userId,
      today,
      snapshot,
      planInstance,
      timer: { get: () => timerRef.current, set: persistTimer },
      now: wallClock,
    });
  }, [userId, today, snapshot, planInstance, persistTimer]);

  const run = useCallback(
    async <T,>(label: string, work: (a: McatActions) => Promise<T>, touchesTasks = false): Promise<T> => {
      const actions = buildActions();
      if (!actions) {
        const error = new Error("Sign in and let the MCAT data load first.");
        toast.error(error.message);
        throw error;
      }
      try {
        const result = await work(actions);
        await queryClient.invalidateQueries({ queryKey });
        // Materialized tasks feed the AI planning context's task summary too.
        if (touchesTasks) invalidateCanonicalPromptContext({ mcatFresh: true });
        return result;
      } catch (error) {
        toast.error(`${label} didn't work: ${error instanceof Error ? error.message : "unknown error"}`);
        throw error;
      }
    },
    [buildActions, queryClient, queryKey],
  );

  return {
    ...data,
    activeSession,
    ready: Boolean(userId && snapshot),
    seedPlan: () => run("Starting the plan", (a) => a.seedPlan()),
    restartPlan: (startDate: string) => run("Restarting the plan", (a) => a.restartPlan(startDate), true),
    startOccurrence: (occurrenceId: string) =>
      run(
        "Starting the day",
        async (a) => {
          const replaced = await a.startOccurrence(occurrenceId);
          if (replaced) {
            toast.info(
              `Your timer from the last finished day (${replaced.minutes} min) was replaced. Enter those minutes when you log that day under Needs logging.`,
            );
          }
        },
        true,
      ),
    markDone: (occurrenceId: string): Promise<McatLogPrefill | null> =>
      run("Marking the day done", (a) => a.markDone(occurrenceId), true),
    skipOccurrence: (occurrenceId: string, reason: string) =>
      run("Skipping the day", (a) => a.skipOccurrence(occurrenceId, reason), true),
    moveOccurrence: (occurrenceId: string, newDate: string) =>
      run("Rescheduling the day", (a) => a.moveOccurrence(occurrenceId, newDate), true),
    dismissLogging: (occurrenceId: string) => run("Clearing the day", (a) => a.dismissLogging(occurrenceId)),
    logSession: (input: McatLogSessionInput) => run("Logging the session", (a) => a.logSession(input)),
    addError: (input: { topicId: string; type: string; note: string }) => run("Logging the error", (a) => a.addError(input)),
    resolveError: (errorId: string, resolved: boolean) => run("Updating the error", (a) => a.resolveError(errorId, resolved)),
    addCarsEntry: (input: McatCarsInput) => run("Logging CARS practice", (a) => a.addCarsEntry(input)),
    reviewTopic: (topicId: string, rating: McatSrsRating) => run("Saving the review", (a) => a.reviewTopic(topicId, rating)),
    setTopicStatus: (topicId: string, status: McatTopicStatus) =>
      run("Updating the topic", (a) => a.setTopicStatus(topicId, status)),
    deleteSession: (sessionId: string) => run("Deleting the session", (a) => a.deleteSession(sessionId)),
    deleteCarsEntry: (entryId: string) => run("Deleting the CARS entry", (a) => a.deleteCarsEntry(entryId)),
    deleteError: (errorId: string) => run("Deleting the error", (a) => a.deleteError(errorId)),
    startTimer: (topicId: string, occurrenceId: string | null = null) => buildActions()?.startTimer(topicId, occurrenceId),
    pauseTimer: () => buildActions()?.pauseTimer(),
    resumeTimer: () => buildActions()?.resumeTimer(),
    stopTimer: (): McatLogPrefill | null => buildActions()?.stopTimer() ?? null,
    cancelTimer: () => buildActions()?.cancelTimer(),
    setTimerTopic: (topicId: string) => buildActions()?.setTimerTopic(topicId),
  };
}

export type UseMcatControlCenter = ReturnType<typeof useMcatControlCenter>;
