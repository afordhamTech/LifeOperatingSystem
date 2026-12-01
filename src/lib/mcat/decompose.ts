// One-time decomposition of the legacy mcat_foundation_states.state blob into
// rows for the four normalized tables (spec §4.5, §15.9). Pure. Rows the
// tables cannot store (no date, no topic) are skipped and counted; counts the
// CHECK constraints would reject (correct > attempted) are clamped, so one
// bad blob row can never abort the whole migration.
import { getSeedMcatTopics, type McatFoundationState, type McatTopic } from "@/lib/mcat/foundation";
import { topicToProgressRow } from "@/lib/mcat/progress";
import type { McatTopicProgressRow } from "@/lib/mcat/types";

export type DecomposedSessionRow = {
  occurrence_id: null;
  date: string;
  topic_id: string;
  minutes: number;
  questions_attempted: number;
  questions_correct: number;
  confidence_before: number | null;
  confidence_after: number | null;
  mistake_types: string[];
  notes: string | null;
  flashcards_made: number;
};

export type DecomposedErrorRow = {
  date: string;
  topic_id: string;
  type: string;
  note: string | null;
  resolved: boolean;
};

export type DecomposedCarsRow = {
  date: string;
  passages: number;
  questions_attempted: number;
  questions_correct: number;
  error_types: string[];
  minutes: number;
};

export type DecomposedFoundationState = {
  topics: McatTopicProgressRow[];
  sessions: DecomposedSessionRow[];
  errors: DecomposedErrorRow[];
  carsEntries: DecomposedCarsRow[];
  skipped: { sessions: number; errors: number; carsEntries: number };
};

const MUTABLE_TOPIC_KEYS: (keyof McatTopic)[] = [
  "status", "weakness", "retestUrgency", "questionsAttempted", "questionsCorrect",
  "explanationConfidence", "retestSuccess", "flashcardsDue", "lastReviewed",
  "lastRetested", "nextReviewDate", "intervalDays", "easeFactor", "lastReviewedAt",
];

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function dateKey(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function confidence(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function correctWithin(correct: unknown, attempted: number): number {
  return Math.min(count(correct), attempted);
}

// A topic migrates when ANY mutable field differs from its code-seed default.
function topicRow(topic: McatTopic): McatTopicProgressRow {
  const row = topicToProgressRow(topic);
  const attempted = count(row.questions_attempted);
  return {
    ...row,
    questions_attempted: attempted,
    questions_correct: correctWithin(row.questions_correct, attempted),
    flashcards_due: count(row.flashcards_due),
    interval_days: count(row.interval_days),
  };
}

export function decomposeFoundationState(state: McatFoundationState): DecomposedFoundationState {
  const seedById = new Map(getSeedMcatTopics().map((topic) => [topic.id, topic]));
  const skipped = { sessions: 0, errors: 0, carsEntries: 0 };

  const topics = state.topics
    .filter((topic) => {
      const seed = seedById.get(topic.id);
      return seed ? MUTABLE_TOPIC_KEYS.some((key) => topic[key] !== seed[key]) : false;
    })
    .map(topicRow);

  const sessions: DecomposedSessionRow[] = [];
  for (const raw of state.sessions as unknown[]) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const date = dateKey(s.date);
    const topicId = text(s.topicId);
    if (!date || !topicId) {
      skipped.sessions += 1;
      continue;
    }
    const attempted = count(s.questionsAttempted);
    sessions.push({
      occurrence_id: null, // historical sessions predate the plan-day link
      date,
      topic_id: topicId,
      minutes: count(s.minutes),
      questions_attempted: attempted,
      questions_correct: correctWithin(s.questionsCorrect, attempted),
      confidence_before: confidence(s.confidenceBefore),
      confidence_after: confidence(s.confidenceAfter),
      mistake_types: stringList(s.mistakeTypes),
      notes: text(s.notes),
      flashcards_made: count(s.flashcardsMade),
    });
  }

  const errors: DecomposedErrorRow[] = [];
  for (const raw of state.errors as unknown[]) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const date = dateKey(e.date);
    const topicId = text(e.topicId);
    const type = text(e.type);
    if (!date || !topicId || !type) {
      skipped.errors += 1;
      continue;
    }
    errors.push({ date, topic_id: topicId, type, note: text(e.note), resolved: e.resolved === true });
  }

  const carsEntries: DecomposedCarsRow[] = [];
  for (const raw of state.carsEntries as unknown[]) {
    const c = (raw ?? {}) as Record<string, unknown>;
    const date = dateKey(c.date);
    if (!date) {
      skipped.carsEntries += 1;
      continue;
    }
    const attempted = count(c.questionsAttempted);
    carsEntries.push({
      date,
      passages: count(c.passages),
      questions_attempted: attempted,
      questions_correct: correctWithin(c.questionsCorrect, attempted),
      error_types: stringList(c.errorTypes),
      minutes: count(c.minutes),
    });
  }

  return { topics, sessions, errors, carsEntries, skipped };
}
