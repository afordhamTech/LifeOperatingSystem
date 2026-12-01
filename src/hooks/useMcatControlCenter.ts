import { useCallback, useEffect, useRef, useState } from "react";
import { hashKey, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useMcatData } from "@/hooks/useMcatData";
import {
  createMcatActions,
  type McatActions,
  type McatCarsInput,
  type McatLogPrefill,
  type McatLogSessionInput,
  type McatReplacedTimer,
} from "@/lib/mcat/actions";
import { readActiveSessionMirror, writeActiveSessionMirror } from "@/lib/mcat/active-session-mirror";
import type { McatRawData } from "@/lib/mcat/loader";
import { isStaleActiveSession, type ActiveMcatSession, type McatSrsRating, type McatTopicStatus } from "@/lib/mcat/foundation";
import { fetchMcatFoundationMeta, saveMcatActiveSession } from "@/lib/mcat/repository";
import { staleTimerMessage, timerPausedAtFinish } from "@/lib/mcat/timer";
import { notifyLifeeeDataChanged } from "@/lib/prompt-context-events";

const wallClock = () => Date.now();

/** A timer on no plan day untouched for more than a day is a leftover; don't resume it. */
function freshTimer(session: ActiveMcatSession | null): ActiveMcatSession | null {
  return session && !isStaleActiveSession(session, wallClock()) ? session : null;
}

/** While a plan day's timer runs, refetch this often (see useMcatData refetchInterval). */
const RUNNING_DAY_REFETCH_MS = 60_000;

/**
 * The MCAT page's hook: the shared snapshot plus the running timer and every
 * mutation. Mutations wait for the server, then refetch; failures toast and
 * rethrow so dialogs can stay open (spec §14.7). There are no optimistic
 * updates: the RPCs own the state transitions and their guards.
 */
export function useMcatControlCenter() {
  const [activeSession, setActiveSession] = useState<ActiveMcatSession | null>(() => freshTimer(readActiveSessionMirror()));
  const data = useMcatData({
    hasActiveSession: Boolean(activeSession),
    refetchInterval: activeSession?.isRunning && activeSession.occurrenceId ? RUNNING_DAY_REFETCH_MS : false,
  });
  const { userId, snapshot, today, queryKey, planInstance } = data;
  const queryClient = useQueryClient();

  const timerRef = useRef<ActiveMcatSession | null>(activeSession);
  const changedLocally = useRef(false);
  // The user whose saved timer has been read (or failed to load) since sign-in.
  const [timerSyncedFor, setTimerSyncedFor] = useState<string | null>(null);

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

  // A running timer whose day was finished elsewhere already stops at that
  // finish (timerStopsAt). Pausing it there makes the stop final on this
  // device, so a later snapshot without the day can't start the clock again.
  // Runs when the saved timer arrives and whenever MCAT data loads after that.
  // It changes only this device's copy: the saved one may already hold a newer
  // timer from the device that finished the day, and this device's next
  // action on the timer saves it as usual.
  const pauseAtFinish = useCallback(() => {
    const current = timerRef.current;
    const raw = queryClient.getQueryData<McatRawData>(queryKey);
    const paused = current && raw ? timerPausedAtFinish(current, raw.input, wallClock()) : null;
    if (!paused) return;
    timerRef.current = paused;
    setActiveSession(paused);
    writeActiveSessionMirror(paused);
  }, [queryClient, queryKey]);

  // Supabase is the timer's durable store: on sign-in its value replaces the
  // local mirror, unless the user already touched the timer meanwhile.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    changedLocally.current = false;
    fetchMcatFoundationMeta(userId)
      .then((meta) => {
        if (!active) return;
        setTimerSyncedFor(userId);
        if (changedLocally.current) {
          void saveMcatActiveSession(userId, timerRef.current).catch(() => undefined);
          pauseAtFinish();
          return;
        }
        const saved = meta.activeSession;
        if (saved && !freshTimer(saved)) {
          // E.g. a timer the retired MCAT page left in May. Clear it
          // everywhere so no device resumes it, and say so.
          persistTimer(null);
          toast.info(staleTimerMessage(saved));
          return;
        }
        timerRef.current = saved;
        setActiveSession(saved);
        writeActiveSessionMirror(saved);
        pauseAtFinish();
      })
      .catch(() => {
        // Offline or failed: keep the local mirror.
        if (active) setTimerSyncedFor(userId);
      });
    return () => {
      active = false;
    };
  }, [userId, persistTimer, pauseAtFinish]);

  // Each MCAT load after the sign-in read (a refetch, the interval, a Daily OS
  // save) may show the timer's day finished elsewhere. Before that read, the
  // timer on this device may be about to be replaced by the saved one.
  useEffect(() => {
    if (!userId || timerSyncedFor !== userId) return;
    const hash = hashKey(queryKey);
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "success" && event.query.queryHash === hash) pauseAtFinish();
    });
  }, [userId, timerSyncedFor, queryClient, queryKey, pauseAtFinish]);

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

  /** Tells the person what became of a timer's minutes when a new timer replaced it. */
  const announceReplaced = useCallback(
    (replaced: McatReplacedTimer | null) => {
      if (!replaced) return;
      const day = replaced.finishedDayId ? snapshot?.occurrences.find((o) => o.id === replaced.finishedDayId) : null;
      toast.info(
        replaced.finishedDayId
          ? `Your timer for ${day ? `"${day.title}"` : "a finished day"} (${replaced.minutes} min) was replaced. Enter those minutes when you log that day under Needs logging.`
          : `Your earlier study timer (${replaced.minutes} min) was replaced. If those minutes should count, add them with Log session.`,
      );
    },
    [snapshot],
  );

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
        // The MCAT query itself was just refetched.
        if (touchesTasks) notifyLifeeeDataChanged();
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
      run("Starting the day", async (a) => announceReplaced(await a.startOccurrence(occurrenceId)), true),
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
    startTopicSession: (topicId: string) => announceReplaced(buildActions()?.startTopicSession(topicId) ?? null),
    pauseTimer: () => buildActions()?.pauseTimer(),
    resumeTimer: () => buildActions()?.resumeTimer(),
    stopTimer: (): McatLogPrefill | null => buildActions()?.stopTimer() ?? null,
    cancelTimer: () => buildActions()?.cancelTimer(),
    setTimerTopic: (topicId: string) => buildActions()?.setTimerTopic(topicId),
  };
}

export type UseMcatControlCenter = ReturnType<typeof useMcatControlCenter>;
