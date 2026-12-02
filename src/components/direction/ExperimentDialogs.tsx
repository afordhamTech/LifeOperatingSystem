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
  CAPABILITIES,
  EXPERIMENT_TEMPLATES,
  getCapability,
  isCapabilityKey,
  type CapabilityKey,
  type ExperimentTemplate,
} from "@/lib/capabilities";
import {
  DEFAULT_REVIEW_AFTER_DAYS,
  EXPERIMENT_TEXT_MAX,
  FOCUS_SOFT_LIMIT,
  REVIEW_EVIDENCE_CHOICES,
  addDaysToDateKey,
  validateExperimentDraft,
  type CapabilityEvidenceRow,
  type CapabilityExperimentRow,
  type ExperimentDraft,
  type ExperimentReview,
} from "@/lib/development";
import { EVIDENCE_STATE_META, type EvidenceState } from "@/lib/evidence-state";
import type { LifeAmbitionRow } from "@/lib/ambitions";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

export type ExperimentEditorRequest =
  | { mode: "new"; capability?: CapabilityKey }
  | { mode: "edit"; experiment: CapabilityExperimentRow };

export function ExperimentEditorDialog({
  request,
  today,
  ambitions,
  mentionConcentration,
  onClose,
  onSubmit,
}: {
  request: ExperimentEditorRequest | null;
  today: string;
  ambitions: LifeAmbitionRow[];
  mentionConcentration: boolean;
  onClose: () => void;
  onSubmit: (draft: ExperimentDraft, rowId: string) => Promise<boolean>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        {request ? (
          <ExperimentEditorForm
            key={request.mode === "new" ? `new-${request.capability ?? ""}` : request.experiment.id}
            request={request}
            today={today}
            ambitions={ambitions}
            mentionConcentration={mentionConcentration}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ExperimentEditorForm({
  request,
  today,
  ambitions,
  mentionConcentration,
  onClose,
  onSubmit,
}: {
  request: ExperimentEditorRequest;
  today: string;
  ambitions: LifeAmbitionRow[];
  mentionConcentration: boolean;
  onClose: () => void;
  onSubmit: (draft: ExperimentDraft, rowId: string) => Promise<boolean>;
}) {
  const initial = request.mode === "edit" ? request.experiment : null;
  const [capability, setCapability] = useState<CapabilityKey>(
    initial?.capability ?? (request.mode === "new" ? request.capability : undefined) ?? "communication"
  );
  const [objective, setObjective] = useState(initial?.objective ?? "");
  const [objectiveHint, setObjectiveHint] = useState<string | null>(null);
  const [practice, setPractice] = useState(initial?.practice ?? "");
  const [evidenceSought, setEvidenceSought] = useState(initial?.evidence_sought ?? "");
  const [ambitionId, setAmbitionId] = useState(initial?.ambition_id ?? "");
  const [reviewOn, setReviewOn] = useState(
    initial ? (initial.review_on ?? "") : addDaysToDateKey(today, DEFAULT_REVIEW_AFTER_DAYS)
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One id per dialog, so saving again after a failure can't add a second row.
  const [rowId] = useState(() => crypto.randomUUID());

  const activeAmbitions = ambitions.filter(
    row => row.status === "active" || row.id === initial?.ambition_id
  );

  function applyTemplate(template: ExperimentTemplate) {
    setCapability(template.capability);
    setPractice(template.practice);
    setEvidenceSought(template.evidenceSought);
    setObjectiveHint(template.objective);
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const draft: ExperimentDraft = {
      capability,
      ambition_id: ambitionId || null,
      objective,
      practice,
      evidence_sought: evidenceSought,
      review_on: reviewOn || null,
    };
    const problem = validateExperimentDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    const ok = await onSubmit(draft, rowId);
    setSaving(false);
    if (ok) onClose();
  }

  const selected = getCapability(capability);

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>
          {request.mode === "new" ? "Start an experiment" : "Edit experiment"}
        </DialogTitle>
        <DialogDescription>
          A small real-world experiment beats an abstract goal. Use something that already
          happens in your week rather than adding a new obligation.
        </DialogDescription>
      </DialogHeader>

      {request.mode === "new" && mentionConcentration ? (
        <p className="notice-soft">
          You already have {FOCUS_SOFT_LIMIT} or more in focus. Concentration is often the
          short-term mechanism; you could pause one first. You can still start this one.
        </p>
      ) : null}

      {request.mode === "new" ? (
        <div>
          <p className="text-xs font-medium text-foreground">Start from an example</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {EXPERIMENT_TEMPLATES.map(template => (
              <button
                key={template.objective}
                type="button"
                onClick={() => applyTemplate(template)}
                className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground/80 hover:border-primary/40 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              >
                {template.objective}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <Field label="Capability" hint={`Evidence of development: ${selected.evidence}`}>
        {id => (
          <select
            id={id}
            className="input-dark"
            value={capability}
            onChange={event => {
              if (isCapabilityKey(event.target.value)) setCapability(event.target.value);
            }}
          >
            {CAPABILITIES.map(option => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field
        label="What do you want to be able to do?"
        hint={objectiveHint ? `The example's aim is "${objectiveHint}". Make it concrete for you.` : undefined}
      >
        {id => (
          <input
            id={id}
            className="input-dark"
            value={objective}
            maxLength={EXPERIMENT_TEXT_MAX}
            placeholder="One concrete thing, e.g. tell the story of my shadowing day so people want the ending"
            onChange={event => {
              setObjective(event.target.value);
              setError(null);
            }}
            required
          />
        )}
      </Field>

      <Field label="Where does this already come up in your week?" optional>
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={practice}
            maxLength={EXPERIMENT_TEXT_MAX}
            placeholder="A class, a meeting, a dinner, a training session"
            onChange={event => setPractice(event.target.value)}
          />
        )}
      </Field>

      <Field label="How will you know it's working?" optional>
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={evidenceSought}
            maxLength={EXPERIMENT_TEXT_MAX}
            placeholder="Something you could see in the real world"
            onChange={event => setEvidenceSought(event.target.value)}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Serves an ambition" optional>
          {id => (
            <select
              id={id}
              className="input-dark"
              value={ambitionId}
              onChange={event => setAmbitionId(event.target.value)}
            >
              <option value="">None</option>
              {activeAmbitions.map(ambition => (
                <option key={ambition.id} value={ambition.id}>
                  {ambition.statement.length > 60
                    ? `${ambition.statement.slice(0, 57)}…`
                    : ambition.statement}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Review on" optional>
          {id => (
            <input
              id={id}
              type="date"
              className="input-dark"
              value={reviewOn}
              onChange={event => setReviewOn(event.target.value)}
            />
          )}
        </Field>
      </div>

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
          {saving ? "Saving…" : request.mode === "new" ? "Start" : "Save"}
        </button>
      </DialogFooter>
    </form>
  );
}

export function EvidenceNoteDialog({
  experiment,
  today,
  onClose,
  onSubmit,
}: {
  experiment: CapabilityExperimentRow | null;
  today: string;
  onClose: () => void;
  onSubmit: (
    input: { observedOn: string; note: string },
    rowId: string
  ) => Promise<boolean>;
}) {
  return (
    <Dialog open={experiment !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-md">
        {experiment ? (
          <EvidenceNoteForm
            key={experiment.id}
            experiment={experiment}
            today={today}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EvidenceNoteForm({
  experiment,
  today,
  onClose,
  onSubmit,
}: {
  experiment: CapabilityExperimentRow;
  today: string;
  onClose: () => void;
  onSubmit: (
    input: { observedOn: string; note: string },
    rowId: string
  ) => Promise<boolean>;
}) {
  const [observedOn, setObservedOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [rowId] = useState(() => crypto.randomUUID());

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!note.trim() || !observedOn) return;
    setSaving(true);
    const ok = await onSubmit({ observedOn, note }, rowId);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Add a note</DialogTitle>
        <DialogDescription>{experiment.objective}</DialogDescription>
      </DialogHeader>
      <Field label="When">
        {id => (
          <input
            id={id}
            type="date"
            className="input-dark"
            value={observedOn}
            max={today}
            onChange={event => setObservedOn(event.target.value)}
            required
          />
        )}
      </Field>
      <Field
        label="What did you try, and how did it go for you?"
        hint="Keep it about what you did. Details about other people don't need to be here."
      >
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={note}
            maxLength={2000}
            onChange={event => setNote(event.target.value)}
            required
          />
        )}
      </Field>
      <DialogFooter className="gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving || !note.trim()}>
          {saving ? "Saving…" : "Save note"}
        </button>
      </DialogFooter>
    </form>
  );
}

export function ExperimentReviewDialog({
  experiment,
  notes,
  today,
  onClose,
  onSubmit,
}: {
  experiment: CapabilityExperimentRow | null;
  notes: CapabilityEvidenceRow[];
  today: string;
  onClose: () => void;
  onSubmit: (review: ExperimentReview) => Promise<boolean>;
}) {
  return (
    <Dialog open={experiment !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        {experiment ? (
          <ExperimentReviewForm
            key={experiment.id}
            experiment={experiment}
            notes={notes}
            today={today}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const NEXT_OPTIONS: { value: ExperimentReview["next"]; label: string }[] = [
  { value: "continue", label: "Keep going" },
  { value: "complete", label: "Complete it" },
  { value: "stop", label: "Stop it" },
];

function ExperimentReviewForm({
  experiment,
  notes,
  today,
  onClose,
  onSubmit,
}: {
  experiment: CapabilityExperimentRow;
  notes: CapabilityEvidenceRow[];
  today: string;
  onClose: () => void;
  onSubmit: (review: ExperimentReview) => Promise<boolean>;
}) {
  const [outcome, setOutcome] = useState("");
  const [independentNow, setIndependentNow] = useState(experiment.independent_now ?? "");
  const [state, setState] = useState<EvidenceState | null>(
    experiment.evidence_state === "unassessed" ? null : experiment.evidence_state
  );
  const [next, setNext] = useState<ExperimentReview["next"]>("continue");
  const [reviewOn, setReviewOn] = useState(addDaysToDateKey(today, DEFAULT_REVIEW_AFTER_DAYS));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!state) {
      setError("Pick what the evidence shows. Unknown is a fine answer.");
      return;
    }
    setSaving(true);
    const ok = await onSubmit({
      outcome,
      independent_now: independentNow,
      evidence_state: state,
      next,
      review_on: next === "continue" ? reviewOn || null : null,
    });
    setSaving(false);
    if (ok) onClose();
  }

  const recent = notes.slice(0, 3);

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Review: {getCapability(experiment.capability).label}</DialogTitle>
        <DialogDescription>{experiment.objective}</DialogDescription>
      </DialogHeader>

      {experiment.evidence_sought ? (
        <p className="notice-soft">
          You said you'd know it's working when: <span className="text-foreground">{experiment.evidence_sought}</span>
        </p>
      ) : null}

      {recent.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-foreground">Your recent notes</p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {recent.map(note => (
              <li key={note.id}>
                <span className="font-medium text-foreground/80">{formatDayLabel(note.observed_on)}:</span>{" "}
                {note.note}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Field label="What happened?" optional>
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={outcome}
            maxLength={EXPERIMENT_TEXT_MAX}
            placeholder="What did you try, and how did it go for you?"
            onChange={event => setOutcome(event.target.value)}
          />
        )}
      </Field>

      <Field
        label="What can you now do on your own?"
        optional
        hint="Without AI or a script. This is the evidence that counts."
      >
        {id => (
          <textarea
            id={id}
            className={textAreaClass}
            value={independentNow}
            maxLength={EXPERIMENT_TEXT_MAX}
            onChange={event => setIndependentNow(event.target.value)}
          />
        )}
      </Field>

      <fieldset>
        <legend className="text-xs font-medium text-foreground">What does the evidence show?</legend>
        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
          {REVIEW_EVIDENCE_CHOICES.map(choice => (
            <label
              key={choice}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-lg border border-border p-2 text-xs",
                state === choice && "border-primary/50 bg-primary/5"
              )}
            >
              <input
                type="radio"
                name="evidence-state"
                value={choice}
                checked={state === choice}
                onChange={() => {
                  setState(choice);
                  setError(null);
                }}
                className="mt-0.5"
              />
              <span>
                <span className="block font-medium text-foreground">
                  {EVIDENCE_STATE_META[choice].label}
                </span>
                <span className="block text-muted-foreground">
                  {EVIDENCE_STATE_META[choice].meaning}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-xs font-medium text-foreground">What next?</legend>
        <div className="mt-1.5 flex flex-wrap gap-3">
          {NEXT_OPTIONS.map(option => (
            <label key={option.value} className="flex cursor-pointer items-center gap-1.5 text-sm">
              <input
                type="radio"
                name="experiment-next"
                value={option.value}
                checked={next === option.value}
                onChange={() => setNext(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      {next === "continue" ? (
        <Field label="Next review on" optional>
          {id => (
            <input
              id={id}
              type="date"
              className="input-dark"
              value={reviewOn}
              onChange={event => setReviewOn(event.target.value)}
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
          {saving ? "Saving…" : "Save review"}
        </button>
      </DialogFooter>
    </form>
  );
}
