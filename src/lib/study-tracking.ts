// Tracking the studying itself (study system spec §5-§16).
//
// Life OS does not hold questions, problems or tutoring: those live in the AI
// study conversations. It holds the evidence of studying: which sessions
// happened and in what mode, how much help was needed, which kinds of errors
// came up, where each topic sits on the mastery progression, what is due for
// a delayed retest, and the continuation record that carries one AI session
// into the next.

export type DocVersion = "v1" | "v2" | "v3" | "v4" | "v5" | "v6";

export const DOC_VERSIONS: {
  value: DocVersion;
  label: string;
  detail: string;
}[] = [
  {
    value: "v1",
    label: "V1 Source consolidation",
    detail: "Hedy, Canvas, confirmed scope and original problems.",
  },
  {
    value: "v2",
    label: "V2 Diagnostic enrichment",
    detail: "Initial assessment, weaknesses and misconceptions.",
  },
  {
    value: "v3",
    label: "V3 Practice expansion",
    detail: "Variations, targeted explanations and attempt history.",
  },
  {
    value: "v4",
    label: "V4 Mastery refinement",
    detail: "Remaining weaknesses, delayed retrieval and transfer.",
  },
  {
    value: "v5",
    label: "V5 Examination preparation",
    detail: "Condensed priorities, open gaps and simulations.",
  },
  {
    value: "v6",
    label: "V6 Post-examination learning",
    detail: "Feedback, errors, lessons and durable knowledge.",
  },
];

export type StudyMode =
  | "reconnaissance"
  | "diagnostic"
  | "instruction"
  | "socratic"
  | "professor_practice"
  | "problem_lab"
  | "retrieval"
  | "teach_back"
  | "error_repair"
  | "exam_simulation"
  | "exam_debrief";

export const STUDY_MODES: {
  value: StudyMode;
  label: string;
  objective: string;
  /** What the AI should do in this mode (used in the session prompt). */
  behavior: string;
}[] = [
  {
    value: "reconnaissance",
    label: "Reconnaissance",
    objective: "Work out what needs to be studied",
    behavior:
      "Map the exam scope against the document. List what is confirmed, inferred and unknown, and what I should study first. Do not teach yet.",
  },
  {
    value: "diagnostic",
    label: "Diagnostic",
    objective: "Find current weaknesses",
    behavior:
      "Ask representative questions one at a time to find my starting point: terminology, mechanisms, recognizing principles, choosing methods, calculating, interpreting and applying. Do not explain until I have attempted.",
  },
  {
    value: "instruction",
    label: "Instruction",
    objective: "Learn unfamiliar concepts",
    behavior:
      "Teach the missing concepts the way the professor teaches them, then return me to a professor problem to attempt on my own.",
  },
  {
    value: "socratic",
    label: "Socratic",
    objective: "Build reasoning through questions",
    behavior:
      "Lead with questions only. Do not state answers; make me reason to them.",
  },
  {
    value: "professor_practice",
    label: "Professor practice",
    objective: "Work through original problems",
    behavior:
      "Present original professor-provided problems one at a time. I attempt before any help. Use the assistance ladder: clarifying question, minimal hint, concept, partial example, full explanation. After help, I re-attempt.",
  },
  {
    value: "problem_lab",
    label: "Problem lab",
    objective: "Explore variations and unusual cases",
    behavior:
      "Take problems I have already solved and build controlled variations, reverse problems and transfer problems that keep the same conceptual target.",
  },
  {
    value: "retrieval",
    label: "Retrieval",
    objective: "Recall without notes",
    behavior:
      "Ask me to recall and reconstruct without hints. Note what I could and could not retrieve.",
  },
  {
    value: "teach_back",
    label: "Teach-back",
    objective: "Explain in my own words",
    behavior:
      "Have me explain concepts back. Challenge gaps and imprecision in my explanation.",
  },
  {
    value: "error_repair",
    label: "Error repair",
    objective: "Fix documented mistakes",
    behavior:
      "Work through my documented errors and recurring error types. Give the smallest intervention that fixes the actual failure, then retest it.",
  },
  {
    value: "exam_simulation",
    label: "Exam simulation",
    objective: "Unseen questions, no help",
    behavior:
      "Give unseen exam-style questions under exam conditions. No hints or feedback until I finish. Assistance invalidates the assessment.",
  },
  {
    value: "exam_debrief",
    label: "Exam debrief",
    objective: "Learn from an exam",
    behavior:
      "Analyze my exam results and feedback. Classify each error, find systemic weaknesses and say what to change in future preparation.",
  },
];

export type ErrorType =
  | "knowledge_gap"
  | "misconception"
  | "recognition"
  | "method"
  | "calculation"
  | "interpretation"
  | "reading"
  | "recall"
  | "transfer"
  | "confidence";

export const ERROR_TYPES: {
  value: ErrorType;
  label: string;
  meaning: string;
  fix: string;
}[] = [
  {
    value: "knowledge_gap",
    label: "Knowledge gap",
    meaning: "Didn't know the relevant principle",
    fix: "Instruction on the missing concept",
  },
  {
    value: "misconception",
    label: "Misconception",
    meaning: "Believed an incorrect principle",
    fix: "Confront the wrong model, then retest",
  },
  {
    value: "recognition",
    label: "Recognition failure",
    meaning: "Knew it but didn't see when to use it",
    fix: "Method identification practice",
  },
  {
    value: "method",
    label: "Method failure",
    meaning: "Chose the wrong procedure",
    fix: "Compare methods on the same problem",
  },
  {
    value: "calculation",
    label: "Calculation failure",
    meaning: "Arithmetic or algebra slip",
    fix: "Targeted drill, not a re-lecture",
  },
  {
    value: "interpretation",
    label: "Interpretation failure",
    meaning: "Right math, misread the result",
    fix: "Explain what the answer means",
  },
  {
    value: "reading",
    label: "Reading failure",
    meaning: "Missed a condition in the question",
    fix: "Annotate givens before solving",
  },
  {
    value: "recall",
    label: "Recall failure",
    meaning: "Understood it before, couldn't retrieve it",
    fix: "Spaced retrieval",
  },
  {
    value: "transfer",
    label: "Transfer failure",
    meaning: "Familiar versions only",
    fix: "Transfer problems",
  },
  {
    value: "confidence",
    label: "Confidence error",
    meaning: "Sure about a wrong answer",
    fix: "Calibration: predict, then check",
  },
];

const ERROR_LABELS = new Map(ERROR_TYPES.map(e => [e.value, e.label]));
export function errorTypeLabel(value: string) {
  return ERROR_LABELS.get(value as ErrorType) ?? value;
}

const MODE_LABELS = new Map(STUDY_MODES.map(m => [m.value, m.label]));
export function studyModeLabel(value: string) {
  return MODE_LABELS.get(value as StudyMode) ?? value;
}

export type MasteryLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** §6 mastery progression: an organizing framework, not a measurement. */
export const MASTERY_LEVELS: {
  level: MasteryLevel;
  label: string;
  meaning: string;
}[] = [
  { level: 0, label: "Unassessed", meaning: "No meaningful attempt yet" },
  { level: 1, label: "Introduced", meaning: "Encountered the material" },
  {
    level: 2,
    label: "Recognized",
    meaning: "Recognize the right concept when shown",
  },
  {
    level: 3,
    label: "Assisted",
    meaning: "Can solve it with hints or guidance",
  },
  {
    level: 4,
    label: "Independent",
    meaning: "Solve the original without help",
  },
  { level: 5, label: "Transferable", meaning: "Solve unfamiliar variations" },
  {
    level: 6,
    label: "Retained",
    meaning: "Reproduce it independently after a delay",
  },
];

export type StudyExamRow = {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  exam_date: string | null;
  format: string | null;
  scope_confirmed: string | null;
  scope_excluded: string | null;
  scope_unknown: string | null;
  permitted_resources: string | null;
  status: "upcoming" | "taken";
  debrief: string | null;
  created_at: string;
  updated_at: string;
};

export type StudySessionRow = {
  id: string;
  user_id: string;
  course_id: string;
  exam_id: string | null;
  session_date: string;
  minutes: number | null;
  mode: StudyMode;
  ai_used: boolean;
  doc_version: DocVersion | null;
  solved_independently: number;
  solved_with_hints: number;
  needed_explanation: number;
  error_types: ErrorType[];
  continuation_record: string | null;
  created_at: string;
  updated_at: string;
};

export type StudyTopicRow = {
  id: string;
  user_id: string;
  course_id: string;
  exam_id: string | null;
  name: string;
  unit: string | null;
  mastery_level: MasteryLevel;
  emphasized: boolean;
  prerequisite: boolean;
  retest_on: string | null;
  last_evidence_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type StudyTopicEventRow = {
  id: string;
  user_id: string;
  topic_id: string;
  session_id: string | null;
  happened_on: string;
  from_level: MasteryLevel | null;
  to_level: MasteryLevel;
  error_type: ErrorType | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

// ---------------------------------------------------------------------------
// Dates (date-only strings, YYYY-MM-DD, compared lexically)

export function addDays(dateKey: string, days: number) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  const a = Date.UTC(
    ...(from.split("-").map(Number) as [number, number, number])
  );
  const b = Date.UTC(
    ...(to.split("-").map(Number) as [number, number, number])
  );
  return Math.round((b - a) / 86_400_000);
}

/** Minimum gap before a retest counts as delayed retrieval. */
export const MIN_RETENTION_GAP_DAYS = 2;

/**
 * Delayed retest spacing: once a topic is independent, check it again after
 * a gap that grows as the evidence gets stronger. Below independent the topic
 * is still in active work, so no retest is scheduled.
 */
export function retestDateFor(
  level: MasteryLevel,
  fromDate: string
): string | null {
  if (level === 4) return addDays(fromDate, 3);
  if (level === 5) return addDays(fromDate, 7);
  if (level === 6) return addDays(fromDate, 21);
  return null;
}

/**
 * Returns why a level change isn't supported by evidence, or null.
 * Retained (6) needs an earlier independent result at least
 * MIN_RETENTION_GAP_DAYS before, since a solution repeated right after an
 * explanation is weak evidence.
 */
export function validateLevelChange(
  topic: Pick<StudyTopicRow, "mastery_level" | "last_evidence_on">,
  toLevel: MasteryLevel,
  onDate: string
): string | null {
  if (toLevel === 6) {
    if (topic.mastery_level < 4 || !topic.last_evidence_on) {
      return "Retained means reproducing it independently after a delay. Log it as independent first.";
    }
    const gap = daysBetween(topic.last_evidence_on, onDate);
    if (gap < MIN_RETENTION_GAP_DAYS) {
      return `Retained needs at least ${MIN_RETENTION_GAP_DAYS} days since the last independent result (${topic.last_evidence_on}).`;
    }
  }
  return null;
}

/** The topic fields and history event for a level change. */
export function applyLevelChange(
  topic: Pick<StudyTopicRow, "id" | "mastery_level" | "last_evidence_on">,
  toLevel: MasteryLevel,
  onDate: string,
  extra: {
    errorType?: ErrorType | null;
    note?: string | null;
    sessionId?: string | null;
  } = {}
) {
  return {
    topic: {
      mastery_level: toLevel,
      retest_on: retestDateFor(toLevel, onDate),
      last_evidence_on: toLevel >= 4 ? onDate : topic.last_evidence_on,
    },
    event: {
      topic_id: topic.id,
      session_id: extra.sessionId ?? null,
      happened_on: onDate,
      from_level: topic.mastery_level,
      to_level: toLevel,
      error_type: extra.errorType ?? null,
      note: extra.note?.trim() || null,
    },
  };
}

// ---------------------------------------------------------------------------
// Reading the record

export function describeSessionResult(
  s: Pick<
    StudySessionRow,
    "solved_independently" | "solved_with_hints" | "needed_explanation"
  >
) {
  const parts = [
    s.solved_independently ? `${s.solved_independently} on my own` : null,
    s.solved_with_hints ? `${s.solved_with_hints} with hints` : null,
    s.needed_explanation
      ? `${s.needed_explanation} after an explanation`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "No problems logged";
}

export function sortSessions(sessions: StudySessionRow[]) {
  return [...sessions].sort((a, b) =>
    a.session_date === b.session_date
      ? b.created_at.localeCompare(a.created_at)
      : b.session_date.localeCompare(a.session_date)
  );
}

/** The latest continuation record, preferring one for the same exam. */
export function latestContinuation(
  sessions: StudySessionRow[],
  examId?: string | null
) {
  const withRecord = sortSessions(sessions).filter(s =>
    s.continuation_record?.trim()
  );
  return (
    (examId ? withRecord.find(s => s.exam_id === examId) : null) ??
    withRecord[0] ??
    null
  );
}

export type ErrorPattern = {
  type: ErrorType;
  label: string;
  sessions: number;
  lastSeen: string;
  fix: string;
};

/** Error types across sessions, most frequent first. Two or more sessions = recurring. */
export function errorPatterns(sessions: StudySessionRow[]): ErrorPattern[] {
  const byType = new Map<ErrorType, { sessions: number; lastSeen: string }>();
  for (const s of sessions) {
    for (const type of new Set(s.error_types)) {
      const current = byType.get(type);
      byType.set(type, {
        sessions: (current?.sessions ?? 0) + 1,
        lastSeen:
          current && current.lastSeen > s.session_date
            ? current.lastSeen
            : s.session_date,
      });
    }
  }
  return [...byType.entries()]
    .map(([type, v]) => {
      const meta = ERROR_TYPES.find(e => e.value === type);
      return { type, label: meta?.label ?? type, fix: meta?.fix ?? "", ...v };
    })
    .sort(
      (a, b) => b.sessions - a.sessions || b.lastSeen.localeCompare(a.lastSeen)
    );
}

export type TopicPriority = { topic: StudyTopicRow; reason: string };

/**
 * What to study next (§10). Due retests first, then topics that can't yet be
 * done independently, with professor emphasis and prerequisite knowledge
 * pulled forward. Topics with demonstrated mastery and no retest due drop
 * out.
 */
export function studyPriorities(
  topics: StudyTopicRow[],
  today: string
): TopicPriority[] {
  const due: TopicPriority[] = [];
  const notIndependent: (TopicPriority & { weight: number })[] = [];
  for (const topic of topics) {
    if (topic.retest_on && topic.retest_on <= today) {
      const late = daysBetween(topic.retest_on, today);
      due.push({
        topic,
        reason:
          late > 0
            ? `Delayed retest overdue by ${late} day${late === 1 ? "" : "s"}`
            : "Delayed retest due today",
      });
    } else if (topic.mastery_level < 4) {
      const flags = [
        topic.prerequisite ? "prerequisite for other topics" : null,
        topic.emphasized ? "professor emphasized" : null,
      ].filter(Boolean);
      notIndependent.push({
        topic,
        weight: (topic.prerequisite ? 2 : 0) + (topic.emphasized ? 1 : 0),
        reason: `${MASTERY_LEVELS[topic.mastery_level].label}, not yet independent${flags.length ? `; ${flags.join(", ")}` : ""}`,
      });
    }
  }
  due.sort((a, b) =>
    (a.topic.retest_on ?? "").localeCompare(b.topic.retest_on ?? "")
  );
  notIndependent.sort(
    (a, b) =>
      b.weight - a.weight || a.topic.mastery_level - b.topic.mastery_level
  );
  return [
    ...due,
    ...notIndependent.map(({ topic, reason }) => ({ topic, reason })),
  ];
}

export function upcomingRetests(topics: StudyTopicRow[], today: string) {
  return topics
    .filter(t => t.retest_on && t.retest_on > today)
    .sort((a, b) => (a.retest_on ?? "").localeCompare(b.retest_on ?? ""));
}

export function examCountdown(
  exam: Pick<StudyExamRow, "exam_date" | "status">,
  today: string
) {
  if (exam.status === "taken") return "Taken";
  if (!exam.exam_date) return "No date yet";
  const days = daysBetween(today, exam.exam_date);
  if (days < 0)
    return `${-days} day${days === -1 ? "" : "s"} ago, not debriefed`;
  if (days === 0) return "Today";
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

/** Counts topics at each mastery level, for a plain distribution (not a score). */
export function masteryDistribution(topics: StudyTopicRow[]) {
  return MASTERY_LEVELS.map(m => ({
    ...m,
    count: topics.filter(t => t.mastery_level === m.level).length,
  }));
}

// ---------------------------------------------------------------------------
// §15 / §16: the prompt that opens the next AI study session

export const CONTINUATION_RECORD_FORMAT = [
  "CONTINUATION RECORD",
  "- Study document version:",
  "- Mode:",
  "- Problems attempted (by ID):",
  "- Solved without assistance:",
  "- Needed hints (which rung of the assistance ladder):",
  "- Needed a full explanation:",
  "- Error types seen (knowledge gap, misconception, recognition, method, calculation, interpretation, reading, recall, transfer, confidence):",
  "- Outstanding misconceptions:",
  "- Unresolved questions:",
  "- Topics and their level (unassessed, introduced, recognized, assisted, independent, transferable, retained):",
  "- Problems needing a delayed retest:",
  "- Start next session with:",
].join("\n");

export function buildStudySessionPrompt(input: {
  courseName: string;
  professor: string | null;
  mode: StudyMode;
  exam?: Pick<StudyExamRow, "title" | "exam_date"> | null;
  docVersion?: DocVersion | null;
  continuation?: string | null;
  priorities?: TopicPriority[];
  patterns?: ErrorPattern[];
}) {
  const mode = STUDY_MODES.find(m => m.value === input.mode) ?? STUDY_MODES[1];
  const professor = input.professor?.trim() || "my professor";
  const priorities = (input.priorities ?? []).slice(0, 8);
  const recurring = (input.patterns ?? [])
    .filter(p => p.sessions >= 2)
    .slice(0, 5);

  return [
    `Use the attached master study document${input.docVersion ? ` (${input.docVersion.toUpperCase()})` : ""} for ${input.courseName}${input.exam ? `, preparing for ${input.exam.title}${input.exam.exam_date ? ` on ${input.exam.exam_date}` : ""}` : ""}, as the primary instructional context for this session.`,
    "",
    `Your objective is to develop and verify my independent understanding, especially my ability to solve the actual problems ${professor} provided.`,
    "",
    `This session's mode: ${mode.label}. ${mode.behavior}`,
    "",
    "Throughout:",
    "- Present questions one at a time. Prioritize original professor-provided problems and let me attempt before any explanation or solution.",
    "- Examine my reasoning, not just my final answer. A correct answer from incorrect reasoning is not mastery.",
    "- Classify each mistake: knowledge gap, misconception, recognition, method, calculation, interpretation, reading, recall, transfer or confidence error.",
    "- Give the smallest useful intervention, then send me back to the original problem.",
    "- Do not mistake recognition, agreement, familiarity or assisted completion for independent mastery.",
    "- Once I solve an original problem, build variations that test the same principle, then unfamiliar applications.",
    "- Keep professor-provided material distinct from AI-generated material. Acknowledge uncertainty instead of inventing certainty.",
    "- Be demanding, analytical and precise. Challenge incorrect reasoning even when my final answer happens to be correct.",
    ...(input.continuation?.trim()
      ? [
          "",
          "Here is the continuation record from my last session. Pick up from it:",
          input.continuation.trim(),
        ]
      : [
          "",
          "There is no earlier continuation record. Start by finding out what I already know.",
        ]),
    ...(priorities.length
      ? [
          "",
          "Life OS says these topics need attention now:",
          ...priorities.map(p => `- ${p.topic.name}: ${p.reason}`),
        ]
      : []),
    ...(recurring.length
      ? [
          "",
          "Error types that keep recurring across my sessions:",
          ...recurring.map(
            p =>
              `- ${p.label} (${p.sessions} sessions). Usual fix: ${p.fix.toLowerCase()}`
          ),
        ]
      : []),
    "",
    "When I say we're done, end with a continuation record in exactly this format so I can carry it into the next session:",
    CONTINUATION_RECORD_FORMAT,
  ].join("\n");
}
