// How logging a session or an error changes a topic's progress. Ported from
// the legacy page's formulas (spec §15.3), with two corrections: a session
// with no questions is no evidence of weakness, and weakness is capped at 10.
import type { McatTopic, McatTopicStatus } from "@/lib/mcat/foundation";
import type { McatTopicProgressRow } from "@/lib/mcat/types";

export type McatSessionOutcome = {
  questionsAttempted: number;
  questionsCorrect: number;
  flashcardsMade: number;
  /** 1–10, or null when the user left it blank. */
  confidenceAfter: number | null;
};

export function nextStatusAfterSession(
  input: Pick<McatSessionOutcome, "questionsAttempted" | "questionsCorrect" | "confidenceAfter">,
  current: McatTopicStatus,
): McatTopicStatus {
  // Without a confidence rating there is no signal to move the status, except
  // that studying a never-studied topic means it is now being learned.
  if (input.confidenceAfter == null) return current === "Not learned yet" ? "Learning now" : current;
  const accuracy = input.questionsAttempted > 0 ? input.questionsCorrect / input.questionsAttempted : 0;
  if (accuracy >= 0.85 && input.confidenceAfter >= 8) return "Practice ready";
  if (accuracy >= 0.7 && input.confidenceAfter >= 6) return "Practiced";
  if (input.confidenceAfter >= 5) return "Reviewed";
  return "Learning now";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * `studiedOn` is the day the session counts toward. A late log for an earlier
 * day never moves `lastReviewed` backwards past a later review.
 */
export function applySessionToTopic(topic: McatTopic, outcome: McatSessionOutcome, studiedOn: string): McatTopic {
  const attempted = Math.max(0, Math.floor(outcome.questionsAttempted));
  const correct = Math.min(Math.max(0, Math.floor(outcome.questionsCorrect)), attempted);
  const hasQuestions = attempted > 0;
  const accuracy = hasQuestions ? correct / attempted : 0;
  return {
    ...topic,
    status: nextStatusAfterSession(
      { questionsAttempted: attempted, questionsCorrect: correct, confidenceAfter: outcome.confidenceAfter },
      topic.status,
    ),
    questionsAttempted: topic.questionsAttempted + attempted,
    questionsCorrect: topic.questionsCorrect + correct,
    explanationConfidence: outcome.confidenceAfter ?? topic.explanationConfidence,
    weakness: hasQuestions ? clamp(topic.weakness + (accuracy < 0.6 ? 1 : -0.5), 1, 10) : topic.weakness,
    retestUrgency: hasQuestions ? Math.min(10, topic.retestUrgency + (accuracy < 0.7 ? 1 : 0)) : topic.retestUrgency,
    flashcardsDue: topic.flashcardsDue + Math.max(0, Math.floor(outcome.flashcardsMade)),
    lastReviewed: topic.lastReviewed && topic.lastReviewed > studiedOn ? topic.lastReviewed : studiedOn,
  };
}

export function applyErrorToTopic(topic: McatTopic): McatTopic {
  return {
    ...topic,
    status: topic.status === "Not learned yet" ? "Learning now" : topic.status,
    weakness: Math.min(10, topic.weakness + 1),
    retestUrgency: Math.min(10, topic.retestUrgency + 1),
  };
}

export function topicToProgressRow(topic: McatTopic): McatTopicProgressRow {
  return {
    topic_id: topic.id,
    status: topic.status,
    weakness: topic.weakness,
    retest_urgency: topic.retestUrgency,
    questions_attempted: topic.questionsAttempted,
    questions_correct: topic.questionsCorrect,
    explanation_confidence: topic.explanationConfidence,
    retest_success: topic.retestSuccess,
    flashcards_due: topic.flashcardsDue,
    last_reviewed: topic.lastReviewed,
    last_retested: topic.lastRetested,
    next_review_date: topic.nextReviewDate,
    interval_days: topic.intervalDays,
    ease_factor: topic.easeFactor,
    last_reviewed_at: topic.lastReviewedAt,
  };
}
