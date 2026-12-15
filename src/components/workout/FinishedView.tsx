import { useState } from "react";
import { Copy } from "lucide-react";
import { SaveStatus } from "@/components/workout/SaveStatus";
import { isoFromTime } from "@/lib/workout/time";
import {
  elapsedMs,
  formatLongDuration,
  sessionLog,
} from "@/lib/workout/format";
import { counts, updateSession } from "@/lib/workout/session";
import type { WorkoutSnapshot } from "@/lib/workout/store";
import type { WorkoutSession } from "@/lib/workout/types";

const DIFF_KEY = "lifeos.workout.show-plan-differences";

function timeOf(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
}

function inputTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** After the last set: copy the log and go. Nothing to fill in. */
export function FinishedView({
  session,
  snapshot,
  commit,
  onResume,
  onNew,
  onCopy,
}: {
  session: WorkoutSession;
  snapshot: WorkoutSnapshot;
  commit: (next: WorkoutSession) => void;
  onResume: () => void;
  onNew: () => void;
  onCopy: (text: string) => void;
}) {
  const [showDiff, setShowDiff] = useState(() => {
    try {
      return window.localStorage.getItem(DIFF_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [note, setNote] = useState(session.note);
  const [adjusting, setAdjusting] = useState(false);
  const [start, setStart] = useState(inputTime(session.startedAt));
  const [end, setEnd] = useState(inputTime(session.finishedAt));
  const log = sessionLog(
    { ...session, note },
    { showPlanDifferences: showDiff }
  );
  const ms = elapsedMs(session, new Date());
  const tally = counts(session);

  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="finished-view">
      <div>
        <h1 className="text-xl font-semibold text-foreground">
          {session.title || "Workout"} finished
        </h1>
        <p className="text-sm text-muted-foreground">
          {ms != null ? `${formatLongDuration(ms)} · ` : ""}
          {tally.done} sets done
          {tally.skipped ? `, ${tally.skipped} skipped` : ""}
          {tally.pending ? `, ${tally.pending} not done` : ""}
        </p>
        <SaveStatus snapshot={snapshot} sessionId={session.id} />
      </div>

      <button
        type="button"
        data-testid="copy-log"
        onClick={() => onCopy(log)}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-semibold text-primary-foreground active:opacity-90"
      >
        <Copy size={20} /> Copy log
      </button>

      <div>
        <label
          htmlFor="workout-note"
          className="mb-1 block text-xs text-muted-foreground"
        >
          Anything worth adding? (optional, goes into the log)
        </label>
        <textarea
          id="workout-note"
          value={note}
          onChange={e => setNote(e.target.value)}
          onBlur={() =>
            note !== session.note && commit(updateSession(session, { note }))
          }
          rows={2}
          placeholder="Cable station was busy, so rows came last."
          className="w-full rounded-lg border border-border bg-background p-2 text-sm"
        />
      </div>

      <pre
        className="whitespace-pre-wrap rounded-xl border border-border bg-card p-3 font-mono text-[13px] leading-relaxed text-foreground"
        data-testid="log-preview"
      >
        {log}
      </pre>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={showDiff}
          onChange={e => {
            setShowDiff(e.target.checked);
            try {
              window.localStorage.setItem(
                DIFF_KEY,
                e.target.checked ? "1" : "0"
              );
            } catch {
              // Preference only.
            }
          }}
        />
        Show the plan where a set differed
      </label>

      {session.startedAt ? (
        adjusting ? (
          <form
            className="flex flex-wrap items-end gap-2 text-sm"
            onSubmit={e => {
              e.preventDefault();
              const startedAt =
                isoFromTime(start, session.startedAt) ?? session.startedAt;
              let finishedAt =
                isoFromTime(end, session.finishedAt) ?? session.finishedAt;
              if (finishedAt && startedAt && finishedAt < startedAt) {
                const d = new Date(finishedAt);
                d.setDate(d.getDate() + 1);
                finishedAt = d.toISOString();
              }
              commit(updateSession(session, { startedAt, finishedAt }));
              setAdjusting(false);
            }}
          >
            <label>
              Started{" "}
              <input
                type="time"
                value={start}
                onChange={e => setStart(e.target.value)}
                className="h-10 rounded-lg border border-border bg-background px-2"
              />
            </label>
            <label>
              Finished{" "}
              <input
                type="time"
                value={end}
                onChange={e => setEnd(e.target.value)}
                className="h-10 rounded-lg border border-border bg-background px-2"
              />
            </label>
            <button
              type="submit"
              className="h-10 rounded-lg bg-primary px-3 text-primary-foreground"
            >
              Save
            </button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            Started {timeOf(session.startedAt)}, finished{" "}
            {timeOf(session.finishedAt)}.{" "}
            <button
              type="button"
              className="text-primary"
              onClick={() => setAdjusting(true)}
            >
              Change
            </button>
          </p>
        )
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onResume}
          className="h-11 rounded-xl border border-border px-4 text-sm"
        >
          Back to this workout
        </button>
        <button
          type="button"
          onClick={onNew}
          className="h-11 rounded-xl border border-border px-4 text-sm"
        >
          Paste the next workout
        </button>
      </div>
    </div>
  );
}
