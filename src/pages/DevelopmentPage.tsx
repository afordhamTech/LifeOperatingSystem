import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import {
  CollapsibleSection,
  EmptyStateCard,
  EvidenceStatePill,
  PageDecisionHeader,
  StatusPill,
} from "@/components/ui-kit";
import { SyncBadge } from "@/components/SyncBadge";
import {
  EvidenceNoteDialog,
  ExperimentEditorDialog,
  ExperimentReviewDialog,
  type ExperimentEditorRequest,
} from "@/components/direction/ExperimentDialogs";
import { DirectionNotices, LinkButton } from "@/components/direction/fields";
import { useDirectionData } from "@/hooks/useDirectionData";
import { useToday } from "@/hooks/useToday";
import { CAPABILITIES, getCapabilityLabel } from "@/lib/capabilities";
import {
  EXPERIMENT_STATUS_LABELS,
  applyExperimentReview,
  capabilitiesInFocus,
  createEvidenceRow,
  createExperimentRow,
  groupEvidenceByExperiment,
  isReviewDue,
  setExperimentStatus,
  shouldMentionConcentration,
  splitExperiments,
  updateExperimentRow,
  type CapabilityEvidenceRow,
  type CapabilityExperimentRow,
  type ExperimentDraft,
  type ExperimentReview,
} from "@/lib/development";
import type { LifeAmbitionRow } from "@/lib/ambitions";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

function nowIso() {
  return new Date().toISOString();
}

export default function DevelopmentPage() {
  const store = useDirectionData();
  const today = useToday();
  const [editor, setEditor] = useState<ExperimentEditorRequest | null>(null);
  const [noting, setNoting] = useState<CapabilityExperimentRow | null>(null);
  const [reviewing, setReviewing] = useState<CapabilityExperimentRow | null>(null);

  const { experiments, evidence, ambitions } = store.data;
  const { focus, notInFocus } = useMemo(() => splitExperiments(experiments), [experiments]);
  const notesByExperiment = useMemo(() => groupEvidenceByExperiment(evidence), [evidence]);
  const inFocus = useMemo(() => capabilitiesInFocus(experiments), [experiments]);
  const ambitionById = useMemo(
    () => new Map(ambitions.map(ambition => [ambition.id, ambition])),
    [ambitions]
  );

  async function submitEditor(draft: ExperimentDraft, rowId: string) {
    if (!editor) return false;
    const row =
      editor.mode === "new"
        ? createExperimentRow(draft, {
            id: rowId,
            userId: store.ownerId,
            nowIso: nowIso(),
          })
        : updateExperimentRow(editor.experiment, draft, { nowIso: nowIso() });
    return store.saveExperiments([row]);
  }

  async function submitNote(
    input: { observedOn: string; note: string },
    rowId: string
  ) {
    if (!noting) return false;
    return store.saveEvidence([
      createEvidenceRow(
        { experimentId: noting.id, observedOn: input.observedOn, note: input.note },
        { id: rowId, userId: store.ownerId, nowIso: nowIso() }
      ),
    ]);
  }

  async function submitReview(review: ExperimentReview) {
    if (!reviewing) return false;
    return store.saveExperiments([
      applyExperimentReview(reviewing, review, { nowIso: nowIso() }),
    ]);
  }

  const startButton = (
    <button
      type="button"
      className="btn-primary gap-1.5"
      onClick={() => setEditor({ mode: "new" })}
      disabled={!store.canEdit}
    >
      <Plus size={15} aria-hidden="true" />
      Start an experiment
    </button>
  );

  return (
    <div className="space-y-6 pb-16">
      <PageDecisionHeader
        title="Development"
        question="Which few capabilities am I deliberately developing right now?"
      >
        <SyncBadge status={store.syncStatus} />
        {startButton}
      </PageDecisionHeader>

      <DirectionNotices
        syncError={store.syncError}
        draftCount={store.draftCount}
        hasSupabaseConfig={store.hasSupabaseConfig}
        onRetry={store.retry}
      />

      <section aria-labelledby="focus-heading" className="space-y-2">
        <h2 id="focus-heading" className="text-sm font-semibold text-foreground">
          Current focus
        </h2>
        {focus.length === 0 && !store.isLoading ? (
          <EmptyStateCard
            missing="Nothing in focus"
            nextAction="Pick one capability and one place it already comes up in your week."
            why="Broad exposure over years, concentration for now. Real evidence comes from what you do, not from what you log."
            action={startButton}
          />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {focus.map(experiment => (
              <ExperimentCard
                key={experiment.id}
                experiment={experiment}
                ambition={experiment.ambition_id ? ambitionById.get(experiment.ambition_id) : undefined}
                notes={notesByExperiment.get(experiment.id) ?? []}
                reviewDue={isReviewDue(experiment, today)}
                canEdit={store.canEdit}
                onNote={() => setNoting(experiment)}
                onReview={() => setReviewing(experiment)}
                onEdit={() => setEditor({ mode: "edit", experiment })}
                onPause={() =>
                  void store.saveExperiments([
                    setExperimentStatus(experiment, "paused", { nowIso: nowIso() }),
                  ])
                }
              />
            ))}
          </ul>
        )}
      </section>

      <CollapsibleSection
        title="Capability portfolio"
        subtitle="Seventeen capabilities. Choose a few at a time; breadth comes over years."
      >
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {CAPABILITIES.map(capability => (
            <li key={capability.key} className="rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{capability.label}</span>
                {inFocus.has(capability.key) ? <StatusPill tone="info">In focus</StatusPill> : null}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{capability.evidence}</p>
              {capability.pipeline ? (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {capability.pipeline.name}: {capability.pipeline.steps.join(" → ")}
                </p>
              ) : null}
              <LinkButton
                className="-ml-1.5 mt-1"
                onClick={() => setEditor({ mode: "new", capability: capability.key })}
                disabled={!store.canEdit}
              >
                Start an experiment
              </LinkButton>
            </li>
          ))}
        </ul>
      </CollapsibleSection>

      {notInFocus.length > 0 ? (
        <CollapsibleSection
          title="Not in focus"
          subtitle="Paused, completed and stopped experiments, with what you found."
        >
          <ul className="space-y-2">
            {notInFocus.map(experiment => (
              <li key={experiment.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      {getCapabilityLabel(experiment.capability)} ·{" "}
                      {EXPERIMENT_STATUS_LABELS[experiment.status]}
                    </p>
                    <p className="text-sm text-foreground">{experiment.objective}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <EvidenceStatePill state={experiment.evidence_state} />
                    <LinkButton
                      onClick={() =>
                        void store.saveExperiments([
                          setExperimentStatus(experiment, "active", { nowIso: nowIso() }),
                        ])
                      }
                      disabled={!store.canEdit}
                    >
                      Back in focus
                    </LinkButton>
                    <LinkButton
                      onClick={() => void store.archive("capability_experiments", experiment.id)}
                      disabled={!store.canEdit}
                    >
                      Remove
                    </LinkButton>
                  </div>
                </div>
                {experiment.independent_now ? (
                  <p className="mt-1 text-xs text-foreground/80">
                    On my own now: {experiment.independent_now}
                  </p>
                ) : null}
                {experiment.outcome ? (
                  <p className="mt-1 text-xs text-muted-foreground">{experiment.outcome}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Ambitions for each life domain live on{" "}
        <Link to="/direction" className="font-medium text-primary hover:underline">
          Direction
        </Link>
        . Nothing here creates tasks or calendar events.
      </p>

      <ExperimentEditorDialog
        request={editor}
        today={today}
        ambitions={ambitions}
        mentionConcentration={shouldMentionConcentration(experiments)}
        onClose={() => setEditor(null)}
        onSubmit={submitEditor}
      />
      <EvidenceNoteDialog
        experiment={noting}
        today={today}
        onClose={() => setNoting(null)}
        onSubmit={submitNote}
      />
      <ExperimentReviewDialog
        experiment={reviewing}
        notes={reviewing ? (notesByExperiment.get(reviewing.id) ?? []) : []}
        today={today}
        onClose={() => setReviewing(null)}
        onSubmit={submitReview}
      />
    </div>
  );
}

function ExperimentCard({
  experiment,
  ambition,
  notes,
  reviewDue,
  canEdit,
  onNote,
  onReview,
  onEdit,
  onPause,
}: {
  experiment: CapabilityExperimentRow;
  ambition?: LifeAmbitionRow;
  notes: CapabilityEvidenceRow[];
  reviewDue: boolean;
  canEdit: boolean;
  onNote: () => void;
  onReview: () => void;
  onEdit: () => void;
  onPause: () => void;
}) {
  const latest = notes[0];
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-card p-4",
        reviewDue ? "border-primary/40" : "border-border"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {getCapabilityLabel(experiment.capability)}
        </span>
        <div className="flex items-center gap-1.5">
          {reviewDue ? <StatusPill tone="info">Review due</StatusPill> : null}
          <EvidenceStatePill state={experiment.evidence_state} />
        </div>
      </div>
      <p className="text-sm font-medium text-foreground">{experiment.objective}</p>
      <dl className="space-y-1 text-xs">
        {experiment.practice ? (
          <div>
            <dt className="inline text-muted-foreground">Where it comes up: </dt>
            <dd className="inline text-foreground/90">{experiment.practice}</dd>
          </div>
        ) : null}
        {experiment.evidence_sought ? (
          <div>
            <dt className="inline text-muted-foreground">You'll know by: </dt>
            <dd className="inline text-foreground/90">{experiment.evidence_sought}</dd>
          </div>
        ) : null}
        {ambition ? (
          <div>
            <dt className="inline text-muted-foreground">Serves: </dt>
            <dd className="inline text-foreground/90">{ambition.statement}</dd>
          </div>
        ) : null}
        {experiment.review_on ? (
          <div>
            <dt className="inline text-muted-foreground">Review: </dt>
            <dd className="inline text-foreground/90">{formatDayLabel(experiment.review_on)}</dd>
          </div>
        ) : null}
      </dl>
      {latest ? (
        <div className="rounded-lg bg-muted/40 p-2 text-xs">
          <span className="font-medium text-foreground/80">{formatDayLabel(latest.observed_on)}:</span>{" "}
          <span className="text-foreground/90">{latest.note}</span>
          {notes.length > 1 ? (
            <details className="mt-1">
              <summary className="cursor-pointer text-muted-foreground">
                {notes.length - 1} earlier {notes.length - 1 === 1 ? "note" : "notes"}
              </summary>
              <ul className="mt-1 space-y-1">
                {notes.slice(1).map(note => (
                  <li key={note.id}>
                    <span className="font-medium text-foreground/80">
                      {formatDayLabel(note.observed_on)}:
                    </span>{" "}
                    {note.note}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-1 pt-1">
        <LinkButton onClick={onNote} disabled={!canEdit}>
          Add a note
        </LinkButton>
        <LinkButton onClick={onReview} disabled={!canEdit}>
          Review
        </LinkButton>
        <LinkButton onClick={onEdit} disabled={!canEdit}>
          Edit
        </LinkButton>
        <LinkButton onClick={onPause} disabled={!canEdit}>
          Pause
        </LinkButton>
      </div>
    </li>
  );
}
