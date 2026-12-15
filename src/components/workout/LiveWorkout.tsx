import { useEffect, useRef, useState } from "react";
import { Check, MoreHorizontal, Pencil } from "lucide-react";
import { BlockCard, type BlockActions } from "@/components/workout/BlockCard";
import { SaveStatus } from "@/components/workout/SaveStatus";
import { WeightsPanel } from "@/components/workout/WeightsPanel";
import { useNow } from "@/hooks/useNow";
import {
  elapsedMs,
  formatCore,
  liveBlocks,
  liveSets,
  partDetails,
  sessionLog,
} from "@/lib/workout/format";
import { isoFromTime } from "@/lib/workout/time";
import {
  addBlock,
  addSet,
  confirmSet,
  counts,
  isDetermined,
  lastDoneAt,
  moveBlock,
  nextPending,
  removeBlock,
  removeSet,
  renameBlock,
  reopenSet,
  replacePlan,
  reparseBlock,
  restoreBlock,
  setBlockNote,
  setNote,
  skipRest,
  skipSet,
  startSession,
  startingValues,
  updateSession,
} from "@/lib/workout/session";
import type { WorkoutSnapshot } from "@/lib/workout/store";
import type { Block, WorkoutSession } from "@/lib/workout/types";
import { cn } from "@/lib/utils";

export type Undo = { label: string; previous: Block };

function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function Elapsed({
  session,
  compact = false,
}: {
  session: WorkoutSession;
  compact?: boolean;
}) {
  const now = useNow(1000, session.status === "active");
  const ms = elapsedMs(session, now);
  return (
    <span
      className={cn(
        "font-mono font-semibold tabular-nums text-foreground",
        compact ? "text-sm" : "text-2xl"
      )}
      data-testid={compact ? "elapsed-bar" : "elapsed"}
    >
      {ms == null ? "0:00" : clock(ms)}
    </span>
  );
}

function SinceLastSet({ at }: { at: string | null }) {
  const now = useNow(1000, at != null);
  if (!at) return null;
  const ms = now.getTime() - Date.parse(at);
  if (!Number.isFinite(ms) || ms < 0 || ms > 60 * 60_000) return null;
  return <span className="tabular-nums">{clock(ms)} since the last set</span>;
}

function localTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (
      !enabled ||
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator)
    )
      return;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        lock = await (
          navigator as Navigator & {
            wakeLock: {
              request: (
                t: "screen"
              ) => Promise<{ release: () => Promise<void> }>;
            };
          }
        ).wakeLock.request("screen");
        if (cancelled) void lock.release();
      } catch {
        // Not allowed right now (battery saver, background); nothing to do.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [enabled]);
}

const WAKE_KEY = "lifeos.workout.keep-screen-on";

export function LiveWorkout({
  session,
  snapshot,
  commit,
  onFinish,
  onDiscard,
  onCopy,
}: {
  session: WorkoutSession;
  snapshot: WorkoutSnapshot;
  commit: (next: WorkoutSession) => void;
  onFinish: () => void;
  onDiscard: () => void;
  onCopy: (text: string) => void;
}) {
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoTimer = useRef<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<
    "weights" | "text" | "start" | "title" | null
  >(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSets, setNewSets] = useState("");
  const [planText, setPlanText] = useState(session.planText);
  const [title, setTitle] = useState(session.title);
  const [startTime, setStartTime] = useState(localTimeInput(session.startedAt));
  const [keepOn, setKeepOn] = useState(() => {
    try {
      return window.localStorage.getItem(WAKE_KEY) === "1";
    } catch {
      return false;
    }
  });
  useWakeLock(keepOn && session.status === "active");

  const blocks = liveBlocks(session);
  const next = nextPending(session);
  const tally = counts(session);
  const last = lastDoneAt(session);
  const planned = session.status === "planned";
  const nothingDone = tally.done === 0 && tally.skipped === 0;

  const flashUndo = (label: string, previous: Block) => {
    setUndo({ label, previous });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 8000);
  };
  useEffect(
    () => () => {
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
    },
    []
  );

  const pos = (block: Block, setId: string) => ({ blockId: block.id, setId });
  const actions: BlockActions = {
    confirm(block, set, actual, note) {
      let next = confirmSet(session, pos(block, set.id), actual);
      if (note !== undefined && note !== set.note)
        next = setNote(next, pos(block, set.id), note);
      commit(next);
      flashUndo(set.status === "done" ? "Set updated" : "Set done", block);
    },
    skip(block, set) {
      commit(skipSet(session, pos(block, set.id)));
      flashUndo("Set skipped", block);
    },
    reopen(block, set) {
      commit(reopenSet(session, pos(block, set.id)));
      flashUndo("Set marked not done", block);
    },
    removeSet(block, set) {
      commit(removeSet(session, pos(block, set.id)));
      flashUndo("Set removed", block);
    },
    addSet(block) {
      const result = addSet(session, block.id);
      commit(result.session);
      setEditingSetId(result.setId);
    },
    rename(block, name) {
      commit(renameBlock(session, block.id, name));
    },
    note(block, note) {
      commit(setBlockNote(session, block.id, note));
    },
    move(block, delta) {
      commit(moveBlock(session, block.id, delta));
    },
    skipRest(block) {
      commit(skipRest(session, block.id));
      flashUndo("Rest of the exercise skipped", block);
    },
    remove(block) {
      commit(removeBlock(session, block.id));
      flashUndo(`${block.name} removed`, block);
    },
    reparse(block, text) {
      commit(reparseBlock(session, block.id, text));
    },
  };

  const nextPlanned = next?.set.plan
    ? next.set.plan.map(p => formatCore(p)).join(" + ")
    : null;
  const nextDetails = next?.set.plan
    ? next.set.plan.flatMap(p => partDetails(p, { target: true })).join(" · ")
    : "";
  const nextOneTap = next ? isDetermined(next.set.plan) : false;
  const nextNumber = next
    ? liveSets(next.block).findIndex(s => s.id === next.set.id) + 1
    : 0;

  return (
    <div className="mx-auto max-w-xl pb-44" data-testid="live-workout">
      <header className="sticky top-0 z-30 -mx-4 mb-3 border-b border-border/70 bg-background/95 px-4 pb-2 pt-2 backdrop-blur lg:mx-0 lg:rounded-xl lg:border">
        <div className="flex items-center gap-2 pl-12 lg:pl-0">
          <div className="min-w-0 flex-1">
            <h1
              className="truncate text-lg font-semibold text-foreground"
              data-testid="workout-title"
            >
              {session.title || "Workout"}
            </h1>
            <SaveStatus snapshot={snapshot} sessionId={session.id} />
            <div className="text-xs text-muted-foreground" data-testid="tally">
              {planned
                ? "Not started"
                : `${tally.done} done${tally.skipped ? ` · ${tally.skipped} skipped` : ""} · ${tally.pending} to go`}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMenu(!menu)}
            aria-label="Workout options"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
        {menu ? (
          <div className="mt-2 flex flex-wrap gap-2 pb-1 text-sm">
            <button
              type="button"
              className="h-10 rounded-lg border border-border px-3"
              onClick={() => {
                setPanel("title");
                setMenu(false);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              className="h-10 rounded-lg border border-border px-3"
              onClick={() => {
                setPanel("weights");
                setMenu(false);
              }}
            >
              Add weights from another message
            </button>
            {nothingDone ? (
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3"
                onClick={() => {
                  setPlanText(session.planText);
                  setPanel("text");
                  setMenu(false);
                }}
              >
                Edit the pasted text
              </button>
            ) : null}
            {!planned ? (
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3"
                onClick={() => {
                  setStartTime(localTimeInput(session.startedAt));
                  setPanel("start");
                  setMenu(false);
                }}
              >
                Change start time
              </button>
            ) : null}
            <button
              type="button"
              className="h-10 rounded-lg border border-border px-3"
              onClick={() => {
                const next = !keepOn;
                setKeepOn(next);
                try {
                  window.localStorage.setItem(WAKE_KEY, next ? "1" : "0");
                } catch {
                  // Preference only.
                }
              }}
            >
              Keep screen on: {keepOn ? "on" : "off"}
            </button>
            <button
              type="button"
              className="h-10 rounded-lg border border-border px-3"
              onClick={() => {
                onCopy(sessionLog(session));
                setMenu(false);
              }}
            >
              Copy log so far
            </button>
            {confirmDiscard ? (
              <span className="flex items-center gap-2">
                <button
                  type="button"
                  className="h-10 rounded-lg bg-[#c97a73] px-3 text-white"
                  onClick={onDiscard}
                >
                  Discard this workout
                </button>
                <button
                  type="button"
                  className="h-10 rounded-lg border border-border px-3"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3 text-[#c97a73]"
                onClick={() => setConfirmDiscard(true)}
              >
                Discard…
              </button>
            )}
          </div>
        ) : null}
      </header>

      {panel === "title" ? (
        <form
          className="card-surface mb-3 flex gap-2 p-3"
          onSubmit={e => {
            e.preventDefault();
            commit(updateSession(session, { title: title.trim() }));
            setPanel(null);
          }}
        >
          <input
            autoFocus
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Day #13"
            aria-label="Workout title"
            className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-background px-3"
          />
          <button
            type="submit"
            className="h-11 rounded-lg bg-primary px-4 text-primary-foreground"
          >
            Save
          </button>
        </form>
      ) : null}

      {panel === "start" ? (
        <form
          className="card-surface mb-3 flex flex-wrap items-end gap-2 p-3"
          onSubmit={e => {
            e.preventDefault();
            const iso = isoFromTime(startTime, session.startedAt);
            if (iso) commit(updateSession(session, { startedAt: iso }));
            setPanel(null);
          }}
        >
          <label className="text-sm text-foreground">
            Started at
            <input
              type="time"
              value={startTime}
              onChange={e => setStartTime(e.target.value)}
              className="ml-2 h-11 rounded-lg border border-border bg-background px-2"
            />
          </label>
          <button
            type="submit"
            className="h-11 rounded-lg bg-primary px-4 text-primary-foreground"
          >
            Save
          </button>
        </form>
      ) : null}

      {panel === "text" ? (
        <section className="card-surface mb-3 space-y-2 p-3">
          <textarea
            value={planText}
            onChange={e => setPlanText(e.target.value)}
            rows={12}
            aria-label="Pasted workout"
            className="w-full rounded-lg border border-border bg-background p-2 font-mono text-sm"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="h-11 flex-1 rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
              onClick={() => {
                commit(replacePlan(session, planText));
                setPanel(null);
              }}
            >
              Read it again
            </button>
            <button
              type="button"
              className="h-11 rounded-xl border border-border px-4"
              onClick={() => setPanel(null)}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      {panel === "weights" ? (
        <div className="mb-3">
          <WeightsPanel
            session={session}
            onApply={next => {
              commit(next);
              setPanel(null);
            }}
            onClose={() => setPanel(null)}
          />
        </div>
      ) : null}

      {planned ? (
        <p className="mb-3 text-sm text-muted-foreground">
          Check the plan below. Fix anything marked, then start. Planned numbers
          are only a plan until you confirm each set.
        </p>
      ) : null}

      {session.guidance.length > 0 ? (
        <ul className="mb-3 space-y-0.5 rounded-xl border border-border/70 px-3 py-2 text-sm text-muted-foreground">
          {session.guidance.map((line, i) => (
            <li key={`${line}-${i}`}>{line}</li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-3">
        {blocks.map((block, i) => (
          <BlockCard
            key={block.id}
            block={block}
            index={i}
            total={blocks.length}
            nextSetId={next?.set.id ?? null}
            editingSetId={editingSetId}
            setEditingSetId={setEditingSetId}
            actions={actions}
            planned={planned}
          />
        ))}
      </div>

      {adding ? (
        <form
          className="card-surface mt-3 space-y-2 p-4"
          onSubmit={e => {
            e.preventDefault();
            if (!newName.trim()) return;
            const result = addBlock(session, newName, newSets);
            commit(result.session);
            setAdding(false);
            setNewName("");
            setNewSets("");
          }}
        >
          <input
            autoFocus
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="Exercise name"
            aria-label="New exercise name"
            className="h-11 w-full rounded-lg border border-border bg-background px-3"
          />
          <input
            value={newSets}
            onChange={e => setNewSets(e.target.value)}
            placeholder="Sets (optional), like 3 x 10 @ 50 lbs"
            aria-label="New exercise sets"
            className="h-11 w-full rounded-lg border border-border bg-background px-3"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="h-11 flex-1 rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
            >
              Add exercise
            </button>
            <button
              type="button"
              className="h-11 rounded-xl border border-border px-4"
              onClick={() => setAdding(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-3 h-11 w-full rounded-xl border border-dashed border-border text-sm text-primary"
        >
          + Add exercise
        </button>
      )}

      {!planned ? (
        <button
          type="button"
          onClick={() =>
            tally.pending > 0 ? setConfirmFinish(true) : onFinish()
          }
          className="mt-3 h-12 w-full rounded-xl border border-border bg-card text-base font-semibold text-foreground"
        >
          Finish workout
        </button>
      ) : null}

      {/* The thumb zone: the one thing to do next. */}
      <div className="fixed inset-x-0 bottom-0 z-40 lg:inset-x-auto lg:bottom-4 lg:right-6 lg:w-[460px]">
        {undo ? (
          <div
            className="mx-3 mb-2 flex items-center justify-between rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg"
            role="status"
          >
            <span>{undo.label}</span>
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => {
                commit(restoreBlock(session, undo.previous));
                setUndo(null);
              }}
            >
              Undo
            </button>
          </div>
        ) : null}
        <div className="border-t border-border bg-card px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 shadow-[0_-8px_24px_rgba(36,49,60,0.08)] backdrop-blur lg:rounded-2xl lg:border">
          {!planned ? (
            <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                <Elapsed session={session} /> elapsed
              </span>
              <SinceLastSet at={last} />
            </div>
          ) : null}
          {planned ? (
            <button
              type="button"
              data-testid="start-workout"
              onClick={() => commit(startSession(session))}
              className="h-14 w-full rounded-2xl bg-primary text-lg font-semibold text-primary-foreground active:opacity-90"
            >
              Start workout
            </button>
          ) : confirmFinish ? (
            <div className="space-y-2">
              <p className="text-sm text-foreground">
                {tally.pending}{" "}
                {tally.pending === 1 ? "set isn't" : "sets aren't"} done.{" "}
                {tally.pending === 1 ? "It" : "They"}'ll be listed as not done.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="finish-anyway"
                  className="h-12 flex-1 rounded-xl bg-primary font-semibold text-primary-foreground"
                  onClick={() => {
                    setConfirmFinish(false);
                    onFinish();
                  }}
                >
                  Finish
                </button>
                <button
                  type="button"
                  className="h-12 flex-1 rounded-xl border border-border"
                  onClick={() => setConfirmFinish(false)}
                >
                  Keep going
                </button>
              </div>
            </div>
          ) : next ? (
            <>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    setEditingSetId(next.set.id);
                    document
                      .querySelector(`[data-block-id="${next.block.id}"]`)
                      ?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                >
                  <div className="truncate text-xs text-muted-foreground">
                    {next.block.name} · set {nextNumber}
                    {next.set.warmup ? " · warm-up" : ""}
                  </div>
                  <div
                    className="truncate text-lg font-semibold text-foreground"
                    data-testid="next-set"
                  >
                    {nextPlanned ?? "Extra set"}
                  </div>
                  {nextDetails ? (
                    <div className="truncate text-xs text-muted-foreground">
                      {nextDetails}
                    </div>
                  ) : null}
                </button>
                {nextOneTap ? (
                  <button
                    type="button"
                    data-testid="next-done"
                    aria-label="Done as planned"
                    onClick={() =>
                      actions.confirm(
                        next.block,
                        next.set,
                        startingValues(next.block, next.set)!
                      )
                    }
                    className={cn(
                      "flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md active:scale-95"
                    )}
                  >
                    <Check size={30} />
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="next-log"
                    aria-label="Log this set"
                    onClick={() => {
                      setEditingSetId(next.set.id);
                      document
                        .querySelector(`[data-block-id="${next.block.id}"]`)
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        });
                    }}
                    className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"
                  >
                    <Pencil size={24} />
                  </button>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              data-testid="finish-workout"
              onClick={onFinish}
              className="h-14 w-full rounded-2xl bg-primary text-lg font-semibold text-primary-foreground"
            >
              Finish workout
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
