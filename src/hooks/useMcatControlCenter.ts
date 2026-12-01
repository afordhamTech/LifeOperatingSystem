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
import { fetchMcatFoundationMeta, saveMcatActiveSession, saveMcatActiveSessionIfStillRunning } from "@/lib/mcat/repository";
import { isSameRunningStretch, staleTimerMessage, timerPausedAtFinish } from "@/lib/mcat/timer";
import { createMcatTimerSync } from "@/lib/mcat/timer-sync";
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
  // Decides whether a read of the saved timer may replace this page's copy.
  const [sync] = useState(createMcatTimerSync);
  // The user whose saved timer has been read (or failed to load) since sign-in.
  const [timerSyncedFor, setTimerSyncedFor] = useState<string | null>(null);

  /** Saves this page's copy of the timer; `onFail` runs if the save doesn't go through. */
  const saveCopy = useCallback(
    (uid: string, onFail?: () => void) => {
      const answered = sync.saving();
      void saveMcatActiveSession(uid, timerRef.current).then(
        () => answered(true),
        () => {
          answered(false);
          onFail?.();
        },
      );
    },
    [sync],
  );

  const persistTimer = useCallback(
    (next: ActiveMcatSession | null) => {
      timerRef.current = next;
      setActiveSession(next);
      writeActiveSessionMirror(next);
      if (userId) saveCopy(userId, () => toast.error("The MCAT timer didn't sync. It's still saved on this device."));
    },
    [userId, saveCopy],
  );

  // A running timer whose day was finished elsewhere already stops at that
  // finish (timerStopsAt). Pausing it there makes the stop final, so a later
  // snapshot without the day can't start the clock again. Runs after each
  // read of the saved timer and whenever MCAT data loads after the first one.
  // Nobody acted, so the mirror (shared with other tabs) and Supabase take
  // the pause only while they still hold this same running timer: another
  // tab or device may have saved a newer one meanwhile.
  const pauseAtFinish = useCallback(() => {
    const current = timerRef.current;
    const raw = queryClient.getQueryData<McatRawData>(queryKey);
    const paused = current && raw ? timerPausedAtFinish(current, raw.input, wallClock()) : null;
    if (!current || !paused) return;
    timerRef.current = paused;
    setActiveSession(paused);
    if (isSameRunningStretch(readActiveSessionMirror(), current)) writeActiveSessionMirror(paused);
    if (userId) void saveMcatActiveSessionIfStillRunning(userId, current, paused).catch(() => undefined);
  }, [queryClient, queryKey, userId]);

  // Supabase is the timer's durable store. Its copy replaces this page's when
  // /mcat opens and whenever the page comes back into view (a tab switch,
  // window focus, the phone waking), so a page left open picks up a timer
  // started, finished, logged or discarded on another device or in another
  // tab before the person acts on an old copy. A change made on this page
  // that Supabase hasn't confirmed stays instead (timer-sync.ts).
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let reading = false;
    sync.reset();
    const read = () => {
      if (reading) return;
      reading = true;
      const outcome = sync.beginRead();
      fetchMcatFoundationMeta(userId)
        .then((meta) => {
          if (!active) return;
          setTimerSyncedFor(userId);
          const result = outcome();
          if (result === "changed-during-read") {
            // The person changed the timer meanwhile; make sure that copy is saved.
            saveCopy(userId);
          } else if (result === "use-saved") {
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
          }
          // On "unsaved-change" this page's copy stays; its next save goes out as usual.
          pauseAtFinish();
        })
        .catch(() => {
          // Offline or failed: keep this page's copy.
          if (!active) return;
          setTimerSyncedFor(userId);
          pauseAtFinish();
        })
        .finally(() => {
          reading = false;
        });
    };
    read();
    const readIfVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    document.addEventListener("visibilitychange", readIfVisible);
    window.addEventListener("focus", read);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", readIfVisible);
      window.removeEventListener("focus", read);
    };
  }, [userId, sync, saveCopy, persistTimer, pauseAtFinish]);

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
      const dayId = replaced.finishedDayId ?? replaced.loggedDayId;
      const day = dayId ? snapshot?.occurrences.find((o) => o.id === dayId) : null;
      const dayName = day ? `"${day.title}"` : "a finished day";
      toast.info(
        replaced.finishedDayId
          ? `Your timer for ${dayName} (${replaced.minutes} min) was replaced. Enter those minutes when you log that day under Needs logging.`
          : replaced.loggedDayId
            ? `Your timer for ${dayName} (${replaced.minutes} min) was replaced. That day already has its log, so add those minutes with Log session only if they were extra study.`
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
