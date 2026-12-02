import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import {
  CollapsibleSection,
  EmptyStateCard,
  EvidenceStatePill,
  PageDecisionHeader,
} from "@/components/ui-kit";
import { SyncBadge } from "@/components/SyncBadge";
import {
  AmbitionEditorDialog,
  AmbitionReviewDialog,
  type AmbitionEditorRequest,
  type AmbitionReviewChoice,
} from "@/components/direction/AmbitionDialogs";
import { DirectionNotices, LinkButton } from "@/components/direction/fields";
import { useDirectionData } from "@/hooks/useDirectionData";
import { useToday } from "@/hooks/useToday";
import {
  AMBITION_STATUS_LABELS,
  GOAL_TYPE_META,
  HORIZON_META,
  ambitionsDueForRevisit,
  buildRevision,
  changedDirectionHistory,
  closeAmbition,
  createAmbitionRow,
  groupActiveAmbitionsByDomain,
  keepAmbition,
  normalizeAmbitionDraft,
  reopenAmbition,
  type AmbitionDraft,
  type LifeAmbitionRow,
} from "@/lib/ambitions";
import { getCapabilityLabel } from "@/lib/capabilities";
import { experimentsForAmbition, relinkExperimentsToRevision } from "@/lib/development";
import { toDateKey } from "@/lib/date-helpers";
import {
  LIFE_DOMAINS,
  getLifeDomainLabel,
  type LifeDomainDefinition,
} from "@/lib/life-domains";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import type { CapabilityExperimentRow } from "@/lib/development";

function ambitionMeta(ambition: LifeAmbitionRow): string {
  const parts: string[] = [];
  if (ambition.horizon) parts.push(HORIZON_META[ambition.horizon].label);
  if (ambition.goal_type) parts.push(GOAL_TYPE_META[ambition.goal_type].label);
  return parts.join(" · ");
}

export default function DirectionPage() {
  const store = useDirectionData();
  const today = useToday();
  const [editor, setEditor] = useState<AmbitionEditorRequest | null>(null);
  const [reviewing, setReviewing] = useState<LifeAmbitionRow | null>(null);

  const { ambitions, experiments } = store.data;
  const byDomain = useMemo(() => groupActiveAmbitionsByDomain(ambitions), [ambitions]);
  const due = useMemo(() => ambitionsDueForRevisit(ambitions, today), [ambitions, today]);
  const history = useMemo(() => changedDirectionHistory(ambitions), [ambitions]);
  const activeCount = useMemo(
    () => ambitions.filter(row => row.status === "active").length,
    [ambitions]
  );

  async function submitEditor(
    draft: AmbitionDraft,
    closingNote: string | null,
    rowId: string
  ) {
    if (!editor) return false;
    const nowIso = new Date().toISOString();
    if (editor.mode === "new") {
      return store.saveAmbitions([
        createAmbitionRow(draft, { id: rowId, userId: store.ownerId, nowIso }),
      ]);
    }
    if (editor.mode === "edit") {
      return store.saveAmbitions([
        { ...editor.ambition, ...normalizeAmbitionDraft(draft), updated_at: nowIso },
      ]);
    }
    const { closed, next } = buildRevision(editor.ambition, draft, {
      id: rowId,
      nowIso,
      closingNote,
    });
    if (!(await store.saveAmbitions([closed, next]))) return false;
    // Experiments still running for the old version now serve the new one.
    const moved = relinkExperimentsToRevision(experiments, editor.ambition.id, next.id, {
      nowIso,
    });
    // If moving them fails, the dialog stays open; saving again is safe
    // because the new version keeps the same id.
    return moved.length ? store.saveExperiments(moved) : true;
  }

  async function chooseReview(ambition: LifeAmbitionRow, choice: AmbitionReviewChoice) {
    const nowIso = new Date().toISOString();
    if (choice.kind === "revise") {
      setEditor({ mode: "revise", ambition });
      return true;
    }
    if (choice.kind === "keep") {
      return store.saveAmbitions([
        keepAmbition(
          ambition.status === "active" ? ambition : reopenAmbition(ambition, { nowIso }),
          { nowIso, revisitOn: choice.revisitOn }
        ),
      ]);
    }
    return store.saveAmbitions([
      closeAmbition(ambition, choice.kind, {
        nowIso,
        closingNote: choice.note,
        revisitOn: choice.kind === "set_aside" ? choice.revisitOn : null,
      }),
    ]);
  }

  const addButton = (
    <button
      type="button"
      className="btn-primary gap-1.5"
      onClick={() => setEditor({ mode: "new" })}
      disabled={!store.canEdit}
    >
      <Plus size={15} aria-hidden="true" />
      Add ambition
    </button>
  );

  return (
    <div className="space-y-6 pb-16">
      <PageDecisionHeader title="Direction" question="What matters across my life right now?">
        <SyncBadge status={store.syncStatus} />
        {addButton}
      </PageDecisionHeader>

      <DirectionNotices
        syncError={store.syncError}
        draftCount={store.draftCount}
        hasSupabaseConfig={store.hasSupabaseConfig}
        onRetry={store.retry}
      />

      {due.length > 0 ? (
        <section aria-labelledby="revisit-heading" className="space-y-2">
          <h2 id="revisit-heading" className="text-sm font-semibold text-foreground">
            Due for a revisit
          </h2>
          <ul className="space-y-2">
            {due.map(ambition => (
              <li
                key={ambition.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{ambition.statement}</p>
                  <p className="text-xs text-muted-foreground">
                    {getLifeDomainLabel(ambition.domain)}
                    {ambition.status === "set_aside" ? " · set aside" : ""}
                    {ambition.revisit_on ? ` · since ${formatDayLabel(ambition.revisit_on)}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => setReviewing(ambition)}
                  disabled={!store.canEdit}
                >
                  Look at it
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!store.isLoading && activeCount === 0 ? (
        <EmptyStateCard
          missing="No ambitions yet"
          nextAction="Add one only where you have a real ambition right now. Empty domains are fine."
          why="The six domains below stay the same for life. Ambitions under them change, and changing them is not failure."
          action={addButton}
        />
      ) : null}

      <section aria-label="Life domains" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {LIFE_DOMAINS.map(domain => (
          <DomainCard
            key={domain.key}
            domain={domain}
            ambitions={byDomain.get(domain.key) ?? []}
            experiments={experiments}
            canEdit={store.canEdit}
            onEdit={ambition => setEditor({ mode: "edit", ambition })}
            onReview={setReviewing}
          />
        ))}
      </section>

      <p className="text-xs text-muted-foreground">
        Capabilities that cut across domains live on{" "}
        <Link to="/development" className="font-medium text-primary hover:underline">
          Development
        </Link>
        .
      </p>

      {history.length > 0 ? (
        <CollapsibleSection
          title="Changed direction"
          subtitle="Revised, concluded and set-aside ambitions. Changing direction is not failure."
        >
          <ul className="space-y-2">
            {history.map(ambition => (
              <li key={ambition.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-foreground">{ambition.statement}</p>
                    <p className="text-xs text-muted-foreground">
                      {getLifeDomainLabel(ambition.domain)} · {AMBITION_STATUS_LABELS[ambition.status]}{" "}
                      {formatDayLabel(toDateKey(new Date(ambition.updated_at)))}
                    </p>
                  </div>
                  {ambition.status !== "revised" ? (
                    <LinkButton
                      onClick={() =>
                        void store.saveAmbitions([
                          reopenAmbition(ambition, { nowIso: new Date().toISOString() }),
                        ])
                      }
                      disabled={!store.canEdit}
                    >
                      Bring back
                    </LinkButton>
                  ) : null}
                </div>
                {ambition.closing_note ? (
                  <p className="mt-1 text-xs text-foreground/80">“{ambition.closing_note}”</p>
                ) : null}
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      ) : null}

      <AmbitionEditorDialog
        request={editor}
        onClose={() => setEditor(null)}
        onSubmit={submitEditor}
      />
      <AmbitionReviewDialog
        ambition={reviewing}
        onClose={() => setReviewing(null)}
        onChoose={chooseReview}
      />
    </div>
  );
}

function DomainCard({
  domain,
  ambitions,
  experiments,
  canEdit,
  onEdit,
  onReview,
}: {
  domain: LifeDomainDefinition;
  ambitions: LifeAmbitionRow[];
  experiments: CapabilityExperimentRow[];
  canEdit: boolean;
  onEdit: (ambition: LifeAmbitionRow) => void;
  onReview: (ambition: LifeAmbitionRow) => void;
}) {
  const headingId = `domain-${domain.key}`;
  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <header>
        <h2 id={headingId} className="text-sm font-semibold text-foreground">
          {domain.label}
        </h2>
        <p className="text-xs text-muted-foreground">{domain.encompasses}</p>
      </header>

      {ambitions.length > 0 ? (
        <ul className="space-y-2">
          {ambitions.map(ambition => {
            const meta = ambitionMeta(ambition);
            const linked = experimentsForAmbition(experiments, ambition.id);
            return (
              <li key={ambition.id} className="rounded-lg bg-muted/40 p-2.5">
                <p className="text-sm text-foreground">{ambition.statement}</p>
                {meta || ambition.revisit_on ? (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {meta}
                    {meta && ambition.revisit_on ? " · " : ""}
                    {ambition.revisit_on ? `look again ${formatDayLabel(ambition.revisit_on)}` : ""}
                  </p>
                ) : null}
                {linked.map(experiment => (
                  <p
                    key={experiment.id}
                    className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground"
                  >
                    <span>
                      Experiment: {getCapabilityLabel(experiment.capability)}
                    </span>
                    <EvidenceStatePill state={experiment.evidence_state} />
                  </p>
                ))}
                <div className="mt-1 flex gap-1">
                  <LinkButton onClick={() => onEdit(ambition)} disabled={!canEdit}>
                    Edit
                  </LinkButton>
                  <LinkButton onClick={() => onReview(ambition)} disabled={!canEdit}>
                    Revise or close
                  </LinkButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {domain.pages.length > 0 ? (
        <nav aria-label={`${domain.label} pages`} className="flex flex-wrap gap-1.5">
          {domain.pages.map(page => (
            <Link
              key={page.path}
              to={page.path}
              className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground/80 hover:border-primary/40 hover:text-primary"
            >
              {page.label}
            </Link>
          ))}
        </nav>
      ) : null}

      <details className="group mt-auto text-xs">
        <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
          How this domain develops
        </summary>
        <div className="mt-2 space-y-2">
          {domain.pipelines.length === 0 ? (
            <p className="text-muted-foreground">
              No set process. Not everything in life needs to become one.
            </p>
          ) : (
            domain.pipelines.map(pipeline => (
              <div key={pipeline.name}>
                <p className="font-medium text-foreground">{pipeline.name}</p>
                <ol className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-muted-foreground">
                  {pipeline.steps.map((step, index) => (
                    <li key={step} className="flex items-center gap-1">
                      {index > 0 ? <span aria-hidden="true">→</span> : null}
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))
          )}
          {domain.distinctions.map(text => (
            <blockquote key={text} className="border-l-2 border-border pl-2 text-foreground/80">
              {text}
            </blockquote>
          ))}
        </div>
      </details>
    </article>
  );
}
