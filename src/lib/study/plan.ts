// Plans describe future work. Completed checkboxes are local to the learner.
// Neither importing a plan nor checking an item creates evidence of mastery.
import { z } from "zod";
import { STUDY_MODES, type StudyMode } from "@/lib/study-tracking";

const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine(s => !s.includes("\0"), "Invalid text");
const id = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/,
    "Use a short ID with letters, numbers, dots, underscores or hyphens."
  );
const date = z.iso
  .date("Use a real date in YYYY-MM-DD format.")
  .refine(s => !s.startsWith("0000-"), "Choose a year after 0000.");
const minutes = z.int().min(1).max(480);
const modes: (StudyMode | "independent")[] = STUDY_MODES.map(m => m.value);
const mode = z.enum([...modes, "independent" as const]);
const step = z.strictObject({
  id,
  date,
  title: text(160),
  minutes,
  mode,
  action: text(600),
  reference: text(240).optional(),
  phase: text(80).optional(),
  completedOn: date.optional(),
});
const identity = { id, course: text(120), title: text(160) };
const maxSteps = 200;
const plan = z.strictObject({
  schema: z.literal("life-os-study-plan/1"),
  ...identity,
  steps: z.array(step).min(1).max(maxSteps),
});
const builder = z.strictObject({
  ...identity,
  start: date,
  end: date.optional(),
  weekdays: z
    .array(z.int().min(0).max(6))
    .min(1, "Choose at least one weekday.")
    .max(7),
  minutes,
  topics: z.array(text(160)).min(1, "Enter at least one topic.").max(maxSteps),
  reviewDays: z.int().min(1).max(365).nullable(),
});
export type StudyStep = z.infer<typeof step>;
export type StudyPlan = z.infer<typeof plan>;

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const { path, message } = result.error.issues[0];
    const [field, index, property] = path;
    const label =
      typeof index === "number"
        ? [field === "steps" ? "Step" : "Topic", index + 1, property]
            .join(" ")
            .trim()
        : (field ?? "Study plan");
    throw new Error(`${String(label)} — ${message}`);
  }
  return result.data;
}

export function parseStudyPlan(value: unknown): StudyPlan {
  const parsed = validate(plan, value);
  if (new Set(parsed.steps.map(s => s.id)).size !== parsed.steps.length)
    throw new Error("Each step needs a unique ID.");
  parsed.steps.sort((a, b) => a.date.localeCompare(b.date));
  return parsed;
}

export function nextStep(plan: StudyPlan): StudyStep | undefined {
  let next: StudyStep | undefined;
  for (const s of plan.steps)
    if (!s.completedOn && (!next || s.date < next.date)) next = s;
  return next;
}

// Derive IDs from the topic rather than the scheduled date or position. This
// keeps a schedule editable without attaching progress to a different topic.
function topicKey(topic: string) {
  let hash = 2166136261;
  for (let i = 0; i < topic.length; i++)
    hash = Math.imul(hash ^ topic.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

const day = 86_400_000;
export function buildStudyPlan(input: z.infer<typeof builder>): StudyPlan {
  const {
    id,
    course,
    title,
    start,
    weekdays,
    minutes,
    topics,
    reviewDays,
    end,
  } = validate(builder, input);
  if (end && end < start)
    throw new Error("Choose an end date on or after the start.");
  if (reviewDays && topics.length * 2 > maxSteps)
    throw new Error("Use at most 100 topics when adding reviews.");

  const last = Date.parse(end ?? "9999-12-31");
  const counts = new Map<string, number>();
  const lessons = topics.map(title => {
    const tag = topicKey(title);
    const count = (counts.get(tag) ?? 0) + 1;
    counts.set(tag, count);
    return { title, minutes, id: `${tag}-${count}` };
  });
  function schedule(interleave: boolean) {
    const steps: StudyStep[] = [];
    const taken = new Set<number>();
    function reserve(earliest: number) {
      let slot = earliest;
      while (
        slot <= last &&
        (taken.has(slot) || !weekdays.includes(new Date(slot).getUTCDay()))
      )
        slot += day;
      taken.add(slot);
      return slot;
    }
    let cursor = Date.parse(start);
    const pending: { lesson: (typeof lessons)[number]; due: number }[] = [];
    for (const lesson of lessons) {
      cursor = reserve(cursor);
      if (cursor > last) return null;
      steps.push({
        ...lesson,
        date: new Date(cursor).toISOString().slice(0, 10),
        mode: "instruction",
        phase: "First pass",
        action:
          "Study the course example. Close your notes and try one related problem or explain the idea from memory.",
      });
      if (reviewDays) {
        const due = cursor + day * reviewDays;
        pending.push({ lesson, due: interleave ? reserve(due) : due });
      }
    }
    for (const { lesson, due } of pending) {
      const when = interleave ? due : reserve(due);
      if (when > last) return null;
      steps.push({
        ...lesson,
        id: `${lesson.id}-review`,
        date: new Date(when).toISOString().slice(0, 10),
        mode: "independent",
        phase: "Delayed review",
        action:
          "Try a fresh course problem or explain the topic without notes or AI. Check your reasoning after you finish.",
      });
    }
    return steps;
  }
  // Usually reserve reviews as soon as they are due. With a tight deadline,
  // taking all lesson slots first can fit both passes into the same window.
  const steps = schedule(true) ?? (reviewDays ? schedule(false) : null);
  if (!steps)
    throw new Error(
      "The sessions do not fit. Add study days, extend the date range or reduce the number of topics."
    );
  return parseStudyPlan({
    schema: "life-os-study-plan/1",
    id,
    course,
    title,
    steps,
  });
}

export function mergeStudyPlan(
  current: StudyPlan | null,
  incoming: StudyPlan
): StudyPlan {
  const update = parseStudyPlan(incoming);
  const existing = current ? parseStudyPlan(current) : null;
  if (
    existing &&
    (existing.id !== update.id ||
      existing.course.toLowerCase() !== update.course.toLowerCase())
  )
    throw new Error("Choose the matching course and plan before importing.");
  const steps = new Map(existing?.steps.map(s => [s.id, s]));
  for (const candidate of update.steps) {
    const old = steps.get(candidate.id);
    if (old?.completedOn) {
      if (
        old.title !== candidate.title ||
        old.mode !== candidate.mode ||
        old.action !== candidate.action ||
        old.reference !== candidate.reference
      )
        throw new Error(
          `Step ${old.id} already has completed work. Give the new activity a different ID.`
        );
      continue;
    }
    delete candidate.completedOn;
    steps.set(candidate.id, candidate);
  }
  return parseStudyPlan({ ...update, steps: [...steps.values()] });
}
