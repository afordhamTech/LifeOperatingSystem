// Academics study pipeline: the real process the user studies with.
//
//   01 Hedy    - what the professor actually said in class
//   02 Canvas  - what the course formally assigns and tests
//   03 Study doc - one professor-specific synthesis of 01 + 02
//
// Unassisted attempts record how the user does with no AI, notes, or
// solutions open. That is the measure of real progress, so it is stored as
// the raw result (correct / attempted, what broke down) and never folded
// into a score.

import {
  MASTERY_LEVELS,
  type DocVersion,
  type StudyExamRow,
  type StudyTopicRow,
} from "./study-tracking";

export type StudyStage = "hedy" | "canvas";

export type HedyKind =
  | "lecture_capture"
  | "professor_explanation"
  | "example"
  | "verbal_emphasis"
  | "exam_announcement"
  | "exclusion"
  | "student_question"
  | "professor_correction"
  | "analogy"
  | "terminology";

export type CanvasKind =
  | "syllabus"
  | "module"
  | "slides"
  | "assignment"
  | "homework"
  | "quiz"
  | "practice_exam"
  | "study_guide"
  | "practice_problems"
  | "exam_objectives"
  | "announcement"
  | "rubric"
  | "lab"
  | "instructor_feedback"
  | "reading"
  | "answer_key"
  | "supplementary";

export type StudySourceKind = HedyKind | CanvasKind;

export const HEDY_KINDS: { value: HedyKind; label: string }[] = [
  { value: "lecture_capture", label: "Lecture capture" },
  { value: "professor_explanation", label: "Professor explanation" },
  { value: "example", label: "Worked example" },
  { value: "verbal_emphasis", label: "Verbal emphasis" },
  { value: "exam_announcement", label: "Verbal exam announcement" },
  { value: "exclusion", label: "Explicit exclusion" },
  { value: "student_question", label: "Student question" },
  { value: "professor_correction", label: "Professor correction" },
  { value: "analogy", label: "Analogy" },
  { value: "terminology", label: "Terminology" },
];

export const CANVAS_KINDS: { value: CanvasKind; label: string }[] = [
  { value: "syllabus", label: "Syllabus" },
  { value: "module", label: "Module" },
  { value: "slides", label: "Slides" },
  { value: "assignment", label: "Assignment" },
  { value: "homework", label: "Homework" },
  { value: "quiz", label: "Quiz" },
  { value: "practice_exam", label: "Practice exam" },
  { value: "study_guide", label: "Study guide" },
  { value: "practice_problems", label: "Practice problems" },
  { value: "exam_objectives", label: "Exam objectives" },
  { value: "announcement", label: "Announcement" },
  { value: "rubric", label: "Rubric" },
  { value: "lab", label: "Lab exercise" },
  { value: "instructor_feedback", label: "Instructor feedback" },
  { value: "reading", label: "Assigned reading" },
  { value: "answer_key", label: "Answer key" },
  { value: "supplementary", label: "Supplementary" },
];

/**
 * Source hierarchy from the study system spec (§2): a conceptual priority
 * order, not a score. 1 = explicit exam instructions ... 4 = course materials.
 * (5 supporting references and 6 AI material are never stored as sources.)
 */
export const SOURCE_TIER: Record<StudySourceKind, 1 | 2 | 3 | 4> = {
  exam_announcement: 1,
  exclusion: 1,
  exam_objectives: 1,
  study_guide: 1,
  syllabus: 1,
  announcement: 1,
  homework: 2,
  assignment: 2,
  quiz: 2,
  practice_exam: 2,
  practice_problems: 2,
  example: 2,
  answer_key: 2,
  instructor_feedback: 2,
  lecture_capture: 3,
  professor_explanation: 3,
  verbal_emphasis: 3,
  student_question: 3,
  professor_correction: 3,
  analogy: 3,
  terminology: 3,
  module: 4,
  slides: 4,
  rubric: 4,
  lab: 4,
  reading: 4,
  supplementary: 4,
};

export const SOURCE_TIER_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: "01 Explicit examination instructions",
  2: "02 Professor-provided problems and worked examples",
  3: "03 Lecture instruction (Hedy)",
  4: "04 Course materials (Canvas)",
};

const KIND_LABELS = new Map<string, string>(
  [...HEDY_KINDS, ...CANVAS_KINDS].map(kind => [kind.value, kind.label])
);

export function studyKindLabel(kind: string) {
  return KIND_LABELS.get(kind) ?? kind;
}

export function stageForKind(kind: StudySourceKind): StudyStage {
  return HEDY_KINDS.some(k => k.value === kind) ? "hedy" : "canvas";
}

export type StudyCourseRow = {
  id: string;
  user_id: string;
  course_name: string;
  professor: string | null;
  term: string | null;
  hedy_ref: string | null;
  canvas_ref: string | null;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type StudySourceRow = {
  id: string;
  user_id: string;
  course_id: string;
  stage: StudyStage;
  kind: StudySourceKind;
  title: string;
  unit: string | null;
  source_date: string | null;
  content: string | null;
  link: string | null;
  external_ref: string | null;
  created_at: string;
  updated_at: string;
};

export type StudyDocRow = {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  unit: string | null;
  exam_id: string | null;
  version: DocVersion;
  body: string;
  source_ids: string[];
  synthesized_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UnassistedAttemptRow = {
  id: string;
  user_id: string;
  course_id: string;
  unit: string | null;
  attempted_on: string;
  material: string | null;
  items_attempted: number;
  items_correct: number;
  minutes: number | null;
  no_ai_confirmed: boolean;
  broke_down: string | null;
  created_at: string;
  updated_at: string;
};

/** Normalizes a free-text unit so "Unit 3", "unit 3 " and "UNIT 3" group together. */
export function unitKey(unit: string | null | undefined) {
  return (unit ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function sourcesForUnit(sources: StudySourceRow[], unit: string | null) {
  const key = unitKey(unit);
  if (!key) return sources;
  return sources.filter(source => unitKey(source.unit) === key);
}

/** Distinct units across sources, docs and attempts, in first-seen display form. */
export function listUnits(
  ...groups: Array<Array<{ unit: string | null }>>
): string[] {
  const seen = new Map<string, string>();
  for (const group of groups) {
    for (const row of group) {
      const key = unitKey(row.unit);
      if (key && !seen.has(key)) seen.set(key, (row.unit ?? "").trim());
    }
  }
  return [...seen.values()].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
  );
}

export type PipelineStep = {
  stage: "hedy" | "canvas" | "doc" | "unassisted";
  done: boolean;
  label: string;
};

/**
 * Where a course (or one unit of it) sits in the pipeline, and the one next
 * move. Steps are ordered the way the user studies.
 */
export function pipelineStatus(input: {
  sources: StudySourceRow[];
  docs: StudyDocRow[];
  attempts: UnassistedAttemptRow[];
  unit?: string | null;
}) {
  const key = unitKey(input.unit);
  const inUnit = <T extends { unit: string | null }>(rows: T[]) =>
    key ? rows.filter(row => unitKey(row.unit) === key) : rows;

  const sources = inUnit(input.sources);
  const docs = inUnit(input.docs);
  const attempts = inUnit(input.attempts);
  const hedyCount = sources.filter(s => s.stage === "hedy").length;
  const canvasCount = sources.filter(s => s.stage === "canvas").length;

  const steps: PipelineStep[] = [
    { stage: "hedy", done: hedyCount > 0, label: "Hedy captured" },
    { stage: "canvas", done: canvasCount > 0, label: "Canvas pulled" },
    { stage: "doc", done: docs.length > 0, label: "Study doc written" },
    {
      stage: "unassisted",
      done: attempts.length > 0,
      label: "Practiced without AI",
    },
  ];

  let nextMove: string;
  if (hedyCount === 0) {
    nextMove = "Add what the professor said in class from Hedy.";
  } else if (canvasCount === 0) {
    nextMove =
      "Pull the matching slides, practice problems or exam objectives from Canvas.";
  } else if (docs.length === 0) {
    nextMove =
      "Copy the synthesis prompt and save the result as the study doc.";
  } else if (attempts.length === 0) {
    nextMove =
      "Close the doc and work practice problems with no AI. Record the result.";
  } else {
    const latest = latestAttempt(attempts);
    nextMove =
      latest && latest.items_correct < latest.items_attempted
        ? `Rework what broke down last time${latest.broke_down ? `: ${latest.broke_down}` : ""}.`
        : "Do another unassisted set on new problems to confirm it holds.";
  }

  return {
    steps,
    hedyCount,
    canvasCount,
    docCount: docs.length,
    attemptCount: attempts.length,
    nextMove,
  };
}

export function latestAttempt(attempts: UnassistedAttemptRow[]) {
  return (
    [...attempts].sort((a, b) =>
      a.attempted_on === b.attempted_on
        ? b.created_at.localeCompare(a.created_at)
        : b.attempted_on.localeCompare(a.attempted_on)
    )[0] ?? null
  );
}

/** "7 of 10 on my own" – the raw result, no score. */
export function describeAttempt(
  attempt: Pick<UnassistedAttemptRow, "items_correct" | "items_attempted">
) {
  return `${attempt.items_correct} of ${attempt.items_attempted} on my own`;
}

export type UnassistedUnitSummary = {
  unit: string;
  latest: UnassistedAttemptRow;
  previous: UnassistedAttemptRow | null;
  attempts: number;
  /** Plain-language comparison with the previous attempt in the same unit. */
  change: string;
};

/** Latest unassisted result per unit, compared with the attempt before it. */
export function summarizeUnassisted(
  attempts: UnassistedAttemptRow[]
): UnassistedUnitSummary[] {
  const byUnit = new Map<string, UnassistedAttemptRow[]>();
  for (const attempt of attempts) {
    const key = unitKey(attempt.unit) || "(no unit)";
    byUnit.set(key, [...(byUnit.get(key) ?? []), attempt]);
  }

  const summaries: UnassistedUnitSummary[] = [];
  for (const rows of byUnit.values()) {
    const ordered = [...rows].sort((a, b) =>
      a.attempted_on === b.attempted_on
        ? b.created_at.localeCompare(a.created_at)
        : b.attempted_on.localeCompare(a.attempted_on)
    );
    const [latest, previous = null] = ordered;
    let change = "First unassisted attempt in this unit.";
    if (previous) {
      const now = latest.items_correct / latest.items_attempted;
      const before = previous.items_correct / previous.items_attempted;
      change =
        now > before
          ? `Up from ${previous.items_correct} of ${previous.items_attempted} last time.`
          : now < before
            ? `Down from ${previous.items_correct} of ${previous.items_attempted} last time.`
            : `Same as last time (${previous.items_correct} of ${previous.items_attempted}).`;
    }
    summaries.push({
      unit: latest.unit?.trim() || "No unit",
      latest,
      previous,
      attempts: rows.length,
      change,
    });
  }

  return summaries.sort((a, b) =>
    b.latest.attempted_on.localeCompare(a.latest.attempted_on)
  );
}

export type UnassistedAttemptInput = {
  unit: string;
  attemptedOn: string;
  material: string;
  itemsAttempted: number;
  itemsCorrect: number;
  minutes: number | null;
  noAiConfirmed: boolean;
  brokeDown: string;
};

/** Returns an error message, or null when the attempt can be saved. */
export function validateUnassistedAttempt(
  input: UnassistedAttemptInput
): string | null {
  if (!input.noAiConfirmed) {
    return "Only record attempts done with no AI, notes or solutions open.";
  }
  if (!Number.isInteger(input.itemsAttempted) || input.itemsAttempted < 1) {
    return "Enter how many problems you attempted.";
  }
  if (!Number.isInteger(input.itemsCorrect) || input.itemsCorrect < 0) {
    return "Enter how many you got right on your own.";
  }
  if (input.itemsCorrect > input.itemsAttempted) {
    return "Correct can't be more than attempted.";
  }
  if (!input.attemptedOn) return "Pick the date you did it.";
  return null;
}

const MAX_SOURCE_CHARS = 6000;

function clip(text: string, max = MAX_SOURCE_CHARS) {
  const trimmed = text.trim();
  return trimmed.length > max
    ? `${trimmed.slice(0, max)}\n[…clipped]`
    : trimmed;
}

function formatSource(source: StudySourceRow) {
  const header = [
    `- ${studyKindLabel(source.kind)}: ${source.title}`,
    source.source_date ? `(${source.source_date})` : null,
    source.link ? `<${source.link}>` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const body = source.content?.trim()
    ? `\n${clip(source.content).replace(/^/gm, "    ")}`
    : "";
  return `${header}${body}`;
}

/**
 * Builds the 03 master study document prompt (spec §14). Sources are grouped
 * by the §2 hierarchy so the AI weighs exam instructions over professor
 * problems over lecture over course materials. Original wording is passed
 * through untouched. Questions and solutions stay in the AI conversation;
 * Life OS only supplies the material and the user's study history.
 */
export function buildStudyDocPrompt(input: {
  course: Pick<StudyCourseRow, "course_name" | "professor">;
  sources: StudySourceRow[];
  unit?: string | null;
  attempts?: UnassistedAttemptRow[];
  exam?: Pick<
    StudyExamRow,
    | "title"
    | "exam_date"
    | "format"
    | "scope_confirmed"
    | "scope_excluded"
    | "scope_unknown"
    | "permitted_resources"
  > | null;
  weakTopics?: Pick<StudyTopicRow, "name" | "mastery_level">[];
  version?: DocVersion;
}) {
  const unit = input.unit?.trim() || null;
  const scoped = sourcesForUnit(input.sources, unit);
  const professor = input.course.professor?.trim() || "the professor";
  const scope = unit
    ? `${input.course.course_name}, ${unit}`
    : input.course.course_name;
  const version = input.version ?? "v1";

  const misses = (
    input.attempts
      ? unit
        ? input.attempts.filter(a => unitKey(a.unit) === unitKey(unit))
        : input.attempts
      : []
  )
    .filter(a => a.broke_down?.trim())
    .sort((a, b) => b.attempted_on.localeCompare(a.attempted_on))
    .slice(0, 5);

  const tiers = ([1, 2, 3, 4] as const).map(tier => {
    const rows = scoped.filter(s => SOURCE_TIER[s.kind] === tier);
    return rows.length
      ? `## ${SOURCE_TIER_LABELS[tier]}\n${rows.map(formatSource).join("\n")}`
      : `## ${SOURCE_TIER_LABELS[tier]}\n(none supplied)`;
  });

  const exam = input.exam;
  const examLines = exam
    ? [
        "## Examination details I have recorded",
        `- Exam: ${exam.title}${exam.exam_date ? ` on ${exam.exam_date}` : ""}${exam.format ? ` (${exam.format})` : ""}`,
        `- Confirmed scope: ${exam.scope_confirmed?.trim() || "not recorded"}`,
        `- Explicitly excluded: ${exam.scope_excluded?.trim() || "not recorded"}`,
        `- Unknown / unresolved: ${exam.scope_unknown?.trim() || "not recorded"}`,
        `- Permitted resources: ${exam.permitted_resources?.trim() || "not recorded"}`,
      ]
    : [];

  const weak = (input.weakTopics ?? []).filter(t => t.mastery_level < 4);

  return [
    `Develop a comprehensive, professor-specific study document (${version.toUpperCase()}) for ${scope}, taught by ${professor}${exam ? `, for ${exam.title}` : ""}.`,
    "",
    "Use all supplied course materials below. Understand the course as a connected body of knowledge rather than a collection of isolated documents. Determine what I need to understand, remember, explain, distinguish, calculate, interpret, predict and independently apply.",
    "",
    "Rules:",
    `- Prioritize ${professor}'s actual problems, examples, methods, terminology, explanations and explicitly communicated examination expectations. AI material supplements the professor; it never silently replaces them.`,
    "- Weigh sources in this order: explicit exam instructions, professor-provided problems, lecture instruction (Hedy), course materials (Canvas), supporting references, AI-generated material.",
    "- When sources disagree, keep the discrepancy visible and flag it. Do not pick an interpretation without saying so.",
    "- Hedy is a transcript and may garble terms, equations, numbers, notation and diagram references. Cross-check those against Canvas and flag anything unverified.",
    "- Preserve original professor-provided questions exactly (wording, values, diagrams, answer choices, conditions) with their source. Keep solutions in a separate section. Clearly label AI-generated practice as AI-generated.",
    "- Label every claim about exam content as CONFIRMED, INFERRED or UNKNOWN. Never invent lecture statements, answer keys or exam questions.",
    "",
    "Structure:",
    "- Part I Examination intelligence: date, format, confirmed chapters, objectives, included and excluded material, permitted resources, question types, professor guidance, emphasis, relevant past assignments and quizzes, unresolved coverage questions.",
    "- Part II Conceptual architecture, organized by dependency: for each major concept give definition, mechanism, purpose, prerequisites, relationships, conditions, exceptions, representation, application, misconceptions and where the professor taught or assigned it.",
    "- Part III Professor-provided problem bank: ID, original question, source, topic, secondary concepts, expected method, answer availability, difficulty, prerequisites. Solutions separate.",
    "- Part IV Worked professor examples: the professor's reasoning sequence, intermediate steps, why that method, shortcuts and cautions.",
    "- Part V Distinction tables for closely related concepts actually relevant to this course.",
    "- Part VI Knowledge gaps: material referenced but not explained, missing diagrams, incomplete recordings, contradictions, unverified answer keys, unclear exam relevance.",
    "- For key professor problems, build a learning sequence: conceptual foundation, method identification, independent solution, error analysis, controlled variation, reverse problem, transfer problem, delayed retest.",
    "",
    "Do not reduce this to a summary or generic study guide. An incomplete document that admits its gaps beats one that hides them.",
    ...(examLines.length ? ["", ...examLines] : []),
    "",
    ...tiers.flatMap(t => [t, ""]),
    ...(weak.length
      ? [
          "## Topics I can't yet do independently",
          ...weak.map(
            t =>
              `- ${t.name}: ${MASTERY_LEVELS[t.mastery_level].label.toLowerCase()}`
          ),
          "",
        ]
      : []),
    ...(misses.length
      ? [
          "## Where I broke down working without AI",
          ...misses.map(
            a =>
              `- ${a.attempted_on}: ${a.items_correct} of ${a.items_attempted}. ${a.broke_down?.trim()}`
          ),
        ]
      : []),
  ]
    .join("\n")
    .trimEnd();
}

export * from "./study-tracking";
