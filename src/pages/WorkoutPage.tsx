import { useCallback, useState } from "react";
import { toast } from "sonner";
import { FinishedView } from "@/components/workout/FinishedView";
import { HistoryPanel } from "@/components/workout/HistoryPanel";
import { ImportPanel } from "@/components/workout/ImportPanel";
import { LiveWorkout } from "@/components/workout/LiveWorkout";
import { SaveStatus } from "@/components/workout/SaveStatus";
import { useToday } from "@/hooks/useToday";
import { useWorkouts } from "@/hooks/useWorkouts";
import { copyToClipboard } from "@/lib/workout/copy";
import { createSession, discardSession, finishSession, resumeSession } from "@/lib/workout/session";
import type { WorkoutSession } from "@/lib/workout/types";

// The Workout page is the thing in your hand at the gym: paste the plan,
// confirm each set as you go, copy the log at the end. The training thinking
// stays in the AI chat; this page keeps the record straight.
export default function WorkoutPage() {
  const today = useToday();
  const { snapshot, store } = useWorkouts();
  /** undefined: show the unfinished workout if there is one. null: show the paste box. */
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const unfinished = snapshot.sessions.find((s) => s.status !== "finished") ?? null;
  const shown: WorkoutSession | null =
    openId === undefined ? unfinished : openId === null ? null : (snapshot.sessions.find((s) => s.id === openId) ?? null);

  const commit = useCallback(
    (next: WorkoutSession) => {
      const previous = store.get(next.id);
      // A plan pasted last night belongs to the day it's actually done.
      const startingNow = previous?.status === "planned" && next.status === "active";
      const dated = startingNow && next.date !== today ? { ...next, date: today } : next;
      if (!store.save(dated)) {
        toast.error("This browser wouldn't save the change (storage full or blocked). Copy the log so nothing is lost.");
      }
    },
    [store, today],
  );

  const copy = useCallback(async (text: string, what = "Log") => {
    const ok = await copyToClipboard(text);
    if (ok) toast.success(`${what} copied`);
    else toast.error("This browser wouldn't copy. Select the text and copy it by hand.");
  }, []);

  const importText = (text: string) => {
    const session = createSession({ planText: text, date: today });
    if (session.blocks.length === 0) {
      toast.error("No exercises found in that text. Check it and try again, or start without a plan.");
      return;
    }
    if (!store.save(session)) {
      toast.error("This browser wouldn't save the workout (storage full or blocked).");
      return;
    }
    setOpenId(session.id);
  };

  return (
    <div className="pb-6">
      {snapshot.owner && snapshot.deviceOnlyCount > 0 ? (
        <div className="mx-auto mb-4 flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
          <span>
            {snapshot.deviceOnlyCount} {snapshot.deviceOnlyCount === 1 ? "workout was" : "workouts were"} saved on this device before you signed in.
          </span>
          <button
            type="button"
            className="h-9 rounded-lg bg-primary px-3 text-primary-foreground"
            onClick={() => {
              const moved = store.moveDeviceSessions();
              toast.success(moved ? `Moved ${moved} into your account` : "Nothing to move");
            }}
          >
            Move into my account
          </button>
        </div>
      ) : null}

      {shown && shown.status !== "finished" ? (
        <LiveWorkout
          key={shown.id}
          session={shown}
          snapshot={snapshot}
          commit={commit}
          onFinish={() => {
            commit(finishSession(shown));
            setOpenId(shown.id);
          }}
          onDiscard={() => {
            commit(discardSession(shown));
            setOpenId(null);
            toast("Workout discarded");
          }}
          onCopy={(text) => void copy(text)}
        />
      ) : shown ? (
        <FinishedView
          key={shown.id}
          session={shown}
          snapshot={snapshot}
          commit={commit}
          onResume={() => commit(resumeSession(shown))}
          onNew={() => setOpenId(null)}
          onCopy={(text) => void copy(text)}
        />
      ) : (
        <>
          <ImportPanel
            onImport={importText}
            onEmpty={() => {
              const session = createSession({ planText: "", date: today });
              store.save(session);
              setOpenId(session.id);
            }}
            onCopy={(text, what) => void copy(text, what)}
          />
          <div className="mx-auto mt-2 max-w-xl">
            <SaveStatus snapshot={snapshot} sessionId={null} />
          </div>
        </>
      )}

      {!shown || shown.status === "finished" ? (
        <HistoryPanel
          sessions={snapshot.sessions}
          currentId={shown?.id ?? null}
          onOpen={(id) => setOpenId(id)}
          onCopy={(text, what) => void copy(text, what)}
        />
      ) : null}
    </div>
  );
}
