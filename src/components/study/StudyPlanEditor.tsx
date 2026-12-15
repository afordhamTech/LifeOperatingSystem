import { useState, useRef } from "react";
import { CalendarDays, FileUp } from "lucide-react";
import {
  buildStudyPlan,
  mergeStudyPlan,
  parseStudyPlan,
  type StudyPlan,
} from "@/lib/study/plan";
import {
  formatPlanDay,
  sameCourse,
  packetOutline,
} from "@/lib/study/plan-library";
import type { StoredPlan } from "@/lib/study/plan-storage";
import type { StudyExamRow } from "@/lib/study-tracking";
import { createLifeeeId } from "@/lib/lifeee-persistence";

export const outline =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50";
export const solid =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-[#215951] px-4 py-2 text-xs font-semibold text-white hover:bg-[#153e39] disabled:opacity-50";
export const field =
  "block w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-sm font-normal text-foreground";
const caption = "min-w-0 space-y-1 text-xs font-semibold";

type Props = {
  course: string;
  today: string;
  entries: StoredPlan[];
  suggestions: string[];
  exams: StudyExamRow[];
  saving: boolean;
  onSave: (plan: StudyPlan, expected: number | null) => Promise<void>;
  onCancel?: () => void;
};
export function StudyPlanEditor({
  course,
  today,
  entries,
  suggestions,
  exams,
  saving,
  onSave,
  onCancel,
}: Props) {
  const [title, setTitle] = useState("");
  const [topics, setTopics] = useState("");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [review, setReview] = useState("7");
  const [days, setDays] = useState([1, 3, 5]);
  const [preview, setPreview] = useState<{
    plan: StudyPlan;
    expected: number | null;
  } | null>(null);
  const [outlineFile, setOutlineFile] =
    useState<ReturnType<typeof packetOutline>>(null);
  const [draftId] = useState(() => createLifeeeId());
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function prepare(file?: File) {
    setError("");
    setReading(true);
    try {
      if (file && file.size > 1024 * 1024)
        throw new Error(
          "Choose a schedule under 1 MB. Leave course documents outside this file."
        );
      const raw: unknown = file ? JSON.parse(await file.text()) : null;
      const packet = packetOutline(raw, course);
      if (packet) {
        setOutlineFile(packet);
        setTopics(prev =>
          [...new Set([...prev.split("\n"), ...packet.topics.keys()])]
            .filter(Boolean)
            .join("\n")
        );
        setTitle(prev => prev || course + " review");
        return;
      }
      const plan = file
        ? parseStudyPlan(raw)
        : buildStudyPlan({
            id: draftId,
            course,
            title,
            start,
            end: end || undefined,
            minutes: Number(minutes),
            topics: topics
              .split("\n")
              .map(t => t.trim())
              .filter(Boolean),
            weekdays: days,
            reviewDays: review ? Number(review) : null,
          });
      if (!file && outlineFile)
        for (const step of plan.steps) {
          const ref = outlineFile.topics.get(step.title);
          if (ref) step.reference = ref;
        }
      if (!sameCourse(course, plan.course))
        throw new Error(
          "This file is for " +
            plan.course +
            ". Switch to that course or add it first."
        );
      const current = entries.find(row => row.plan.id === plan.id);
      const merged = mergeStudyPlan(current?.plan ?? null, { ...plan, course });
      setPreview({ plan: merged, expected: current?.revision ?? null });
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "Choose a Life OS study plan JSON file."
          : e instanceof Error
            ? e.message.slice(0, 300)
            : "Could not read this schedule."
      );
    } finally {
      setReading(false);
    }
  }
  if (preview) {
    const { plan, expected } = preview;
    const stale =
      expected !== (entries.find(e => e.plan.id === plan.id)?.revision ?? null);
    return (
      <section className="card-surface space-y-4 p-5">
        <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Preview · {plan.course}
        </div>
        <h2 className="break-words text-xl font-semibold">{plan.title}</h2>
        <p className="text-sm">
          {plan.steps.length} sessions ·{" "}
          {plan.steps.reduce((n, s) => n + s.minutes, 0)} min ·{" "}
          {expected === null ? "New plan" : "Update saved plan"}
        </p>
        <p className="text-xs text-muted-foreground">
          {expected !== null
            ? "Your finished sessions and omitted steps will stay in the schedule. Upcoming dates in this file will replace matching dates. "
            : ""}
          No study credit or grade is added.
        </p>
        <ol className="max-h-80 divide-y divide-border overflow-auto rounded-xl border border-border">
          {plan.steps.map(s => (
            <li key={s.id} className="p-3 text-sm">
              <div className="text-xs text-muted-foreground">
                {formatPlanDay(s.date)} · {s.minutes} min{" "}
                {s.completedOn ? " · Checked off" : ""}
              </div>
              <strong className="break-words">{s.title}</strong>
              <p className="break-words">{s.action}</p>
              {s.reference && (
                <p className="break-words text-xs text-muted-foreground">
                  {s.reference}
                </p>
              )}
            </li>
          ))}
        </ol>
        {stale && (
          <p role="alert">
            This schedule has changed. Go back and preview your file again.
          </p>
        )}
        <div className="flex gap-2">
          <button
            className={solid}
            disabled={saving || stale}
            onClick={() => void onSave(plan, expected)}
          >
            {saving
              ? "Saving…"
              : expected === null
                ? "Save plan"
                : "Apply update"}
          </button>
          <button
            className={outline}
            disabled={saving}
            onClick={() => setPreview(null)}
          >
            Back
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="card-surface space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Plan your study sessions</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Build a schedule for {course}. Import a saved plan or use study.json
            to fill in the topics.
          </p>
        </div>
        <input
          hidden
          type="file"
          accept=".json,application/json"
          ref={input}
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void prepare(file);
          }}
        />
        <button
          className={outline}
          onClick={() => input.current?.click()}
          disabled={reading}
        >
          <FileUp size={15} />
          Import plan
        </button>
      </div>
      {outlineFile && (
        <p role="status" className="rounded-lg bg-accent p-3 text-sm">
          {outlineFile.topics.size} topics from your{" "}
          {outlineFile.partial ? "partial " : ""}study guide.{" "}
          {outlineFile.excluded > 0 && (
            <>{outlineFile.excluded} omitted or repeated. </>
          )}
          Review the list and choose your dates. Only topics and page numbers
          carry over.
        </p>
      )}
      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault();
          void prepare();
        }}
      >
        <label className={caption + " block"}>
          <span>Plan name</span>
          <input
            className={field}
            value={title}
            required
            maxLength={160}
            placeholder="First exam review"
            onChange={e => setTitle(e.target.value)}
          />
        </label>
        <div>
          <label className={caption + " block"}>
            <span>Topics in order · one per line</span>
            <textarea
              className={field + " min-h-28"}
              required
              placeholder={"First concept\nSecond concept\nPractice set"}
              value={topics}
              onChange={e => setTopics(e.target.value)}
            />
          </label>
          {suggestions.length > 0 && (
            <button
              type="button"
              className="mt-2 text-xs font-semibold underline"
              onClick={() =>
                setTopics(
                  [...new Set([...topics.split("\n"), ...suggestions])]
                    .filter(Boolean)
                    .join("\n")
                )
              }
            >
              Add course topics and material titles
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className={caption}>
            <span>First day</span>
            <input
              type="date"
              className={field}
              value={start}
              required
              onChange={e => setStart(e.target.value)}
            />
          </label>
          <label className={caption}>
            <span>Finish by · optional</span>
            <input
              type="date"
              min={start}
              className={field}
              value={end}
              onChange={e => setEnd(e.target.value)}
            />
          </label>
          <label className={caption}>
            <span>Minutes per session</span>
            <input
              type="number"
              className={field}
              min={1}
              max={480}
              value={minutes}
              required
              onChange={e => setMinutes(e.target.value)}
            />
          </label>
          <label className={caption}>
            <span>Independent retest</span>
            <select
              className={field}
              value={review}
              onChange={e => setReview(e.target.value)}
            >
              <option value="">No retest</option>
              {[3, 7, 14, 21].map(n => (
                <option key={n} value={n}>
                  After {n} days
                </option>
              ))}
            </select>
          </label>
        </div>
        {exams.some(e => e.status === "upcoming" && e.exam_date) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>Use an exam date</span>
            {exams
              .filter(e => e.status === "upcoming" && e.exam_date)
              .map(e => (
                <button
                  key={e.id}
                  type="button"
                  className={outline}
                  onClick={() => {
                    setEnd(e.exam_date!);
                    if (!title) setTitle(e.title);
                  }}
                >
                  {e.title} · {e.exam_date}
                </button>
              ))}
          </div>
        )}
        <fieldset>
          <legend className="mb-2 text-xs font-semibold">Available days</legend>
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5, 6, 0].map(d => (
              <button
                key={d}
                type="button"
                aria-pressed={days.includes(d)}
                className={days.includes(d) ? solid : outline}
                onClick={() =>
                  setDays(
                    days.includes(d) ? days.filter(x => x !== d) : [...days, d]
                  )
                }
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]}
              </button>
            ))}
          </div>
        </fieldset>
        {error && (
          <p className="break-words text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={solid} disabled={reading}>
            <CalendarDays size={16} />
            Preview schedule
          </button>
          {onCancel && (
            <button type="button" className={outline} onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
