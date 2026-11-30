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

export type StudyStage = "hedy" | "canvas";

export type HedyKind =
  | "lecture_capture"
  | "professor_explanation"
  | "example"
  | "verbal_emphasis";

export type CanvasKind =
  | "slides"
  | "assignment"
  | "quiz"
  | "study_guide"
  | "practice_problems"
  | "exam_objectives";

export type StudySourceKind = HedyKind | CanvasKind;

export const HEDY_KINDS: { value: HedyKind; label: string }[] = [
  { value: "lecture_capture", label: "Lecture capture" },
  { value: "professor_explanation", label: "Professor explanation" },
  { value: "example", label: "Worked example" },
  { value: "verbal_emphasis", label: "Verbal emphasis" },
];

export const CANVAS_KINDS: { value: CanvasKind; label: string }[] = [
  { value: "slides", label: "Slides" },
  { value: "assignment", label: "Assignment" },
  { value: "quiz", label: "Quiz" },
  { value: "study_guide", label: "Study guide" },
  { value: "practice_problems", label: "Practice problems" },
  { value: "exam_objectives", label: "Exam objectives" },
];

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
 * Builds the 03 synthesis prompt. Hedy material comes first and verbal
 * emphasis is called out, because what this professor says and stresses is
 * what decides the exam. Recent unassisted misses are included so the doc
 * targets real weak spots.
 */
export function buildStudyDocPrompt(input: {
  course: Pick<StudyCourseRow, "course_name" | "professor">;
  sources: StudySourceRow[];
  unit?: string | null;
  attempts?: UnassistedAttemptRow[];
}) {
  const unit = input.unit?.trim() || null;
  const scoped = sourcesForUnit(input.sources, unit);
  const hedy = scoped.filter(s => s.stage === "hedy");
  const emphasis = hedy.filter(s => s.kind === "verbal_emphasis");
  const otherHedy = hedy.filter(s => s.kind !== "verbal_emphasis");
  const canvas = scoped.filter(s => s.stage === "canvas");
  const objectives = canvas.filter(s => s.kind === "exam_objectives");
  const otherCanvas = canvas.filter(s => s.kind !== "exam_objectives");

  const professor = input.course.professor?.trim() || "the professor";
  const scope = unit
    ? `${input.course.course_name}, ${unit}`
    : input.course.course_name;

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

  const section = (title: string, rows: StudySourceRow[]) =>
    rows.length
      ? `## ${title}\n${rows.map(formatSource).join("\n")}`
      : `## ${title}\n(none yet)`;

  return [
    `Build one study document for ${scope}, taught by ${professor}.`,
    "",
    "Rules:",
    `- Teach it the way ${professor} teaches it. Use their wording, notation and examples before any textbook framing.`,
    "- Anything the professor verbally emphasized is high priority. Mark it clearly.",
    "- Map every exam objective to where it was covered in lecture and in Canvas. Flag any objective with no lecture coverage.",
    "- Include the professor's worked examples step by step, then 3 to 5 new practice problems in the same style with answers in a separate section at the end.",
    "- Do not invent content that is not supported by the material below. If something is unclear, list it under 'Questions to ask'.",
    "- End with a short closed-book self-test I can do without AI.",
    "",
    section("01 Hedy: what the professor stressed", emphasis),
    "",
    section("01 Hedy: lectures, explanations and examples", otherHedy),
    "",
    section("02 Canvas: exam objectives", objectives),
    "",
    section(
      "02 Canvas: slides, assignments, quizzes, guides and practice",
      otherCanvas
    ),
    ...(misses.length
      ? [
          "",
          "## Where I broke down working without AI",
          ...misses.map(
            a =>
              `- ${a.attempted_on}: ${a.items_correct} of ${a.items_attempted}. ${a.broke_down?.trim()}`
          ),
        ]
      : []),
  ].join("\n");
}
