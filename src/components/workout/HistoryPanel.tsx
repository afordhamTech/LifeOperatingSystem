import { useState } from "react";
import {
  elapsedMs,
  formatDay,
  formatLongDuration,
  liveBlocks,
  sessionLog,
  sessionsLog,
} from "@/lib/workout/format";
import { exerciseHistory, exerciseNames } from "@/lib/workout/history";
import { counts } from "@/lib/workout/session";
import type { WorkoutSession } from "@/lib/workout/types";

/** Earlier workouts: read one, copy one, or copy several for the training chat. */
export function HistoryPanel({
  sessions,
  currentId,
  onOpen,
  onCopy,
}: {
  sessions: WorkoutSession[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onCopy: (text: string, what: string) => void;
}) {
  const others = sessions.filter(s => s.id !== currentId);
  const finished = others.filter(s => s.status === "finished");
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [exercise, setExercise] = useState("");
  const [notFound, setNotFound] = useState(false);
  const names = exerciseNames(finished);

  if (others.length === 0) return null;

  const lastN = (n: number) => finished.slice(0, n);

  return (
    <section className="mx-auto mt-8 max-w-xl space-y-3" data-testid="history">
      <h2 className="text-base font-semibold text-foreground">
        Earlier workouts
      </h2>

      {finished.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Copy the last</span>
          {[1, 3, 5]
            .filter((n, i) => i === 0 || finished.length >= n - 1)
            .map(n => (
              <button
                key={n}
                type="button"
                className="h-10 min-w-10 rounded-lg border border-border px-3"
                onClick={() =>
                  onCopy(
                    sessionsLog(lastN(n)),
                    n === 1
                      ? "Last workout"
                      : `Last ${Math.min(n, finished.length)} workouts`
                  )
                }
              >
                {n}
              </button>
            ))}
          {selected.length > 0 ? (
            <button
              type="button"
              className="h-10 rounded-lg bg-primary px-3 text-primary-foreground"
              onClick={() =>
                onCopy(
                  sessionsLog(finished.filter(s => selected.includes(s.id))),
                  `${selected.length} workouts`
                )
              }
            >
              Copy {selected.length} selected
            </button>
          ) : null}
        </div>
      ) : null}

      {names.length > 0 ? (
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault();
            const text = exerciseHistory(finished, exercise.trim());
            setNotFound(!text);
            if (text) onCopy(text, `${exercise.trim()} history`);
          }}
        >
          <input
            list="workout-exercise-names"
            value={exercise}
            onChange={e => {
              setExercise(e.target.value);
              setNotFound(false);
            }}
            placeholder="One exercise's history, like Incline DB Press"
            aria-label="Exercise to copy history for"
            className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm"
          />
          <datalist id="workout-exercise-names">
            {names.map(name => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <button
            type="submit"
            disabled={!exercise.trim()}
            className="h-11 rounded-lg border border-border px-3 text-sm disabled:opacity-50"
          >
            Copy
          </button>
        </form>
      ) : null}
      {notFound ? (
        <p className="text-xs text-muted-foreground">
          No finished workout has that exercise.
        </p>
      ) : null}

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {others.map(s => {
          const ms = elapsedMs(s, new Date());
          const tally = counts(s);
          const isOpen = openId === s.id;
          return (
            <li key={s.id} className="p-3">
              <div className="flex items-start gap-3">
                {s.status === "finished" ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${s.title || "workout"} ${s.date}`}
                    checked={selected.includes(s.id)}
                    onChange={e =>
                      setSelected(cur =>
                        e.target.checked
                          ? [...cur, s.id]
                          : cur.filter(id => id !== s.id)
                      )
                    }
                    className="mt-1 h-5 w-5"
                  />
                ) : (
                  <span className="mt-1 h-5 w-5" />
                )}
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setOpenId(isOpen ? null : s.id)}
                >
                  <div className="text-sm font-medium text-foreground">
                    {s.title || "Workout"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatDay(s.date)}
                    {s.status === "finished" && ms != null
                      ? ` · ${formatLongDuration(ms)}`
                      : ""}
                    {` · ${liveBlocks(s).length} exercises · ${tally.done} sets done`}
                    {s.status !== "finished" ? " · not finished" : ""}
                  </div>
                </button>
                {s.status !== "finished" ? (
                  <button
                    type="button"
                    className="h-9 rounded-lg border border-border px-3 text-sm"
                    onClick={() => onOpen(s.id)}
                  >
                    Open
                  </button>
                ) : null}
              </div>
              {isOpen ? (
                <div className="mt-2 space-y-2">
                  <pre className="whitespace-pre-wrap rounded-lg bg-muted/40 p-2 font-mono text-xs text-foreground">
                    {sessionLog(s)}
                  </pre>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="h-10 rounded-lg bg-primary px-3 text-sm text-primary-foreground"
                      onClick={() => onCopy(sessionLog(s), "Workout log")}
                    >
                      Copy this log
                    </button>
                    <button
                      type="button"
                      className="h-10 rounded-lg border border-border px-3 text-sm"
                      onClick={() => onCopy(s.planText, "Original plan")}
                    >
                      Copy the original plan
                    </button>
                    {s.status === "finished" ? (
                      <button
                        type="button"
                        className="h-10 rounded-lg border border-border px-3 text-sm"
                        onClick={() => onOpen(s.id)}
                      >
                        Open
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
