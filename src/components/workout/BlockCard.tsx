import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import { SetEditor } from "@/components/workout/SetEditor";
import {
  differsFromPlan,
  formatCore,
  liveSets,
  partDetails,
  sharedTags,
} from "@/lib/workout/format";
import { isDetermined, startingValues } from "@/lib/workout/session";
import type { Block, Part, WorkoutSet } from "@/lib/workout/types";
import { cn } from "@/lib/utils";

export type BlockActions = {
  confirm: (
    block: Block,
    set: WorkoutSet,
    actual: Part[],
    note?: string
  ) => void;
  skip: (block: Block, set: WorkoutSet) => void;
  reopen: (block: Block, set: WorkoutSet) => void;
  removeSet: (block: Block, set: WorkoutSet) => void;
  addSet: (block: Block) => void;
  rename: (block: Block, name: string) => void;
  note: (block: Block, note: string) => void;
  move: (block: Block, delta: -1 | 1) => void;
  skipRest: (block: Block) => void;
  remove: (block: Block) => void;
  reparse: (block: Block, text: string) => void;
};

/** A set's numbers on the main line (one line per part of a superset), its notes muted underneath. */
function PartLines({
  parts,
  strong,
  target,
  unknownReps,
  common,
  warmup,
}: {
  parts: Part[];
  strong: boolean;
  target: boolean;
  unknownReps: boolean;
  common: string[];
  warmup: boolean;
}) {
  const main = cn(
    "text-[15px] leading-snug text-foreground",
    strong && "font-semibold"
  );
  if (parts.length === 1) {
    const details = [
      ...(warmup ? ["warm-up"] : []),
      ...partDetails(parts[0], { target, common }),
    ];
    return (
      <>
        <div className={main}>
          {formatCore(parts[0], { unknownReps }) || "?"}
        </div>
        {details.length > 0 ? (
          <div className="text-xs leading-snug text-muted-foreground">
            {details.join(" · ")}
          </div>
        ) : null}
      </>
    );
  }
  return (
    <>
      {warmup ? (
        <div className="text-xs text-muted-foreground">warm-up</div>
      ) : null}
      {parts.map((p, i) => {
        const details = partDetails(p, { target, common });
        return (
          <div key={i}>
            <div className={main}>
              {i > 0 ? "+ " : ""}
              {formatCore(p, { unknownReps }) || "?"}
            </div>
            {details.length > 0 ? (
              <div className="text-xs leading-snug text-muted-foreground">
                {details.join(" · ")}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function SetRow({
  block,
  set,
  n,
  isNext,
  editing,
  onEdit,
  actions,
  suggestions,
  common,
}: {
  block: Block;
  set: WorkoutSet;
  n: number;
  isNext: boolean;
  editing: boolean;
  onEdit: (open: boolean) => void;
  actions: BlockActions;
  suggestions: string[];
  common: string[];
}) {
  const planned = set.plan
    ? set.plan.map(p => formatCore(p)).join(" + ")
    : null;
  const oneTap = set.status === "pending" && isDetermined(set.plan);
  const shown = set.status === "done" && set.actual ? set.actual : set.plan;
  return (
    <li
      className={cn(
        "py-2",
        isNext && set.status === "pending" ? "rounded-lg bg-primary/5" : ""
      )}
      data-testid="set-row"
    >
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 text-center text-sm tabular-nums text-muted-foreground">
          {n}
        </span>
        <button
          type="button"
          onClick={() => onEdit(!editing)}
          className="min-w-0 flex-1 py-1 text-left"
        >
          {set.status === "skipped" ? (
            <div className="text-[15px] leading-snug text-muted-foreground">
              Skipped
              {planned ? (
                <span className="line-through"> {planned}</span>
              ) : null}
            </div>
          ) : shown ? (
            <PartLines
              parts={shown}
              strong={set.status === "done"}
              target={set.status !== "done"}
              unknownReps={set.status === "done"}
              common={common}
              warmup={set.warmup}
            />
          ) : (
            <div className="text-[15px] leading-snug text-muted-foreground">
              Extra set: tap to log
            </div>
          )}
          {set.status === "done" && differsFromPlan(set) && planned ? (
            <div className="text-xs text-muted-foreground">
              planned {planned}
            </div>
          ) : null}
          {set.note ? (
            <div className="text-xs italic text-muted-foreground">
              {set.note}
            </div>
          ) : null}
        </button>
        {set.status === "done" ? (
          <button
            type="button"
            onClick={() => onEdit(!editing)}
            aria-label={`Set ${n} done, edit`}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#6a9a74] text-white"
          >
            <Check size={22} />
          </button>
        ) : set.status === "skipped" ? (
          <button
            type="button"
            onClick={() => onEdit(!editing)}
            className="h-12 shrink-0 rounded-full border border-border px-3 text-xs text-muted-foreground"
          >
            Skipped
          </button>
        ) : oneTap ? (
          <button
            type="button"
            onClick={() =>
              actions.confirm(block, set, startingValues(block, set)!)
            }
            aria-label={`Set ${n} done as planned`}
            data-testid="set-confirm"
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 active:scale-95",
              isNext
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground"
            )}
          >
            <Check size={22} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onEdit(true)}
            aria-label={`Log set ${n}`}
            data-testid="set-log"
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2",
              isNext
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground"
            )}
          >
            <Pencil size={18} />
          </button>
        )}
      </div>
      {editing ? (
        <SetEditor
          set={set}
          start={startingValues(block, set) ?? []}
          suggestions={suggestions}
          onDone={(actual, note) => {
            actions.confirm(block, set, actual, note);
            onEdit(false);
          }}
          onSkip={() => {
            actions.skip(block, set);
            onEdit(false);
          }}
          onReopen={() => {
            actions.reopen(block, set);
            onEdit(false);
          }}
          onRemove={() => {
            actions.removeSet(block, set);
            onEdit(false);
          }}
          onClose={() => onEdit(false)}
        />
      ) : null}
    </li>
  );
}

export function BlockCard({
  block,
  index,
  total,
  nextSetId,
  editingSetId,
  setEditingSetId,
  actions,
  planned,
}: {
  block: Block;
  index: number;
  total: number;
  nextSetId: string | null;
  editingSetId: string | null;
  setEditingSetId: (id: string | null) => void;
  actions: BlockActions;
  /** The workout hasn't started: show the plan in full. */
  planned: boolean;
}) {
  const sets = liveSets(block);
  const done = sets.filter(s => s.status === "done").length;
  const settled = sets.length > 0 && sets.every(s => s.status !== "pending");
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? (!settled || planned);
  const [menu, setMenu] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(block.name);
  const [noteText, setNoteText] = useState(block.note);
  const [editingText, setEditingText] = useState(false);
  const [sourceText, setSourceText] = useState(block.source);
  const suggestions = [
    ...new Set(sets.flatMap(s => s.plan?.flatMap(p => p.tags) ?? [])),
  ].filter(tag => !/tbd/i.test(tag));
  if (!suggestions.includes("1.5 reps")) suggestions.push("1.5 reps");
  const common = sharedTags(block);

  return (
    <section
      className="card-surface scroll-mt-28 p-4"
      data-testid="block-card"
      data-block-id={block.id}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => setOpen(!expanded)}
        >
          <h3 className="text-base font-semibold leading-snug text-foreground">
            {block.name}
          </h3>
          {block.replaces ? (
            <div className="text-xs text-muted-foreground">
              instead of {block.replaces}
            </div>
          ) : null}
          {common.length > 0 ? (
            <div className="text-sm text-foreground/80">
              {common.join(" · ")}
            </div>
          ) : null}
          <div className="text-xs text-muted-foreground">
            {sets.length === 0 ? "No sets" : `${done} of ${sets.length} done`}
            {!expanded && settled ? " · tap to show" : ""}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMenu(!menu)}
          aria-label={`More for ${block.name}`}
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
        >
          <MoreHorizontal size={18} />
        </button>
      </div>

      {menu ? (
        <div className="mt-3 space-y-3 rounded-xl border border-border bg-background/70 p-3 text-sm">
          {renaming ? (
            <form
              className="flex gap-2"
              onSubmit={e => {
                e.preventDefault();
                actions.rename(block, name);
                setRenaming(false);
              }}
            >
              <input
                autoFocus
                value={name}
                onChange={e => setName(e.target.value)}
                aria-label="Exercise name"
                className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-background px-3"
              />
              <button
                type="submit"
                className="h-11 rounded-lg bg-primary px-4 text-primary-foreground"
              >
                Save
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3"
                onClick={() => setRenaming(true)}
              >
                Substitute / rename
              </button>
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3 disabled:opacity-40"
                disabled={index === 0}
                onClick={() => actions.move(block, -1)}
              >
                <ChevronUp size={16} className="inline" /> Earlier
              </button>
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3 disabled:opacity-40"
                disabled={index === total - 1}
                onClick={() => actions.move(block, 1)}
              >
                <ChevronDown size={16} className="inline" /> Later
              </button>
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3"
                onClick={() => actions.skipRest(block)}
              >
                Skip the rest
              </button>
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-3 text-[#c97a73]"
                onClick={() => actions.remove(block)}
              >
                Remove exercise
              </button>
            </div>
          )}
          <div>
            <label
              className="mb-1 block text-xs text-muted-foreground"
              htmlFor={`note-${block.id}`}
            >
              Note on this exercise
            </label>
            <input
              id={`note-${block.id}`}
              value={noteText}
              onChange={e => setNoteText(e.target.value)}
              onBlur={() =>
                noteText !== block.note && actions.note(block, noteText)
              }
              placeholder="Machine taken, felt heavy, ..."
              className="h-11 w-full rounded-lg border border-border bg-background px-3"
            />
          </div>
          {sets.every(s => s.status === "pending") ? (
            editingText ? (
              <div className="space-y-2">
                <textarea
                  value={sourceText}
                  onChange={e => setSourceText(e.target.value)}
                  rows={6}
                  aria-label="Exercise text"
                  className="w-full rounded-lg border border-border bg-background p-2 font-mono text-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="h-10 rounded-lg bg-primary px-4 text-primary-foreground"
                    onClick={() => {
                      actions.reparse(block, sourceText);
                      setEditingText(false);
                    }}
                  >
                    Read again
                  </button>
                  <button
                    type="button"
                    className="h-10 rounded-lg border border-border px-3"
                    onClick={() => setEditingText(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="text-primary"
                onClick={() => setEditingText(true)}
              >
                Fix the text and read it again
              </button>
            )
          ) : null}
        </div>
      ) : null}

      {expanded ? (
        <>
          {block.problems.length > 0 ? (
            <ul className="mt-2 space-y-1 rounded-lg border border-[#c39a4e]/40 bg-[#c39a4e]/10 px-3 py-2 text-xs text-foreground">
              {block.problems.map(problem => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
          {block.guidance.length > 0 ? (
            <ul className="mt-2 space-y-0.5 text-sm text-muted-foreground">
              {block.guidance.map((line, i) => (
                <li key={`${line}-${i}`}>{line}</li>
              ))}
            </ul>
          ) : null}
          {block.note ? (
            <p className="mt-2 text-sm italic text-foreground">
              Note: {block.note}
            </p>
          ) : null}
          <ul className="mt-1 divide-y divide-border/60">
            {sets.map((set, i) => (
              <SetRow
                key={set.id}
                block={block}
                set={set}
                n={i + 1}
                isNext={set.id === nextSetId}
                editing={editingSetId === set.id}
                onEdit={openEditor =>
                  setEditingSetId(openEditor ? set.id : null)
                }
                actions={actions}
                suggestions={suggestions}
                common={common}
              />
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => actions.addSet(block)}
              className="h-10 rounded-lg px-2 text-sm text-primary"
            >
              + Add set
            </button>
            {block.source ? (
              <button
                type="button"
                onClick={() => setShowSource(!showSource)}
                className="h-10 px-2 text-xs text-muted-foreground"
              >
                {showSource ? "Hide original" : "Original text"}
              </button>
            ) : null}
          </div>
          {showSource ? (
            <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/50 p-2 font-mono text-xs text-muted-foreground">
              {block.source}
            </pre>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
