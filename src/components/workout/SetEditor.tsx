import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { splitSides } from "@/lib/workout/session";
import type { Part, Unit, WorkoutSet } from "@/lib/workout/types";
import { cn } from "@/lib/utils";

function toText(n: number | null): string {
  return n == null ? "" : String(n);
}

function toNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function Stepper({
  label,
  value,
  onChange,
  step,
  suffix,
  testId,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  step: number;
  suffix?: React.ReactNode;
  testId?: string;
}) {
  const [text, setText] = useState(toText(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (toNumber(text) !== value) setText(toText(value));
  }
  const bump = (delta: number) => {
    const next = Math.max(0, Math.round(((value ?? 0) + delta) * 100) / 100);
    setText(toText(next));
    onChange(next);
  };
  return (
    <div>
      <div className="mb-1 text-xs text-muted-foreground">{label}</div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={`${label} down`}
          onClick={() => bump(-step)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground active:bg-muted"
        >
          <Minus size={18} />
        </button>
        <input
          data-testid={testId}
          aria-label={label}
          inputMode="decimal"
          value={text}
          placeholder="?"
          onChange={e => {
            setText(e.target.value);
            onChange(toNumber(e.target.value));
          }}
          className="h-11 w-16 min-w-0 rounded-lg border border-border bg-background text-center text-lg font-semibold tabular-nums text-foreground"
        />
        <button
          type="button"
          aria-label={`${label} up`}
          onClick={() => bump(step)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground active:bg-muted"
        >
          <Plus size={18} />
        </button>
        {suffix}
      </div>
    </div>
  );
}

function weightStep(p: Part): number {
  if (p.unit === "kg") return 2.5;
  return (p.weight ?? 0) < 20 ? 2.5 : 5;
}

const UNITS: (Unit | null)[] = ["lb", "kg", null];

function PartFields({
  part,
  plan,
  onChange,
  showRir,
  index,
}: {
  part: Part;
  plan: Part | null;
  onChange: (next: Part) => void;
  showRir: boolean;
  index: number;
}) {
  const set = (patch: Partial<Part>) => onChange({ ...part, ...patch });
  const hasTime = part.seconds != null || plan?.seconds != null;
  const hasReps =
    part.reps != null || plan?.reps != null || plan?.repsTo != null || !hasTime;
  const hasWeight =
    part.weight != null ||
    plan?.weight != null ||
    (!hasTime && !part.bodyweight);
  const range =
    plan?.reps != null && plan.repsTo != null && plan.repsTo - plan.reps <= 6
      ? Array.from(
          { length: plan.repsTo - plan.reps + 1 },
          (_, i) => plan.reps! + i
        )
      : [];
  const minutes = part.seconds != null ? Math.floor(part.seconds / 60) : null;
  const seconds = part.seconds != null ? part.seconds % 60 : null;
  return (
    <div className="space-y-3">
      {part.label ? (
        <div className="text-sm font-semibold text-foreground">
          {part.label}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-4">
        {hasReps ? (
          <Stepper
            label="Reps"
            value={part.reps}
            step={1}
            onChange={reps => set({ reps, repsTo: null })}
            testId={`reps-${index}`}
          />
        ) : null}
        {hasWeight ? (
          <Stepper
            label={part.bodyweight ? "Added weight" : "Weight"}
            value={part.weight}
            step={weightStep(part)}
            onChange={weight => set({ weight, weightTo: null })}
            testId={`weight-${index}`}
            suffix={
              <button
                type="button"
                onClick={() =>
                  set({
                    unit: UNITS[(UNITS.indexOf(part.unit) + 1) % UNITS.length],
                  })
                }
                className="h-11 min-w-11 rounded-lg border border-border px-2 text-sm text-muted-foreground"
                aria-label="Change unit"
              >
                {part.unit === "lb"
                  ? "lbs"
                  : part.unit === "kg"
                    ? "kg"
                    : "no unit"}
              </button>
            }
          />
        ) : null}
        {hasTime ? (
          <div className="flex gap-2">
            <Stepper
              label="Min"
              value={minutes}
              step={1}
              onChange={m =>
                set({
                  seconds:
                    m == null && seconds == null
                      ? null
                      : (m ?? 0) * 60 + (seconds ?? 0),
                  secondsTo: null,
                })
              }
            />
            <Stepper
              label="Sec"
              value={seconds}
              step={5}
              onChange={sec =>
                set({
                  seconds:
                    minutes == null && sec == null
                      ? null
                      : (minutes ?? 0) * 60 + (sec ?? 0),
                  secondsTo: null,
                })
              }
            />
          </div>
        ) : null}
      </div>
      {range.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            Planned {plan!.reps}-{plan!.repsTo}:
          </span>
          {range.map(n => (
            <button
              key={n}
              type="button"
              onClick={() => set({ reps: n, repsTo: null })}
              className={cn(
                "h-10 min-w-10 rounded-full border px-3 text-sm",
                part.reps === n
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground"
              )}
            >
              {n}
            </button>
          ))}
        </div>
      ) : null}
      {showRir ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            RIR{plan?.rir ? ` (target ${plan.rir})` : ""}:
          </span>
          {["0", "1", "2", "3", "4+"].map(value => (
            <button
              key={value}
              type="button"
              onClick={() => set({ rir: part.rir === value ? null : value })}
              className={cn(
                "h-10 min-w-10 rounded-full border px-3 text-sm",
                part.rir === value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground"
              )}
            >
              {value}
            </button>
          ))}
        </div>
      ) : null}
      {part.tags.length > 0 || part.addons.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {part.tags.map((tag, i) => (
            <button
              key={`t-${tag}-${i}`}
              type="button"
              onClick={() => set({ tags: part.tags.filter((_, k) => k !== i) })}
              className="rounded-full border border-border bg-muted/60 px-3 py-1.5 text-xs text-foreground"
              aria-label={`Remove ${tag}`}
            >
              {tag} ×
            </button>
          ))}
          {part.addons.map((addon, i) => (
            <button
              key={`a-${addon}-${i}`}
              type="button"
              onClick={() =>
                set({ addons: part.addons.filter((_, k) => k !== i) })
              }
              className="rounded-full border border-border bg-muted/60 px-3 py-1.5 text-xs text-foreground"
              aria-label={`Remove ${addon}`}
            >
              + {addon} ×
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type SetEditorProps = {
  set: WorkoutSet;
  start: Part[];
  /** Techniques used elsewhere in this exercise, offered as one-tap tags. */
  suggestions: string[];
  onDone: (actual: Part[], note: string) => void;
  onSkip: () => void;
  onReopen: () => void;
  onRemove: () => void;
  onClose: () => void;
};

export function SetEditor({
  set,
  start,
  suggestions,
  onDone,
  onSkip,
  onReopen,
  onRemove,
  onClose,
}: SetEditorProps) {
  const [parts, setParts] = useState<Part[]>(() =>
    start.length ? start : [{ ...emptyPart(), unit: "lb" }]
  );
  const [note, setNote] = useState(set.note);
  const single = parts.length === 1;
  const setPart = (i: number, next: Part) =>
    setParts(current => current.map((p, k) => (k === i ? next : p)));
  const offered = suggestions.filter(tag => !parts[0].tags.includes(tag));
  const missingReps = parts.some(
    p => p.reps == null && p.seconds == null && p.distance == null
  );

  return (
    <div
      className="mt-2 space-y-4 rounded-xl border border-border bg-background/70 p-3"
      data-testid="set-editor"
    >
      {parts.map((p, i) => (
        <PartFields
          key={i}
          index={i}
          part={p}
          plan={set.plan?.[i] ?? null}
          onChange={next => setPart(i, next)}
          showRir={single}
        />
      ))}
      {single && offered.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {offered.map(tag => (
            <button
              key={tag}
              type="button"
              onClick={() =>
                setPart(0, { ...parts[0], tags: [...parts[0].tags, tag] })
              }
              className="rounded-full border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground"
            >
              + {tag}
            </button>
          ))}
        </div>
      ) : null}
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="Note (optional), like: grip gave out"
        aria-label="Set note"
        className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
      />
      {missingReps ? (
        <p className="text-xs text-muted-foreground">
          Reps left blank are logged as unknown (?).
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onDone(parts, note)}
          className="h-12 flex-1 rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground active:opacity-90"
          data-testid="editor-done"
        >
          {set.status === "done" ? "Save" : "Done"}
        </button>
        {set.status !== "skipped" ? (
          <button
            type="button"
            onClick={onSkip}
            className="h-12 rounded-xl border border-border px-4 text-sm text-foreground"
          >
            Skip
          </button>
        ) : null}
        {set.status !== "pending" ? (
          <button
            type="button"
            onClick={onReopen}
            className="h-12 rounded-xl border border-border px-4 text-sm text-foreground"
          >
            Not done
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {single && !parts[0].label ? (
          <button
            type="button"
            onClick={() => setParts(splitSides(parts))}
            className="text-primary"
          >
            Split left / right
          </button>
        ) : null}
        <button
          type="button"
          onClick={() =>
            setParts(current => [
              ...current,
              {
                ...current[current.length - 1],
                label: null,
                rir: null,
                tags: [],
                addons: [],
              },
            ])
          }
          className="text-primary"
        >
          Add a drop
        </button>
        <button type="button" onClick={onRemove} className="text-[#c97a73]">
          Remove set
        </button>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto text-muted-foreground"
        >
          Close
        </button>
      </div>
    </div>
  );
}

function emptyPart(): Part {
  return {
    label: null,
    reps: null,
    repsTo: null,
    weight: null,
    weightTo: null,
    unit: null,
    bodyweight: false,
    seconds: null,
    secondsTo: null,
    distance: null,
    tags: [],
    addons: [],
    rir: null,
    rpe: null,
  };
}
