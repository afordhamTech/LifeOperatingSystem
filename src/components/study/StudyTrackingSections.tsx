// Screens for tracking the studying itself: AI study sessions, topic mastery
// with delayed retests, and exams. Questions and problems are not stored here;
// they live in the AI study conversations.
import { useMemo, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Plus,
  Trash2,
} from "lucide-react";
import { StatusPill } from "@/components/ui-kit";
import { toDateKey } from "@/lib/date-helpers";
import {
  DOC_VERSIONS,
  ERROR_TYPES,
  MASTERY_LEVELS,
  STUDY_MODES,
  buildStudySessionPrompt,
  describeSessionResult,
  errorPatterns,
  errorTypeLabel,
  examCountdown,
  latestContinuation,
  masteryDistribution,
  sortSessions,
  studyModeLabel,
  studyPriorities,
  upcomingRetests,
  validateLevelChange,
  type DocVersion,
  type ErrorType,
  type MasteryLevel,
  type StudyExamRow,
  type StudyMode,
  type StudySessionRow,
  type StudyTopicEventRow,
  type StudyTopicRow,
} from "@/lib/study-tracking";
import type { StudyCourseRow } from "@/lib/study-pipeline";

const label = "text-[10px] uppercase tracking-wider text-[#6f685f] block mb-1";

export function Card({
  title,
  hint,
  children,
  aside,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="card-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#25313c]">{title}</h3>
        {aside}
      </div>
      {hint ? (
        <p className="mb-3 mt-1 text-xs text-[#6f685f]">{hint}</p>
      ) : (
        <div className="mb-3" />
      )}
      {children}
    </div>
  );
}

function CopyButton({
  text,
  label: buttonLabel,
}: {
  text: string;
  label: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary inline-flex items-center gap-2"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? "Copied" : buttonLabel}
    </button>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="text-[#8c8478] hover:text-[#c97a73]"
      onClick={onClick}
      aria-label="Remove"
    >
      <Trash2 size={14} />
    </button>
  );
}

function ExamSelect({
  exams,
  value,
  onChange,
}: {
  exams: StudyExamRow[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      className="input-dark w-full"
      value={value}
      onChange={e => onChange(e.target.value)}
    >
      <option value="">No specific exam</option>
      {exams.map(exam => (
        <option key={exam.id} value={exam.id}>
          {exam.title}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Today: what to study next and the prompt that opens the next AI session

export function NextSessionSection({
  course,
  exams,
  topics,
  sessions,
  today,
}: {
  course: StudyCourseRow;
  exams: StudyExamRow[];
  topics: StudyTopicRow[];
  sessions: StudySessionRow[];
  today: string;
}) {
  const upcoming = exams.filter(e => e.status === "upcoming");
  const [mode, setMode] = useState<StudyMode>(
    sessions.length ? "professor_practice" : "diagnostic"
  );
  const [examId, setExamId] = useState(upcoming[0]?.id ?? "");
  const [docVersion, setDocVersion] = useState<DocVersion | "">("");
  const exam = exams.find(e => e.id === examId) ?? null;
  const priorities = useMemo(
    () =>
      studyPriorities(
        examId
          ? topics.filter(t => !t.exam_id || t.exam_id === examId)
          : topics,
        today
      ),
    [topics, examId, today]
  );
  const patterns = useMemo(() => errorPatterns(sessions), [sessions]);
  const continuation = latestContinuation(sessions, examId || null);
  const prompt = buildStudySessionPrompt({
    courseName: course.course_name,
    professor: course.professor,
    mode,
    exam,
    docVersion: docVersion || null,
    continuation: continuation?.continuation_record ?? null,
    priorities,
    patterns,
  });
  const modeMeta = STUDY_MODES.find(m => m.value === mode);

  return (
    <Card
      title="Next AI study session"
      hint="Pick the mode and copy the prompt into a new AI conversation with your study doc attached. It already includes your last continuation record, what's due and your recurring errors."
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div>
          <label className={label}>Mode</label>
          <select
            className="input-dark w-full"
            value={mode}
            onChange={e => setMode(e.target.value as StudyMode)}
          >
            {STUDY_MODES.map(m => (
              <option key={m.value} value={m.value}>
                {m.label}: {m.objective.toLowerCase()}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Exam</label>
          <ExamSelect exams={exams} value={examId} onChange={setExamId} />
        </div>
        <div>
          <label className={label}>Study doc version</label>
          <select
            className="input-dark w-full"
            value={docVersion}
            onChange={e => setDocVersion(e.target.value as DocVersion | "")}
          >
            <option value="">Not specified</option>
            {DOC_VERSIONS.map(v => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {mode === "exam_simulation" ? (
        <p className="mt-2 text-xs text-[#c39a4e]">
          Exam simulation means no help at all. Any assistance invalidates the
          result.
        </p>
      ) : modeMeta ? (
        <p className="mt-2 text-xs text-[#6f685f]">{modeMeta.behavior}</p>
      ) : null}

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs">
          <div className="mb-1 font-medium text-[#25313c]">Study next</div>
          {priorities.length === 0 ? (
            <div className="text-[#6f685f]">
              {topics.length
                ? "Nothing due. Every topic is independent or better and no retest is due."
                : "Add topics to see what to study next."}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {priorities.slice(0, 6).map(p => (
                <li key={p.topic.id} className="text-[#25313c]">
                  {p.topic.name}{" "}
                  <span className="text-[#6f685f]">· {p.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs">
          <div className="mb-1 font-medium text-[#25313c]">Carried forward</div>
          {continuation ? (
            <div className="text-[#6f685f]">
              Continuation record from {continuation.session_date} (
              {studyModeLabel(continuation.mode)}).
            </div>
          ) : (
            <div className="text-[#6f685f]">
              No continuation record yet. The prompt starts with a diagnosis.
            </div>
          )}
          {patterns.filter(p => p.sessions >= 2).length ? (
            <div className="mt-1 text-[#6f685f]">
              Recurring:{" "}
              {patterns
                .filter(p => p.sessions >= 2)
                .slice(0, 3)
                .map(p => `${p.label} (${p.sessions})`)
                .join(", ")}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CopyButton text={prompt} label="Copy session prompt" />
      </div>
      <details className="mt-2 text-xs text-[#6f685f]">
        <summary className="cursor-pointer">Preview prompt</summary>
        <pre className="font-mono-data mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded bg-[#f0ebe2] p-2">
          {prompt}
        </pre>
      </details>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Study sessions

export type SessionForm = {
  sessionDate: string;
  examId: string;
  mode: StudyMode;
  minutes: string;
  aiUsed: boolean;
  docVersion: DocVersion | "";
  solvedIndependently: string;
  solvedWithHints: string;
  neededExplanation: string;
  errorTypes: ErrorType[];
  continuationRecord: string;
};

const emptySessionForm = (examId: string): SessionForm => ({
  sessionDate: toDateKey(new Date()),
  examId,
  mode: "professor_practice",
  minutes: "",
  aiUsed: true,
  docVersion: "",
  solvedIndependently: "",
  solvedWithHints: "",
  neededExplanation: "",
  errorTypes: [],
  continuationRecord: "",
});

export function SessionsSection({
  exams,
  sessions,
  onLog,
  onRemove,
}: {
  exams: StudyExamRow[];
  sessions: StudySessionRow[];
  onLog: (form: SessionForm) => Promise<string | null>;
  onRemove: (id: string) => void;
}) {
  const defaultExam = exams.find(e => e.status === "upcoming")?.id ?? "";
  const [form, setForm] = useState<SessionForm>(() =>
    emptySessionForm(defaultExam)
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const ordered = useMemo(() => sortSessions(sessions), [sessions]);
  const patterns = useMemo(() => errorPatterns(sessions), [sessions]);
  const examTitle = (id: string | null) => exams.find(e => e.id === id)?.title;

  const toggleError = (type: ErrorType) =>
    setForm(p => ({
      ...p,
      errorTypes: p.errorTypes.includes(type)
        ? p.errorTypes.filter(t => t !== type)
        : [...p.errorTypes, type],
    }));

  const submit = async () => {
    const result = await onLog(form);
    setProblem(result);
    if (!result) setForm(emptySessionForm(form.examId));
  };

  const num = (key: keyof SessionForm) => ({
    value: form[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm(p => ({ ...p, [key]: e.target.value })),
  });

  return (
    <Card
      title="Log a study session"
      hint="After each AI session, log how it went and paste the continuation record it ended with. The problems stay in the AI conversation."
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <label className={label}>Date</label>
          <input
            type="date"
            className="input-dark w-full"
            value={form.sessionDate}
            onChange={e =>
              setForm(p => ({ ...p, sessionDate: e.target.value }))
            }
          />
        </div>
        <div>
          <label className={label}>Mode</label>
          <select
            className="input-dark w-full"
            value={form.mode}
            onChange={e =>
              setForm(p => ({ ...p, mode: e.target.value as StudyMode }))
            }
          >
            {STUDY_MODES.map(m => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Exam</label>
          <ExamSelect
            exams={exams}
            value={form.examId}
            onChange={v => setForm(p => ({ ...p, examId: v }))}
          />
        </div>
        <div>
          <label className={label}>Minutes</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            {...num("minutes")}
          />
        </div>
        <div>
          <label className={label}>Solved on my own</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            {...num("solvedIndependently")}
          />
        </div>
        <div>
          <label className={label}>Solved with hints</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            {...num("solvedWithHints")}
          />
        </div>
        <div>
          <label className={label}>Needed full explanation</label>
          <input
            type="number"
            min={0}
            className="input-dark w-full"
            {...num("neededExplanation")}
          />
        </div>
        <div>
          <label className={label}>Doc version</label>
          <select
            className="input-dark w-full"
            value={form.docVersion}
            onChange={e =>
              setForm(p => ({
                ...p,
                docVersion: e.target.value as DocVersion | "",
              }))
            }
          >
            <option value="">Not specified</option>
            {DOC_VERSIONS.map(v => (
              <option key={v.value} value={v.value}>
                {v.value.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3">
        <label className={label}>Errors that came up</label>
        <div className="flex flex-wrap gap-1">
          {ERROR_TYPES.map(e => {
            const on = form.errorTypes.includes(e.value);
            return (
              <button
                key={e.value}
                type="button"
                title={e.meaning}
                onClick={() => toggleError(e.value)}
                className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                  on
                    ? "border-[#c97a73] bg-[#c97a73]/10 text-[#25313c]"
                    : "border-[#ddd4c6] text-[#6f685f] hover:bg-[#f0ebe2]"
                }`}
              >
                {e.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3">
        <label className={label}>Continuation record</label>
        <textarea
          className="input-dark h-28 w-full resize-y"
          placeholder="Paste the continuation record the AI gave you at the end of the session"
          value={form.continuationRecord}
          onChange={e =>
            setForm(p => ({ ...p, continuationRecord: e.target.value }))
          }
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-[#25313c]">
          <input
            type="checkbox"
            checked={!form.aiUsed}
            onChange={e => setForm(p => ({ ...p, aiUsed: !e.target.checked }))}
          />
          Studied without AI this time
        </label>
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2"
          onClick={submit}
        >
          <Plus size={14} /> Log session
        </button>
      </div>
      {problem ? (
        <p className="mt-2 text-xs text-[#c97a73]">{problem}</p>
      ) : null}

      {patterns.length ? (
        <div className="mt-4">
          <div className={label}>Error patterns across sessions</div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {patterns.slice(0, 6).map(p => (
              <div
                key={p.type}
                className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs"
              >
                <div className="font-medium text-[#25313c]">
                  {p.label}{" "}
                  <span className="font-normal text-[#6f685f]">
                    · {p.sessions} session{p.sessions === 1 ? "" : "s"}, last{" "}
                    {p.lastSeen}
                  </span>
                </div>
                <div className="text-[#6f685f]">Fix: {p.fix}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 space-y-1">
        {ordered.length === 0 ? (
          <p className="text-xs text-[#8c8478]">
            No study sessions logged yet.
          </p>
        ) : (
          ordered.map(s => (
            <div
              key={s.id}
              className="rounded-md border border-[#e3d8c9] px-2 py-2 text-xs"
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="mt-0.5 text-[#8c8478]"
                  onClick={() => setOpen(v => (v === s.id ? null : s.id))}
                  aria-label="Toggle details"
                >
                  {open === s.id ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1 text-[#25313c]">
                    <span className="text-[#8c8478]">{s.session_date}</span>
                    <StatusPill
                      tone={s.mode === "exam_simulation" ? "warning" : "info"}
                    >
                      {studyModeLabel(s.mode)}
                    </StatusPill>
                    {!s.ai_used ? (
                      <StatusPill tone="good">No AI</StatusPill>
                    ) : null}
                    {s.doc_version ? (
                      <StatusPill>{s.doc_version.toUpperCase()}</StatusPill>
                    ) : null}
                    {examTitle(s.exam_id) ? (
                      <span className="text-[#6f685f]">
                        {examTitle(s.exam_id)}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-[#25313c]">
                    {describeSessionResult(s)}
                    {s.minutes ? ` · ${s.minutes} min` : ""}
                  </div>
                  {s.error_types.length ? (
                    <div className="text-[#6f685f]">
                      Errors: {s.error_types.map(errorTypeLabel).join(", ")}
                    </div>
                  ) : null}
                </div>
                <RemoveButton onClick={() => onRemove(s.id)} />
              </div>
              {open === s.id ? (
                <div className="mt-2 whitespace-pre-wrap pl-6 text-[#6f685f]">
                  {s.continuation_record?.trim() ||
                    "No continuation record saved."}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Topics: mastery level, history and delayed retests

export type TopicForm = {
  name: string;
  unit: string;
  examId: string;
  emphasized: boolean;
  prerequisite: boolean;
};

export type LevelChange = {
  topic: StudyTopicRow;
  toLevel: MasteryLevel;
  onDate: string;
  errorType: ErrorType | null;
  note: string;
};

export function TopicsSection({
  exams,
  topics,
  events,
  units,
  today,
  onAdd,
  onChangeLevel,
  onRemove,
}: {
  exams: StudyExamRow[];
  topics: StudyTopicRow[];
  events: StudyTopicEventRow[];
  units: string[];
  today: string;
  onAdd: (form: TopicForm) => Promise<boolean>;
  onChangeLevel: (change: LevelChange) => Promise<string | null>;
  onRemove: (id: string) => void;
}) {
  const [form, setForm] = useState<TopicForm>({
    name: "",
    unit: "",
    examId: exams.find(e => e.status === "upcoming")?.id ?? "",
    emphasized: false,
    prerequisite: false,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const distribution = masteryDistribution(topics);
  const due = topics.filter(t => t.retest_on && t.retest_on <= today);
  const upcoming = upcomingRetests(topics, today).slice(0, 5);

  const submit = async () => {
    if (await onAdd(form))
      setForm(p => ({
        ...p,
        name: "",
        emphasized: false,
        prerequisite: false,
      }));
  };

  return (
    <Card
      title="Topics and mastery"
      hint="Track each topic on the 0–6 progression. It's a way to organize, not a score. Once a topic is independent, Life OS schedules a delayed retest, and retained only counts after a gap."
    >
      <div className="mb-3 flex flex-wrap gap-1">
        {distribution.map(m => (
          <StatusPill
            key={m.level}
            tone={m.count ? (m.level >= 4 ? "good" : "info") : "neutral"}
          >
            {m.level} {m.label}: {m.count}
          </StatusPill>
        ))}
      </div>

      {due.length || upcoming.length ? (
        <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-2">
          <div className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs">
            <div className="font-medium text-[#25313c]">Retest due</div>
            {due.length ? (
              due.map(t => (
                <div key={t.id} className="text-[#25313c]">
                  {t.name}{" "}
                  <span className="text-[#6f685f]">· since {t.retest_on}</span>
                </div>
              ))
            ) : (
              <div className="text-[#6f685f]">Nothing due today.</div>
            )}
          </div>
          <div className="rounded-md bg-[#f0ebe2] px-3 py-2 text-xs">
            <div className="font-medium text-[#25313c]">Coming up</div>
            {upcoming.length ? (
              upcoming.map(t => (
                <div key={t.id} className="text-[#25313c]">
                  {t.name}{" "}
                  <span className="text-[#6f685f]">· {t.retest_on}</span>
                </div>
              ))
            ) : (
              <div className="text-[#6f685f]">No retests scheduled.</div>
            )}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="col-span-2">
          <label className={label}>Topic</label>
          <input
            className="input-dark w-full"
            placeholder="Mechanical energy with friction"
            value={form.name}
            onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
          />
        </div>
        <div>
          <label className={label}>Unit</label>
          <input
            className="input-dark w-full"
            list="study-topic-units"
            value={form.unit}
            onChange={e => setForm(p => ({ ...p, unit: e.target.value }))}
          />
          <datalist id="study-topic-units">
            {units.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
        <div className="col-span-2">
          <label className={label}>Exam</label>
          <ExamSelect
            exams={exams}
            value={form.examId}
            onChange={v => setForm(p => ({ ...p, examId: v }))}
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-[#25313c]">
          <input
            type="checkbox"
            checked={form.emphasized}
            onChange={e =>
              setForm(p => ({ ...p, emphasized: e.target.checked }))
            }
          />
          Professor emphasized
        </label>
        <label className="flex items-center gap-2 text-xs text-[#25313c]">
          <input
            type="checkbox"
            checked={form.prerequisite}
            onChange={e =>
              setForm(p => ({ ...p, prerequisite: e.target.checked }))
            }
          />
          Prerequisite for other topics
        </label>
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
          onClick={submit}
          disabled={!form.name.trim()}
        >
          <Plus size={14} /> Add topic
        </button>
      </div>

      <div className="mt-4 space-y-1">
        {topics.length === 0 ? (
          <p className="text-xs text-[#8c8478]">
            No topics yet. Add the concepts this exam tests.
          </p>
        ) : (
          topics.map(t => (
            <TopicRow
              key={t.id}
              topic={t}
              events={events.filter(e => e.topic_id === t.id)}
              examTitle={exams.find(e => e.id === t.exam_id)?.title}
              today={today}
              editing={editing === t.id}
              onEdit={() => setEditing(v => (v === t.id ? null : t.id))}
              onChangeLevel={async change => {
                const result = await onChangeLevel(change);
                if (!result) setEditing(null);
                return result;
              }}
              onRemove={() => onRemove(t.id)}
            />
          ))
        )}
      </div>
    </Card>
  );
}

function TopicRow({
  topic,
  events,
  examTitle,
  today,
  editing,
  onEdit,
  onChangeLevel,
  onRemove,
}: {
  topic: StudyTopicRow;
  events: StudyTopicEventRow[];
  examTitle?: string;
  today: string;
  editing: boolean;
  onEdit: () => void;
  onChangeLevel: (change: LevelChange) => Promise<string | null>;
  onRemove: () => void;
}) {
  const [toLevel, setToLevel] = useState<MasteryLevel>(topic.mastery_level);
  const [onDate, setOnDate] = useState(today);
  const [errorType, setErrorType] = useState<ErrorType | "">("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const level = MASTERY_LEVELS[topic.mastery_level];
  const warning = validateLevelChange(topic, toLevel, onDate);
  const history = [...events].sort((a, b) =>
    b.happened_on.localeCompare(a.happened_on)
  );

  const save = async () => {
    const result = await onChangeLevel({
      topic,
      toLevel,
      onDate,
      errorType: errorType || null,
      note,
    });
    setProblem(result);
  };

  return (
    <div className="rounded-md border border-[#e3d8c9] px-2 py-2 text-xs">
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="mt-0.5 text-[#8c8478]"
          onClick={onEdit}
          aria-label="Update level"
        >
          {editing ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-sm text-[#25313c]">{topic.name}</span>
            <StatusPill
              tone={
                topic.mastery_level >= 4
                  ? "good"
                  : topic.mastery_level >= 2
                    ? "info"
                    : "neutral"
              }
            >
              {topic.mastery_level} {level.label}
            </StatusPill>
            {topic.emphasized ? (
              <StatusPill tone="warning">Emphasized</StatusPill>
            ) : null}
            {topic.prerequisite ? (
              <StatusPill tone="warning">Prerequisite</StatusPill>
            ) : null}
          </div>
          <div className="mt-0.5 text-[#6f685f]">
            {[
              topic.unit,
              examTitle,
              topic.retest_on
                ? topic.retest_on <= today
                  ? `retest due since ${topic.retest_on}`
                  : `retest ${topic.retest_on}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || level.meaning}
          </div>
        </div>
        <RemoveButton onClick={onRemove} />
      </div>
      {editing ? (
        <div className="mt-2 space-y-2 pl-6">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <select
              className="input-dark w-full"
              value={toLevel}
              onChange={e => setToLevel(Number(e.target.value) as MasteryLevel)}
            >
              {MASTERY_LEVELS.map(m => (
                <option key={m.level} value={m.level}>
                  {m.level} {m.label}: {m.meaning.toLowerCase()}
                </option>
              ))}
            </select>
            <input
              type="date"
              className="input-dark w-full"
              value={onDate}
              onChange={e => setOnDate(e.target.value)}
            />
            <select
              className="input-dark w-full"
              value={errorType}
              onChange={e => setErrorType(e.target.value as ErrorType | "")}
            >
              <option value="">No error to note</option>
              {ERROR_TYPES.map(e => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </select>
            <input
              className="input-dark w-full"
              placeholder="What showed it (optional)"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </div>
          {warning ? <p className="text-[#c39a4e]">{warning}</p> : null}
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
            onClick={save}
            disabled={
              Boolean(warning) ||
              (toLevel === topic.mastery_level && !errorType && !note.trim())
            }
          >
            <Check size={14} /> Record evidence
          </button>
          {problem ? <p className="text-[#c97a73]">{problem}</p> : null}
          {history.length ? (
            <div className="space-y-0.5 text-[#6f685f]">
              {history.slice(0, 8).map(ev => (
                <div key={ev.id}>
                  {ev.happened_on}:{" "}
                  {ev.from_level !== null && ev.from_level !== ev.to_level
                    ? `${MASTERY_LEVELS[ev.from_level].label} → ${MASTERY_LEVELS[ev.to_level].label}`
                    : MASTERY_LEVELS[ev.to_level].label}
                  {ev.error_type ? ` · ${errorTypeLabel(ev.error_type)}` : ""}
                  {ev.note ? ` · ${ev.note}` : ""}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Exams

export type ExamForm = {
  title: string;
  examDate: string;
  format: string;
  scopeConfirmed: string;
  scopeExcluded: string;
  scopeUnknown: string;
  permittedResources: string;
};

const emptyExamForm = (): ExamForm => ({
  title: "",
  examDate: "",
  format: "",
  scopeConfirmed: "",
  scopeExcluded: "",
  scopeUnknown: "",
  permittedResources: "",
});

export function ExamsSection({
  exams,
  sessions,
  topics,
  today,
  onAdd,
  onUpdate,
  onRemove,
}: {
  exams: StudyExamRow[];
  sessions: StudySessionRow[];
  topics: StudyTopicRow[];
  today: string;
  onAdd: (form: ExamForm) => Promise<boolean>;
  onUpdate: (exam: StudyExamRow, changes: Partial<StudyExamRow>) => void;
  onRemove: (id: string) => void;
}) {
  const [form, setForm] = useState<ExamForm>(emptyExamForm);
  const [open, setOpen] = useState<string | null>(null);
  const [debrief, setDebrief] = useState("");
  const field = (key: keyof ExamForm) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm(p => ({ ...p, [key]: e.target.value })),
  });

  return (
    <Card
      title="Exams"
      hint="Record what you know about each exam. Keep scope as confirmed, excluded and still unknown, so nothing inferred passes as confirmed."
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2">
          <label className={label}>Exam</label>
          <input
            className="input-dark w-full"
            placeholder="Midterm 2"
            {...field("title")}
          />
        </div>
        <div>
          <label className={label}>Date</label>
          <input
            type="date"
            className="input-dark w-full"
            {...field("examDate")}
          />
        </div>
        <div>
          <label className={label}>Format</label>
          <input
            className="input-dark w-full"
            placeholder="50 min, 25 MC + 3 FR"
            {...field("format")}
          />
        </div>
        <div className="col-span-2">
          <label className={label}>Confirmed scope</label>
          <textarea
            className="input-dark h-16 w-full resize-y"
            placeholder="Ch. 5–7, labs 3–4"
            {...field("scopeConfirmed")}
          />
        </div>
        <div className="col-span-2">
          <label className={label}>Explicitly excluded</label>
          <textarea
            className="input-dark h-16 w-full resize-y"
            placeholder="No Lineweaver-Burk derivations"
            {...field("scopeExcluded")}
          />
        </div>
        <div className="col-span-2">
          <label className={label}>Still unknown</label>
          <textarea
            className="input-dark h-16 w-full resize-y"
            placeholder="Is the lab content on it?"
            {...field("scopeUnknown")}
          />
        </div>
        <div className="col-span-2">
          <label className={label}>Permitted resources</label>
          <textarea
            className="input-dark h-16 w-full resize-y"
            placeholder="Formula sheet provided"
            {...field("permittedResources")}
          />
        </div>
      </div>
      <button
        type="button"
        className="btn-primary mt-3 inline-flex items-center gap-2 disabled:opacity-50"
        disabled={!form.title.trim()}
        onClick={async () => {
          if (await onAdd(form)) setForm(emptyExamForm());
        }}
      >
        <Plus size={14} /> Add exam
      </button>

      <div className="mt-4 space-y-1">
        {exams.length === 0 ? (
          <p className="text-xs text-[#8c8478]">No exams recorded yet.</p>
        ) : (
          exams.map(exam => {
            const examSessions = sessions.filter(s => s.exam_id === exam.id);
            const examTopics = topics.filter(t => t.exam_id === exam.id);
            const independent = examTopics.filter(
              t => t.mastery_level >= 4
            ).length;
            const simulations = examSessions.filter(
              s => s.mode === "exam_simulation"
            ).length;
            return (
              <div
                key={exam.id}
                className="rounded-md border border-[#e3d8c9] px-2 py-2 text-xs"
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    className="mt-0.5 text-[#8c8478]"
                    onClick={() => {
                      setOpen(v => (v === exam.id ? null : exam.id));
                      setDebrief(exam.debrief ?? "");
                    }}
                    aria-label="Toggle exam"
                  >
                    {open === exam.id ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-sm text-[#25313c]">
                        {exam.title}
                      </span>
                      <StatusPill
                        tone={exam.status === "taken" ? "neutral" : "info"}
                      >
                        {examCountdown(exam, today)}
                      </StatusPill>
                    </div>
                    <div className="mt-0.5 text-[#6f685f]">
                      {[exam.exam_date, exam.format]
                        .filter(Boolean)
                        .join(" · ")}
                      {examTopics.length
                        ? ` · ${independent} of ${examTopics.length} topics independent or better`
                        : ""}
                      {` · ${examSessions.length} session${examSessions.length === 1 ? "" : "s"}, ${simulations} simulation${simulations === 1 ? "" : "s"}`}
                    </div>
                  </div>
                  <RemoveButton onClick={() => onRemove(exam.id)} />
                </div>
                {open === exam.id ? (
                  <div className="mt-2 space-y-1 pl-6 text-[#25313c]">
                    <div>
                      <span className="text-[#6f685f]">Confirmed:</span>{" "}
                      {exam.scope_confirmed || "—"}
                    </div>
                    <div>
                      <span className="text-[#6f685f]">Excluded:</span>{" "}
                      {exam.scope_excluded || "—"}
                    </div>
                    <div>
                      <span className="text-[#6f685f]">Unknown:</span>{" "}
                      {exam.scope_unknown || "—"}
                    </div>
                    <div>
                      <span className="text-[#6f685f]">Permitted:</span>{" "}
                      {exam.permitted_resources || "—"}
                    </div>
                    {exam.status === "upcoming" ? (
                      <button
                        type="button"
                        className="btn-secondary mt-1"
                        onClick={() => onUpdate(exam, { status: "taken" })}
                      >
                        Mark taken
                      </button>
                    ) : (
                      <div className="mt-1 space-y-1">
                        <label className={label}>Debrief</label>
                        <textarea
                          className="input-dark h-20 w-full resize-y"
                          placeholder="What the feedback showed, which error types cost points, what to change next time"
                          value={debrief}
                          onChange={e => setDebrief(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() =>
                            onUpdate(exam, { debrief: debrief.trim() || null })
                          }
                        >
                          Save debrief
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}
