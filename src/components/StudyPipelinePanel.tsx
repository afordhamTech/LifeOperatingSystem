import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { SyncBadge } from "@/components/SyncBadge";
import {
  EmptyStateCard,
  NextActionCard,
  StatusPill,
} from "@/components/ui-kit";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { toDateKey } from "@/lib/date-helpers";
import { createLifeeeId } from "@/lib/lifeee-persistence";
import { runSupabasePersistence } from "@/lib/persistence-runner";
import {
  CANVAS_KINDS,
  HEDY_KINDS,
  buildStudyDocPrompt,
  describeAttempt,
  listUnits,
  pipelineStatus,
  sourcesForUnit,
  studyKindLabel,
  summarizeUnassisted,
  unitKey,
  validateUnassistedAttempt,
  type CanvasKind,
  type HedyKind,
  type StudyCourseRow,
  type StudyDocRow,
  type StudySourceRow,
  type StudyStage,
  type UnassistedAttemptRow,
} from "@/lib/study-pipeline";
import {
  deleteStudyDoc,
  deleteStudySource,
  deleteUnassistedAttempt,
  fetchStudyPipeline,
  upsertStudyCourse,
  upsertStudyDoc,
  upsertStudySource,
  upsertUnassistedAttempt,
} from "@/lib/study-pipeline-persistence";

const LOCAL_USER = "local-draft";
const label = "text-[10px] uppercase tracking-wider text-[#6f685f] block mb-1";

function nowIso() {
  return new Date().toISOString();
}

function stampRow<T extends object>(row: T, userId: string | null) {
  const now = nowIso();
  return {
    id: createLifeeeId(),
    user_id: userId ?? LOCAL_USER,
    created_at: now,
    updated_at: now,
    ...row,
  };
}

type SourceForm = {
  kind: string;
  title: string;
  unit: string;
  date: string;
  content: string;
  link: string;
};
const emptySourceForm = (kind: string): SourceForm => ({
  kind,
  title: "",
  unit: "",
  date: toDateKey(new Date()),
  content: "",
  link: "",
});

type AttemptForm = {
  unit: string;
  attemptedOn: string;
  material: string;
  itemsAttempted: string;
  itemsCorrect: string;
  minutes: string;
  noAiConfirmed: boolean;
  brokeDown: string;
};
const emptyAttemptForm = (): AttemptForm => ({
  unit: "",
  attemptedOn: toDateKey(new Date()),
  material: "",
  itemsAttempted: "",
  itemsCorrect: "",
  minutes: "",
  noAiConfirmed: false,
  brokeDown: "",
});

export default function StudyPipelinePanel() {
  const {
    hasSupabaseConfig,
    isLoading: sessionLoading,
    userId,
  } = useSupabaseSession();
  const { syncStatus, setSyncStatus } = useSyncStatus("local");
  const remoteLoadedRef = useRef(false);

  const [courses, setCourses] = useState<StudyCourseRow[]>([]);
  const [sources, setSources] = useState<StudySourceRow[]>([]);
  const [docs, setDocs] = useState<StudyDocRow[]>([]);
  const [attempts, setAttempts] = useState<UnassistedAttemptRow[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [unitFilter, setUnitFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [courseForm, setCourseForm] = useState({
    courseName: "",
    professor: "",
    term: "",
  });
  const [showCourseForm, setShowCourseForm] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (sessionLoading) {
        setSyncStatus("waiting");
        return;
      }
      if (!hasSupabaseConfig || !userId) {
        remoteLoadedRef.current = false;
        setIsLoading(false);
        setNotice(
          hasSupabaseConfig
            ? "Not signed in. Study material stays as a local draft until you sign in."
            : "Sign-in is unavailable right now. Study material stays as a local draft."
        );
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return;
      }
      setIsLoading(true);
      setSyncStatus("loading");
      try {
        const data = await fetchStudyPipeline(userId);
        if (!active) return;
        setCourses(data.courses);
        setSources(data.sources);
        setDocs(data.docs);
        setAttempts(data.attempts);
        setSelectedCourseId(current => current ?? data.courses[0]?.id ?? null);
        remoteLoadedRef.current = true;
        setNotice(null);
        setSyncStatus("saved");
      } catch (loadError) {
        if (!active) return;
        remoteLoadedRef.current = false;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load the study pipeline."
        );
        setSyncStatus("error");
      }
      if (active) setIsLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [hasSupabaseConfig, sessionLoading, setSyncStatus, userId]);

  /** Applies a change locally, then saves it when signed in. */
  async function persist<T>(
    operation: (uid: string) => Promise<T>
  ): Promise<boolean> {
    if (!userId) {
      setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
      return true;
    }
    setSyncStatus("saving");
    setError(null);
    const result = await runSupabasePersistence({
      hasSupabaseConfig,
      userId,
      hasLoadedRemote: remoteLoadedRef.current,
      operation: () => operation(userId),
    });
    setSyncStatus(result.status);
    if (!result.ok) setError(result.error);
    return result.ok;
  }

  const course = courses.find(c => c.id === selectedCourseId) ?? null;
  const courseSources = useMemo(
    () => sources.filter(s => s.course_id === selectedCourseId),
    [sources, selectedCourseId]
  );
  const courseDocs = useMemo(
    () => docs.filter(d => d.course_id === selectedCourseId),
    [docs, selectedCourseId]
  );
  const courseAttempts = useMemo(
    () => attempts.filter(a => a.course_id === selectedCourseId),
    [attempts, selectedCourseId]
  );
  const units = useMemo(
    () => listUnits(courseSources, courseDocs, courseAttempts),
    [courseSources, courseDocs, courseAttempts]
  );
  const scopedSources = useMemo(
    () => sourcesForUnit(courseSources, unitFilter || null),
    [courseSources, unitFilter]
  );
  const inUnit = <T extends { unit: string | null }>(rows: T[]) =>
    unitFilter
      ? rows.filter(r => unitKey(r.unit) === unitKey(unitFilter))
      : rows;
  const status = pipelineStatus({
    sources: courseSources,
    docs: courseDocs,
    attempts: courseAttempts,
    unit: unitFilter || null,
  });

  const addCourse = async () => {
    const courseName = courseForm.courseName.trim();
    if (!courseName) return;
    const row = stampRow(
      {
        course_name: courseName,
        professor: courseForm.professor.trim() || null,
        term: courseForm.term.trim() || null,
        hedy_ref: null,
        canvas_ref: null,
        notes: null,
        archived_at: null,
      },
      userId
    ) as StudyCourseRow;
    setCourses(current => [...current, row]);
    setSelectedCourseId(row.id);
    setUnitFilter("");
    setCourseForm({ courseName: "", professor: "", term: "" });
    setShowCourseForm(false);
    await persist(uid =>
      upsertStudyCourse(uid, {
        id: row.id,
        course_name: row.course_name,
        professor: row.professor,
        term: row.term,
      })
    );
  };

  const addSource = async (stage: StudyStage, form: SourceForm) => {
    if (!course || !form.title.trim()) return false;
    const row = stampRow(
      {
        course_id: course.id,
        stage,
        kind: form.kind as HedyKind | CanvasKind,
        title: form.title.trim(),
        unit: form.unit.trim() || null,
        source_date: form.date || null,
        content: form.content.trim() || null,
        link: form.link.trim() || null,
        external_ref: null,
      },
      userId
    ) as StudySourceRow;
    setSources(current => [row, ...current]);
    await persist(uid =>
      upsertStudySource(uid, {
        id: row.id,
        course_id: row.course_id,
        stage: row.stage,
        kind: row.kind,
        title: row.title,
        unit: row.unit,
        source_date: row.source_date,
        content: row.content,
        link: row.link,
      })
    );
    return true;
  };

  const removeSource = async (id: string) => {
    setSources(current => current.filter(s => s.id !== id));
    await persist(uid => deleteStudySource(uid, id));
  };

  const saveDoc = async (title: string, body: string) => {
    if (!course || !title.trim() || !body.trim()) return false;
    const row = stampRow(
      {
        course_id: course.id,
        title: title.trim(),
        unit: unitFilter || null,
        body: body.trim(),
        source_ids: scopedSources.map(s => s.id),
        synthesized_at: nowIso(),
      },
      userId
    ) as StudyDocRow;
    setDocs(current => [row, ...current]);
    await persist(uid =>
      upsertStudyDoc(uid, {
        id: row.id,
        course_id: row.course_id,
        title: row.title,
        unit: row.unit,
        body: row.body,
        source_ids: row.source_ids,
        synthesized_at: row.synthesized_at,
      })
    );
    return true;
  };

  const removeDoc = async (id: string) => {
    setDocs(current => current.filter(d => d.id !== id));
    await persist(uid => deleteStudyDoc(uid, id));
  };

  const recordAttempt = async (form: AttemptForm) => {
    if (!course) return "Pick a course first.";
    const input = {
      unit: form.unit,
      attemptedOn: form.attemptedOn,
      material: form.material,
      itemsAttempted: Number(form.itemsAttempted),
      itemsCorrect: Number(form.itemsCorrect),
      minutes: form.minutes ? Number(form.minutes) : null,
      noAiConfirmed: form.noAiConfirmed,
      brokeDown: form.brokeDown,
    };
    const problem = validateUnassistedAttempt(input);
    if (problem) return problem;
    const row = stampRow(
      {
        course_id: course.id,
        unit: input.unit.trim() || null,
        attempted_on: input.attemptedOn,
        material: input.material.trim() || null,
        items_attempted: input.itemsAttempted,
        items_correct: input.itemsCorrect,
        minutes: input.minutes,
        no_ai_confirmed: true,
        broke_down: input.brokeDown.trim() || null,
      },
      userId
    ) as UnassistedAttemptRow;
    setAttempts(current => [row, ...current]);
    await persist(uid =>
      upsertUnassistedAttempt(uid, {
        id: row.id,
        course_id: row.course_id,
        unit: row.unit,
        attempted_on: row.attempted_on,
        material: row.material,
        items_attempted: row.items_attempted,
        items_correct: row.items_correct,
        minutes: row.minutes,
        no_ai_confirmed: true,
        broke_down: row.broke_down,
      })
    );
    return null;
  };

  const removeAttempt = async (id: string) => {
    setAttempts(current => current.filter(a => a.id !== id));
    await persist(uid => deleteUnassistedAttempt(uid, id));
  };

  const busy = isLoading || sessionLoading;

  return (
    <div className="space-y-4">
      <div className="card-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {courses.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSelectedCourseId(c.id);
                  setUnitFilter("");
                }}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  c.id === selectedCourseId
                    ? "border-[#6b87ae] bg-[#6b87ae]/10 text-[#25313c]"
                    : "border-[#ddd4c6] text-[#6f685f] hover:bg-[#f0ebe2]"
                }`}
              >
                {c.course_name}
                {c.professor ? (
                  <span className="text-[#8c8478]"> · {c.professor}</span>
                ) : null}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowCourseForm(v => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#ddd4c6] px-3 py-1 text-xs text-[#6f685f] hover:bg-[#f0ebe2]"
              disabled={busy}
            >
              <Plus size={12} /> Course
            </button>
          </div>
          <SyncBadge status={syncStatus} />
        </div>

        {showCourseForm || (!busy && courses.length === 0) ? (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className={label}>Course</label>
              <input
                className="input-dark w-full"
                placeholder="CHEM 241"
                value={courseForm.courseName}
                onChange={e =>
                  setCourseForm(p => ({ ...p, courseName: e.target.value }))
                }
              />
            </div>
            <div>
              <label className={label}>Professor</label>
              <input
                className="input-dark w-full"
                placeholder="Dr. Rivera"
                value={courseForm.professor}
                onChange={e =>
                  setCourseForm(p => ({ ...p, professor: e.target.value }))
                }
              />
            </div>
            <div>
              <label className={label}>Term</label>
              <input
                className="input-dark w-full"
                placeholder="Spring 2027"
                value={courseForm.term}
                onChange={e =>
                  setCourseForm(p => ({ ...p, term: e.target.value }))
                }
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
                onClick={addCourse}
                disabled={!courseForm.courseName.trim()}
              >
                <Plus size={14} /> Add course
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="mt-3 rounded border border-[#c97a73]/30 bg-[#c97a73]/10 px-3 py-2 text-xs text-[#c97a73]">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mt-3 rounded border border-[#ddd4c6] bg-[#fdfaf4] px-3 py-2 text-xs text-[#6f685f]">
            {notice}
          </div>
        ) : null}
      </div>

      {busy ? (
        <div className="flex items-center gap-2 text-xs text-[#6f685f]">
          <Loader2 size={14} className="animate-spin" /> Loading study material…
        </div>
      ) : !course ? (
        <EmptyStateCard
          missing="No courses in the pipeline yet."
          nextAction="Add a course and its professor to start."
          why="Every study doc is built for one professor, so the pipeline starts with the course."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-[#6f685f]">
              Unit
            </span>
            <select
              className="input-dark w-auto max-w-xs"
              value={unitFilter}
              onChange={e => setUnitFilter(e.target.value)}
            >
              <option value="">Whole course</option>
              {units.map(u => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1">
              {status.steps.map(step => (
                <StatusPill
                  key={step.stage}
                  tone={step.done ? "good" : "neutral"}
                >
                  {step.done ? <Check size={10} className="mr-1" /> : null}
                  {step.label}
                </StatusPill>
              ))}
            </div>
          </div>

          <NextActionCard
            label={`Next move · ${course.course_name}${unitFilter ? ` · ${unitFilter}` : ""}`}
            title={status.nextMove}
            tone="calm"
          />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <SourceColumn
              key={`hedy-${course.id}-${unitFilter}`}
              step="01"
              title="Hedy"
              hint="What the professor said: lectures, explanations, examples, what they stressed. Paste from Hedy."
              stage="hedy"
              kinds={HEDY_KINDS}
              units={units}
              defaultUnit={unitFilter}
              sources={scopedSources.filter(s => s.stage === "hedy")}
              onAdd={form => addSource("hedy", form)}
              onRemove={removeSource}
            />
            <SourceColumn
              key={`canvas-${course.id}-${unitFilter}`}
              step="02"
              title="Canvas"
              hint="What the course assigns and tests: slides, assignments, quizzes, guides, practice, exam objectives."
              stage="canvas"
              kinds={CANVAS_KINDS}
              units={units}
              defaultUnit={unitFilter}
              sources={scopedSources.filter(s => s.stage === "canvas")}
              onAdd={form => addSource("canvas", form)}
              onRemove={removeSource}
            />
            <SynthesisColumn
              course={course}
              unit={unitFilter}
              sources={scopedSources}
              attempts={courseAttempts}
              docs={inUnit(courseDocs)}
              onSave={saveDoc}
              onRemove={removeDoc}
            />
          </div>

          <UnassistedSection
            key={`unassisted-${course.id}-${unitFilter}`}
            units={units}
            defaultUnit={unitFilter}
            attempts={inUnit(courseAttempts)}
            onRecord={recordAttempt}
            onRemove={removeAttempt}
          />
        </>
      )}
    </div>
  );
}

function Column({
  step,
  title,
  hint,
  children,
}: {
  step: string;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="card-surface flex flex-col p-4">
      <div className="flex items-baseline gap-2">
        <span className="font-mono-data text-xs text-[#8c8478]">{step}</span>
        <h3 className="text-sm font-semibold text-[#25313c]">{title}</h3>
      </div>
      <p className="mb-3 mt-1 text-xs text-[#6f685f]">{hint}</p>
      {children}
    </div>
  );
}

function SourceColumn({
  step,
  title,
  hint,
  stage,
  kinds,
  units,
  defaultUnit,
  sources,
  onAdd,
  onRemove,
}: {
  step: string;
  title: string;
  hint: string;
  stage: StudyStage;
  kinds: { value: string; label: string }[];
  units: string[];
  defaultUnit: string;
  sources: StudySourceRow[];
  onAdd: (form: SourceForm) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [form, setForm] = useState<SourceForm>(() => ({
    ...emptySourceForm(kinds[0].value),
    unit: defaultUnit,
  }));
  const [open, setOpen] = useState<string | null>(null);
  const listId = `study-units-${stage}`;

  const submit = async () => {
    if (await onAdd(form))
      setForm({ ...emptySourceForm(form.kind), unit: form.unit });
  };

  return (
    <Column step={step} title={title} hint={hint}>
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <select
            className="input-dark w-full"
            value={form.kind}
            onChange={e => setForm(p => ({ ...p, kind: e.target.value }))}
          >
            {kinds.map(k => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          <input
            className="input-dark w-full"
            placeholder="Unit or exam"
            list={listId}
            value={form.unit}
            onChange={e => setForm(p => ({ ...p, unit: e.target.value }))}
          />
          <datalist id={listId}>
            {units.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
        <input
          className="input-dark w-full"
          placeholder={
            stage === "hedy"
              ? "Lecture 7: enzyme kinetics"
              : "Exam 2 study guide"
          }
          value={form.title}
          onChange={e => setForm(p => ({ ...p, title: e.target.value }))}
        />
        <textarea
          className="input-dark h-24 w-full resize-y"
          placeholder={
            stage === "hedy"
              ? "Paste the Hedy summary, the explanation, the example, or exactly what they stressed"
              : "Paste the objectives, questions, or slide text"
          }
          value={form.content}
          onChange={e => setForm(p => ({ ...p, content: e.target.value }))}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            className="input-dark w-full"
            value={form.date}
            onChange={e => setForm(p => ({ ...p, date: e.target.value }))}
          />
          <input
            className="input-dark w-full"
            placeholder="Link (optional)"
            value={form.link}
            onChange={e => setForm(p => ({ ...p, link: e.target.value }))}
          />
        </div>
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
          onClick={submit}
          disabled={!form.title.trim()}
        >
          <Plus size={14} /> Add to {title}
        </button>
      </div>

      <div className="mt-4 space-y-1">
        {sources.length === 0 ? (
          <p className="text-xs text-[#8c8478]">Nothing from {title} yet.</p>
        ) : (
          sources.map(source => (
            <div
              key={source.id}
              className="rounded-md border border-[#e3d8c9] px-2 py-2"
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="mt-0.5 text-[#8c8478]"
                  onClick={() =>
                    setOpen(v => (v === source.id ? null : source.id))
                  }
                  aria-label="Toggle details"
                >
                  {open === source.id ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-[#25313c]">
                    {source.title}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <StatusPill
                      tone={
                        source.kind === "verbal_emphasis" ||
                        source.kind === "exam_objectives"
                          ? "warning"
                          : "info"
                      }
                    >
                      {studyKindLabel(source.kind)}
                    </StatusPill>
                    {source.unit ? (
                      <span className="text-[10px] text-[#6f685f]">
                        {source.unit}
                      </span>
                    ) : null}
                    {source.source_date ? (
                      <span className="text-[10px] text-[#8c8478]">
                        {source.source_date}
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="text-[#8c8478] hover:text-[#c97a73]"
                  onClick={() => onRemove(source.id)}
                  aria-label="Remove"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {open === source.id ? (
                <div className="mt-2 whitespace-pre-wrap pl-6 text-xs text-[#6f685f]">
                  {source.content || "No text saved."}
                  {source.link ? (
                    <div className="mt-1">
                      <a
                        className="text-[#6b87ae] underline"
                        href={source.link}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open source
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Column>
  );
}

function SynthesisColumn({
  course,
  unit,
  sources,
  attempts,
  docs,
  onSave,
  onRemove,
}: {
  course: StudyCourseRow;
  unit: string;
  sources: StudySourceRow[];
  attempts: UnassistedAttemptRow[];
  docs: StudyDocRow[];
  onSave: (title: string, body: string) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const hedyCount = sources.filter(s => s.stage === "hedy").length;
  const canvasCount = sources.length - hedyCount;
  const prompt = useMemo(
    () =>
      buildStudyDocPrompt({ course, sources, unit: unit || null, attempts }),
    [course, sources, unit, attempts]
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const save = async () => {
    const fallbackTitle = `${course.course_name}${unit ? ` · ${unit}` : ""} study doc`;
    if (await onSave(title.trim() || fallbackTitle, body)) {
      setTitle("");
      setBody("");
    }
  };

  return (
    <Column
      step="03"
      title="Study doc"
      hint={`One doc for ${course.professor || "this professor"}, built from Hedy and Canvas. Copy the prompt into your AI, then paste the result back here.`}
    >
      <div className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs text-[#6f685f]">
        Using {hedyCount} from Hedy and {canvasCount} from Canvas
        {unit ? ` in ${unit}` : ""}.
      </div>
      <button
        type="button"
        onClick={copy}
        disabled={sources.length === 0}
        className="btn-secondary mt-2 inline-flex items-center gap-2 disabled:opacity-50"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied ? "Copied" : "Copy synthesis prompt"}
      </button>
      <details className="mt-2 text-xs text-[#6f685f]">
        <summary className="cursor-pointer">Preview prompt</summary>
        <pre className="font-mono-data mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-[#f0ebe2] p-2">
          {prompt}
        </pre>
      </details>

      <div className="mt-3 space-y-2">
        <input
          className="input-dark w-full"
          placeholder="Doc title (optional)"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        <textarea
          className="input-dark h-28 w-full resize-y"
          placeholder="Paste the synthesized study doc here"
          value={body}
          onChange={e => setBody(e.target.value)}
        />
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
          onClick={save}
          disabled={!body.trim()}
        >
          <Plus size={14} /> Save study doc
        </button>
      </div>

      <div className="mt-4 space-y-1">
        {docs.length === 0 ? (
          <p className="text-xs text-[#8c8478]">No study doc saved yet.</p>
        ) : (
          docs.map(doc => (
            <div
              key={doc.id}
              className="rounded-md border border-[#e3d8c9] px-2 py-2"
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="mt-0.5 text-[#8c8478]"
                  onClick={() => setOpen(v => (v === doc.id ? null : doc.id))}
                  aria-label="Toggle doc"
                >
                  {open === doc.id ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-[#25313c]">
                    {doc.title}
                  </div>
                  <div className="text-[10px] text-[#8c8478]">
                    {doc.unit ? `${doc.unit} · ` : ""}
                    built from {doc.source_ids.length} sources
                    {doc.synthesized_at
                      ? ` · ${doc.synthesized_at.slice(0, 10)}`
                      : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className="text-[#8c8478] hover:text-[#c97a73]"
                  onClick={() => onRemove(doc.id)}
                  aria-label="Remove"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {open === doc.id ? (
                <div className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap pl-6 text-xs text-[#25313c]">
                  {doc.body}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Column>
  );
}

function UnassistedSection({
  units,
  defaultUnit,
  attempts,
  onRecord,
  onRemove,
}: {
  units: string[];
  defaultUnit: string;
  attempts: UnassistedAttemptRow[];
  onRecord: (form: AttemptForm) => Promise<string | null>;
  onRemove: (id: string) => void;
}) {
  const [form, setForm] = useState<AttemptForm>(() => ({
    ...emptyAttemptForm(),
    unit: defaultUnit,
  }));
  const [problem, setProblem] = useState<string | null>(null);
  const summaries = useMemo(() => summarizeUnassisted(attempts), [attempts]);

  const submit = async () => {
    const result = await onRecord(form);
    setProblem(result);
    if (!result) setForm({ ...emptyAttemptForm(), unit: form.unit });
  };

  return (
    <div className="card-surface p-4">
      <h3 className="text-sm font-semibold text-[#25313c]">Without AI</h3>
      <p className="mb-3 mt-1 text-xs text-[#6f685f]">
        Close the doc, the AI and the solutions. Work the problems. Record what
        you got on your own and where it broke down. This is the real measure of
        progress.
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <div className="col-span-2 md:col-span-1">
          <label className={label}>Unit</label>
          <input
            className="input-dark w-full"
            list="study-units-unassisted"
            value={form.unit}
            onChange={e => setForm(p => ({ ...p, unit: e.target.value }))}
          />
          <datalist id="study-units-unassisted">
            {units.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
        <div className="col-span-2">
          <label className={label}>What you worked</label>
          <input
            className="input-dark w-full"
            placeholder="Canvas practice set 4, problems 1-10"
            value={form.material}
            onChange={e => setForm(p => ({ ...p, material: e.target.value }))}
          />
        </div>
        <div>
          <label className={label}>Attempted</label>
          <input
            type="number"
            min={1}
            className="input-dark w-full"
            value={form.itemsAttempted}
            onChange={e =>
              setForm(p => ({ ...p, itemsAttempted: e.target.value }))
            }
          />
        </div>
        <div>
          <label className={label}>Right on my own</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            value={form.itemsCorrect}
            onChange={e =>
              setForm(p => ({ ...p, itemsCorrect: e.target.value }))
            }
          />
        </div>
        <div>
          <label className={label}>Minutes</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            value={form.minutes}
            onChange={e => setForm(p => ({ ...p, minutes: e.target.value }))}
          />
        </div>
        <div className="col-span-2 md:col-span-4">
          <label className={label}>Where it broke down</label>
          <input
            className="input-dark w-full"
            placeholder="Couldn't set up the rate law without seeing the example"
            value={form.brokeDown}
            onChange={e => setForm(p => ({ ...p, brokeDown: e.target.value }))}
          />
        </div>
        <div>
          <label className={label}>Date</label>
          <input
            type="date"
            className="input-dark w-full"
            value={form.attemptedOn}
            onChange={e =>
              setForm(p => ({ ...p, attemptedOn: e.target.value }))
            }
          />
        </div>
        <div className="col-span-2 flex items-end md:col-span-1">
          <label className="flex items-center gap-2 text-xs text-[#25313c]">
            <input
              type="checkbox"
              checked={form.noAiConfirmed}
              onChange={e =>
                setForm(p => ({ ...p, noAiConfirmed: e.target.checked }))
              }
            />
            No AI, notes or solutions
          </label>
        </div>
      </div>
      <button
        type="button"
        className="btn-primary mt-3 inline-flex items-center gap-2"
        onClick={submit}
      >
        <Plus size={14} /> Record result
      </button>
      {problem ? (
        <p className="mt-2 text-xs text-[#c97a73]">{problem}</p>
      ) : null}

      {summaries.length > 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {summaries.map(summary => (
            <div
              key={summary.unit}
              className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs"
            >
              <div className="font-medium text-[#25313c]">{summary.unit}</div>
              <div className="text-[#25313c]">
                {describeAttempt(summary.latest)}
              </div>
              <div className="text-[#6f685f]">{summary.change}</div>
              {summary.latest.broke_down ? (
                <div className="mt-1 text-[#6f685f]">
                  Broke down: {summary.latest.broke_down}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-4 space-y-1">
        {attempts.length === 0 ? (
          <p className="text-xs text-[#8c8478]">
            No unassisted practice recorded yet.
          </p>
        ) : (
          attempts.map(attempt => (
            <div
              key={attempt.id}
              className="flex items-start gap-3 border-b border-[#e3d8c9] px-1 py-2 text-xs"
            >
              <span className="w-20 flex-shrink-0 text-[#8c8478]">
                {attempt.attempted_on}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[#25313c]">
                  {describeAttempt(attempt)}
                  {attempt.minutes ? ` in ${attempt.minutes} min` : ""}
                  {attempt.unit ? ` · ${attempt.unit}` : ""}
                </div>
                {attempt.material ? (
                  <div className="text-[#6f685f]">{attempt.material}</div>
                ) : null}
                {attempt.broke_down ? (
                  <div className="text-[#6f685f]">
                    Broke down: {attempt.broke_down}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="text-[#8c8478] hover:text-[#c97a73]"
                onClick={() => onRemove(attempt.id)}
                aria-label="Remove"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
