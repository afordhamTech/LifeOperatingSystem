import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, textAreaClass } from "@/components/direction/fields";
import {
  AMBITION_STATEMENT_MAX,
  EXPLORATION_NOTE,
  GOAL_TYPES,
  GOAL_TYPE_META,
  HORIZONS,
  HORIZON_META,
  validateAmbitionDraft,
  type AmbitionDraft,
  type GoalType,
  type Horizon,
  type LifeAmbitionRow,
  upcomingRevisitDate,
} from "@/lib/ambitions";
import { toDateKey } from "@/lib/date-helpers";
import {
  LIFE_DOMAINS,
  getLifeDomain,
  isLifeDomain,
  type LifeDomain,
} from "@/lib/life-domains";

export type AmbitionEditorRequest =
  | { mode: "new"; domain?: LifeDomain }
  | { mode: "edit"; ambition: LifeAmbitionRow }
  | { mode: "revise"; ambition: LifeAmbitionRow };

const TITLES: Record<AmbitionEditorRequest["mode"], string> = {
  new: "Add an ambition",
  edit: "Edit ambition",
  revise: "Revise ambition",
};

const DESCRIPTIONS: Record<AmbitionEditorRequest["mode"], string> = {
  new: "Domains are permanent; ambitions under them change. Add one where you have a real one right now.",
  edit: "Fix the wording or details. To change direction, use Revise instead, so the old version stays in your history.",
  revise:
    "The current version moves to your history as revised, and this new version takes its place.",
};

export function AmbitionEditorDialog({
  request,
  onClose,
  onSubmit,
}: {
  request: AmbitionEditorRequest | null;
  onClose: () => void;
  onSubmit: (
    draft: AmbitionDraft,
    closingNote: string | null,
    rowId: string
  ) => Promise<boolean>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        {request ? (
          <AmbitionEditorForm
            key={request.mode === "new" ? "new" : `${request.mode}-${request.ambition.id}`}
            request={request}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AmbitionEditorForm({
  request,
  onClose,
  onSubmit,
}: {
  request: AmbitionEditorRequest;
  onClose: () => void;
  onSubmit: (
    draft: AmbitionDraft,
    closingNote: string | null,
    rowId: string
  ) => Promise<boolean>;
}) {
  const initial = request.mode === "new" ? null : request.ambition;
  const [domain, setDomain] = useState<LifeDomain>(
    initial?.domain ?? (request.mode === "new" ? request.domain : undefined) ?? "health"
  );
  const [statement, setStatement] = useState(initial?.statement ?? "");
  const [goalType, setGoalType] = useState<GoalType | "">(initial?.goal_type ?? "");
  const [horizon, setHorizon] = useState<Horizon | "">(initial?.horizon ?? "");
  const [why, setWhy] = useState(initial?.why ?? "");
  // A revision whose old date already came starts with no date, so the new
  // version isn't due again the moment it is saved.
  const [revisitOn, setRevisitOn] = useState(() =>
    request.mode === "revise"
      ? upcomingRevisitDate(initial?.revisit_on, toDateKey())
      : (initial?.revisit_on ?? "")
  );
  const [closingNote, setClosingNote] = useState("");
  // One id per dialog, so saving again after a failure can't add a second row.
  const [rowId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const draft: AmbitionDraft = {
    domain,
    statement,
    goal_type: goalType || null,
    horizon: horizon || null,
    why,
    revisit_on: revisitOn || null,
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = validateAmbitionDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    const ok = await onSubmit(
      draft,
      request.mode === "revise" ? closingNote : null,
      rowId
    );
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{TITLES[request.mode]}</DialogTitle>
        <DialogDescription>{DESCRIPTIONS[request.mode]}</DialogDescription>
      </DialogHeader>

      {request.mode === "revise" ? (
        <p className="notice-soft">
          Current version: <span className="text-foreground">{request.ambition.statement}</span>
        </p>
      ) : null}

      <Field label="Domain">
        {id => (
          <select
            id={id}
            className="input-dark"
            value={domain}
            onChange={event => {
              if (isLifeDomain(event.target.value)) setDomain(event.target.value);
            }}
          >
            {LIFE_DOMAINS.map(option => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field label="Ambition">
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={statement}
            maxLength={AMBITION_STATEMENT_MAX}
            placeholder={`For example: ${getLifeDomain(domain).exampleAmbition}`}
            onChange={event => {
              setStatement(event.target.value);
              setError(null);
            }}
            required
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kind of goal" optional>
          {id => (
            <select
              id={id}
              className="input-dark"
              value={goalType}
              onChange={event => setGoalType(event.target.value as GoalType | "")}
            >
              <option value="">Not specified</option>
              {GOAL_TYPES.map(type => (
                <option key={type} value={type}>
                  {GOAL_TYPE_META[type].label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Horizon" optional>
          {id => (
            <select
              id={id}
              className="input-dark"
              value={horizon}
              onChange={event => setHorizon(event.target.value as Horizon | "")}
            >
              <option value="">Not specified</option>
              {HORIZONS.map(option => (
                <option key={option} value={option}>
                  {HORIZON_META[option].label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {goalType ? (
        <p className="-mt-2 text-[11px] text-muted-foreground">
          {GOAL_TYPE_META[goalType].label}, for example: {GOAL_TYPE_META[goalType].example}.
          {goalType === "exploration" ? ` ${EXPLORATION_NOTE}` : ""}
        </p>
      ) : null}

      <Field label="Why it matters to you" optional>
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={why}
            onChange={event => setWhy(event.target.value)}
          />
        )}
      </Field>

      <Field
        label="Look at it again on"
        optional
        hint="It shows up under 'Due for a revisit' from that date. Nothing else reminds you."
      >
        {id => (
          <input
            id={id}
            type="date"
            className="input-dark"
            value={revisitOn}
            onChange={event => setRevisitOn(event.target.value)}
          />
        )}
      </Field>

      {request.mode === "revise" ? (
        <Field label="What changed" optional>
          {id => (
            <textarea
              id={id}
              className={textAreaClass}
              value={closingNote}
              placeholder="What did you learn that changed this?"
              onChange={event => setClosingNote(event.target.value)}
            />
          )}
        </Field>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <DialogFooter className="gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Saving…" : request.mode === "revise" ? "Save revision" : "Save"}
        </button>
      </DialogFooter>
    </form>
  );
}

export type AmbitionReviewChoice =
  | { kind: "keep"; revisitOn: string | null }
  | { kind: "revise" }
  | { kind: "concluded"; note: string | null }
  | { kind: "set_aside"; note: string | null; revisitOn: string | null };

const REVIEW_OPTIONS: {
  value: AmbitionReviewChoice["kind"];
  label: string;
  detail: string;
}[] = [
  { value: "keep", label: "Keep it", detail: "It still holds." },
  {
    value: "revise",
    label: "Revise it",
    detail: "Write the new version; the old one stays in your history.",
  },
  {
    value: "concluded",
    label: "Conclude it",
    detail: "You reached it, or you learned what you needed to.",
  },
  {
    value: "set_aside",
    label: "Set it aside",
    detail: "Not now. Optionally pick a date to look again.",
  },
];

export function AmbitionReviewDialog({
  ambition,
  onClose,
  onChoose,
}: {
  ambition: LifeAmbitionRow | null;
  onClose: () => void;
  onChoose: (ambition: LifeAmbitionRow, choice: AmbitionReviewChoice) => Promise<boolean>;
}) {
  return (
    <Dialog open={ambition !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        {ambition ? (
          <AmbitionReviewForm
            key={ambition.id}
            ambition={ambition}
            onClose={onClose}
            onChoose={onChoose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AmbitionReviewForm({
  ambition,
  onClose,
  onChoose,
}: {
  ambition: LifeAmbitionRow;
  onClose: () => void;
  onChoose: (ambition: LifeAmbitionRow, choice: AmbitionReviewChoice) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<AmbitionReviewChoice["kind"]>("keep");
  const [note, setNote] = useState("");
  // A date still to come stays filled in, so "Keep it" doesn't erase it.
  const [revisitOn, setRevisitOn] = useState(() =>
    upcomingRevisitDate(ambition.revisit_on, toDateKey())
  );
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const choice: AmbitionReviewChoice =
      kind === "keep"
        ? { kind, revisitOn: revisitOn || null }
        : kind === "revise"
          ? { kind }
          : kind === "concluded"
            ? { kind, note: note || null }
            : { kind, note: note || null, revisitOn: revisitOn || null };
    setSaving(true);
    const ok = await onChoose(ambition, choice);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Look at this ambition again</DialogTitle>
        <DialogDescription>
          {ambition.statement}
        </DialogDescription>
      </DialogHeader>

      <fieldset className="space-y-2">
        <legend className="sr-only">What now?</legend>
        {REVIEW_OPTIONS.map(option => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5"
          >
            <input
              type="radio"
              name="ambition-review"
              value={option.value}
              checked={kind === option.value}
              onChange={() => setKind(option.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium text-foreground">
                {option.label}
              </span>
              <span className="block text-xs text-muted-foreground">
                {option.detail}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {kind === "concluded" && ambition.goal_type === "exploration" ? (
        <p className="notice-soft">{EXPLORATION_NOTE}</p>
      ) : null}

      {kind === "concluded" || kind === "set_aside" ? (
        <Field label="A line for your history" optional>
          {id => (
            <textarea
              id={id}
              className={textAreaClass}
              value={note}
              placeholder="What did you learn?"
              onChange={event => setNote(event.target.value)}
            />
          )}
        </Field>
      ) : null}

      {kind === "keep" || kind === "set_aside" ? (
        <Field label="Look at it again on" optional>
          {id => (
            <input
              id={id}
              type="date"
              className="input-dark"
              value={revisitOn}
              onChange={event => setRevisitOn(event.target.value)}
            />
          )}
        </Field>
      ) : null}

      <DialogFooter className="gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {kind === "revise" ? "Write the new version" : saving ? "Saving…" : "Save"}
        </button>
      </DialogFooter>
    </form>
  );
}
