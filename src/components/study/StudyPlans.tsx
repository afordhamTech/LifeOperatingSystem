import { useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  Pencil,
  Plus,
} from "lucide-react";
import { Link } from "react-router";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useStudyPlans, type PlanLibrary } from "@/hooks/useStudyPlans";
import {
  formatPlanDay,
  portablePlan,
  sessionBrief,
  studyAgenda,
  studyLink,
} from "@/lib/study/plan-library";
import { studyModeLabel, type StudyExamRow } from "@/lib/study-tracking";
import { nextStep, type StudyPlan, type StudyStep } from "@/lib/study/plan";
import { StudyPlanEditor, outline, solid, field } from "./StudyPlanEditor";

export function StudyAgenda({
  date,
  view,
}: {
  date: string;
  view: "day" | "next";
}) {
  const { userId, isLoading } = useSupabaseSession();
  const { plans, local } = useStudyPlans(userId, isLoading, !userId);
  if (!plans) return null;
  const rows = studyAgenda(plans, date, view);
  if (!rows.length) return null;
  return (
    <section aria-label="Study plans" className="card-surface px-4 py-3">
      <div className="mb-1 text-xs font-semibold text-muted-foreground">
        {view === "next"
          ? "Next study sessions"
          : "Study sessions · " + formatPlanDay(date)}
      </div>
      <div className="max-h-56 divide-y divide-border overflow-auto">
        {rows.map(({ entry, step }) => (
          <Link
            key={studyLink(entry, step)}
            to={studyLink(entry, step) + (local ? "&device=1" : "")}
            className="flex items-center gap-2 rounded py-2 hover:bg-muted"
          >
            <span className="min-w-0 flex-1 break-words text-sm">
              <b>{entry.plan.course}</b> · {step.title}
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {formatPlanDay(step.date)} · {step.minutes} min
                {view === "next" && step.date < date ? " · Catch up" : ""}
              </span>
            </span>
            <ArrowRight size={16} />
          </Link>
        ))}
      </div>
    </section>
  );
}

function exportFile(plan: StudyPlan) {
  const blob = new Blob([JSON.stringify(portablePlan(plan), null, 2)], {
    type: "application/json",
  });
  const uri = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = uri;
  link.download = plan.id + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(uri), 1000);
}

type Props = {
  courseId: string;
  course: string;
  library: PlanLibrary;
  today: string;
  exams: StudyExamRow[];
  suggestions: string[];
  initialPlan?: string | null;
  initialStep?: string | null;
  openLog?: (independent: boolean) => void;
};

export function StudyPlans({
  courseId,
  course,
  library,
  today,
  exams,
  suggestions,
  initialPlan,
  initialStep,
  openLog,
}: Props) {
  const { plans, local, refresh, change, saving, error, signedOut } = library;
  const [creating, setCreating] = useState(false);
  const [chosen, setChosen] = useState(initialPlan);
  const [focused, setFocused] = useState(initialStep);
  const [editing, setEditing] = useState<{
    step: StudyStep;
    revision: number;
  } | null>(null);
  const [copied, setCopied] = useState("");
  const [confirm, setConfirm] = useState(false);
  const entries = (plans ?? [])
    .filter(e => e.courseId === courseId)
    .sort((a, b) => a.plan.title.localeCompare(b.plan.title));
  const selected = entries.find(e => e.plan.id === chosen) ?? entries[0];
  const plan = selected?.plan;
  const step =
    plan?.steps.find(s => s.id === focused && !s.completedOn) ??
    (plan && nextStep(plan));
  function choose(id: string) {
    setChosen(id);
    setFocused(null);
    setEditing(null);
    setConfirm(false);
    setCopied("");
    setCreating(false);
  }
  async function save(plan: StudyPlan, revision: number | null) {
    if (await change(courseId, plan, revision)) choose(plan.id);
  }
  function changeStep(updated: StudyStep, revision: number) {
    void save(
      {
        ...plan,
        steps: plan.steps.map(s => (s.id === updated.id ? updated : s)),
      },
      revision
    );
  }
  function toggle(s: StudyStep) {
    const next = { ...s };
    if (s.completedOn) delete next.completedOn;
    else next.completedOn = today;
    changeStep(next, selected.revision);
  }
  if (signedOut) return <p>Sign in to see your course plans.</p>;
  const done = plan?.steps.filter(s => s.completedOn).length ?? 0;
  const editingThis =
    editing && plan?.steps.some(s => s.id === editing.step.id);
  return (
    <div className="min-w-0 space-y-3">
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-red-300 p-3 text-sm"
        >
          <span className="flex-1 break-words">{error}</span>
          <button
            className={outline}
            onClick={() => {
              choose(chosen ?? "");
              void refresh();
            }}
          >
            Reload plans
          </button>
        </div>
      )}
      {local && (
        <div className="text-xs text-muted-foreground">
          Plans stay in this browser. An export includes the schedule without
          your checkmarks.
        </div>
      )}
      {!plans ? (
        !error && <p>Loading plans…</p>
      ) : !plan || creating ? (
        <StudyPlanEditor
          course={course}
          entries={entries}
          exams={exams}
          today={today}
          suggestions={suggestions}
          saving={saving}
          onCancel={plan ? () => setCreating(false) : undefined}
          onSave={save}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={field + " max-w-sm flex-1 basis-48"}
              value={plan.id}
              aria-label="Active plan"
              onChange={e => choose(e.target.value)}
            >
              {entries.map(e => (
                <option key={e.plan.id} value={e.plan.id}>
                  {e.plan.title}
                </option>
              ))}
            </select>
            <button
              className={outline}
              disabled={saving}
              onClick={() => {
                choose(plan.id);
                setCreating(true);
              }}
            >
              <Plus size={15} />
              New or import
            </button>
            <button className={outline} onClick={() => exportFile(plan)}>
              <Download size={15} />
              Export schedule
            </button>
          </div>
          <section className="overflow-hidden rounded-2xl bg-[#183e40] text-[#fbf8ef] shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-5 py-3 text-xs text-[#c8e5dc]">
              <span className="font-semibold uppercase tracking-wider">
                {step
                  ? step.date < today
                    ? "Catch up"
                    : step.date === today
                      ? "Today"
                      : "Up next"
                  : "Schedule complete"}
                {step?.phase ? "  /  " + step.phase : ""}
              </span>
              <span>
                {done} of {plan.steps.length} checked off
              </span>
            </div>
            <div className="p-5">
              {step ? (
                <>
                  <div className="text-sm text-[#d6ece5]">
                    {formatPlanDay(step.date)} · {step.minutes} min ·{" "}
                    {step.mode === "independent"
                      ? "Without AI"
                      : studyModeLabel(step.mode)}
                  </div>
                  <h2 className="mt-2 break-words text-2xl font-semibold">
                    {step.title}
                  </h2>
                  <p className="mt-2 max-w-2xl break-words text-sm leading-6">
                    {step.action}
                  </p>
                  {step.reference && (
                    <p className="mt-2 break-words text-sm font-medium text-[#ffdbac]">
                      {step.reference}
                    </p>
                  )}
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    {step.mode !== "independent" && (
                      <button
                        className={outline}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              sessionBrief(plan, step)
                            );
                            setCopied(step.id);
                          } catch {
                            setCopied("!" + step.id);
                          }
                        }}
                      >
                        <Copy size={15} />
                        {copied === step.id ? "Copied" : "Copy study prompt"}
                      </button>
                    )}
                    {openLog && (
                      <button
                        className="rounded-lg border border-white/40 px-3 py-2 text-xs font-semibold hover:bg-white/10"
                        onClick={() => openLog(step.mode === "independent")}
                      >
                        {step.mode === "independent"
                          ? "Record unaided result"
                          : "Open study log"}
                      </button>
                    )}
                    <button
                      className="inline-flex items-center gap-1 rounded-lg border border-white/40 px-3 py-2 text-xs font-semibold hover:bg-white/10"
                      disabled={saving || !!editingThis}
                      onClick={() => toggle(step)}
                    >
                      <Check size={15} />
                      Check off
                    </button>
                  </div>
                  {copied === "!" + step.id && (
                    <textarea
                      readOnly
                      aria-label="Copy this study prompt"
                      className={field + " mt-3 min-h-36"}
                      value={sessionBrief(plan, step)}
                    />
                  )}
                </>
              ) : (
                <h2 className="text-xl font-semibold">
                  All sessions checked off
                </h2>
              )}
            </div>
            <div className="h-1.5 bg-white/15">
              <div
                className="h-full bg-[#eec394]"
                style={{ width: (100 * done) / plan.steps.length + "%" }}
              />
            </div>
          </section>
          <p className="text-xs text-muted-foreground">
            Checkmarks track your schedule. Only recorded practice counts toward
            learning evidence.
          </p>
          <div className="card-surface divide-y divide-border">
            {plan.steps.map((s, i) => (
              <div key={s.id}>
                {s.phase && s.phase !== plan.steps[i - 1]?.phase && (
                  <h3 className="break-words px-4 pb-1 pt-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {s.phase}
                  </h3>
                )}
                <div
                  className={
                    "flex items-center gap-3 px-4 py-3 " +
                    (step?.id === s.id ? "bg-primary/5" : "")
                  }
                >
                  <button
                    aria-label={
                      (s.completedOn ? "Reopen " : "Check off ") + s.title
                    }
                    aria-pressed={!!s.completedOn}
                    disabled={saving || !!editingThis}
                    className="text-primary"
                    onClick={() => toggle(s)}
                  >
                    {s.completedOn ? (
                      <CheckCircle2 size={19} />
                    ) : (
                      <Circle size={19} />
                    )}
                  </button>
                  <button
                    className="min-w-0 flex-1 text-left hover:underline"
                    disabled={!!s.completedOn || !!editingThis}
                    onClick={() => setFocused(s.id)}
                  >
                    <span className="block text-xs text-muted-foreground">
                      {formatPlanDay(s.date)} · {s.minutes} min
                    </span>
                    <span
                      className={
                        "block break-words text-sm font-semibold " +
                        (s.completedOn ? "line-through opacity-60" : "")
                      }
                    >
                      {s.title}
                    </span>
                    {s.reference && (
                      <span className="block break-words text-xs text-muted-foreground">
                        {s.reference}
                      </span>
                    )}
                  </button>
                  {!s.completedOn && (
                    <button
                      aria-label={"Edit " + s.title}
                      className={outline}
                      disabled={saving || !!editingThis}
                      onClick={() =>
                        setEditing({ step: s, revision: selected.revision })
                      }
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                </div>
                {editing?.step.id === s.id && (
                  <form
                    className="space-y-3 bg-muted/50 p-4"
                    onSubmit={e => {
                      e.preventDefault();
                      changeStep(editing.step, editing.revision);
                    }}
                  >
                    <div className="flex flex-wrap gap-3">
                      <label className="text-xs">
                        Date
                        <input
                          className={field}
                          type="date"
                          required
                          value={editing.step.date}
                          onChange={e =>
                            setEditing({
                              ...editing,
                              step: { ...editing.step, date: e.target.value },
                            })
                          }
                        />
                      </label>
                      <label className="text-xs">
                        Minutes
                        <input
                          className={field}
                          type="number"
                          min={1}
                          max={480}
                          required
                          value={editing.step.minutes || ""}
                          onChange={e =>
                            setEditing({
                              ...editing,
                              step: {
                                ...editing.step,
                                minutes: Number(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                    </div>
                    <label className="block text-xs">
                      Study action
                      <textarea
                        className={field}
                        maxLength={600}
                        required
                        value={editing.step.action}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            step: { ...editing.step, action: e.target.value },
                          })
                        }
                      />
                    </label>
                    <button className={solid} disabled={saving}>
                      Save changes
                    </button>{" "}
                    <button
                      type="button"
                      className={outline}
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </div>
            ))}
          </div>
          {confirm ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              Remove this schedule and its checkmarks? Study logs will stay.
              <button
                className={outline}
                disabled={saving}
                onClick={async () => {
                  if (await change(courseId, plan, selected.revision, true))
                    choose("");
                }}
              >
                Remove schedule
              </button>
              <button className={outline} onClick={() => setConfirm(false)}>
                Keep plan
              </button>
            </div>
          ) : (
            <button
              className="text-xs text-muted-foreground underline"
              disabled={saving || !!editingThis}
              onClick={() => setConfirm(true)}
            >
              Remove plan
            </button>
          )}
        </>
      )}
    </div>
  );
}
