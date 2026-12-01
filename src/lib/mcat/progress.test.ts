import { describe, expect, test } from "vitest";
import { getSeedMcatTopics, type McatTopic } from "./foundation";
import { applyErrorToTopic, applySessionToTopic, nextStatusAfterSession, topicToProgressRow } from "./progress";

function topic(over: Partial<McatTopic> = {}): McatTopic {
  return { ...getSeedMcatTopics()[0], weakness: 5, retestUrgency: 3, questionsAttempted: 4, questionsCorrect: 2, flashcardsDue: 1, ...over };
}

const session = (over: Partial<Parameters<typeof applySessionToTopic>[1]> = {}) => ({
  questionsAttempted: 10,
  questionsCorrect: 9,
  flashcardsMade: 3,
  confidenceAfter: 8 as number | null,
  ...over,
});

describe("nextStatusAfterSession (legacy rule)", () => {
  test("follows the legacy accuracy/confidence thresholds", () => {
    expect(nextStatusAfterSession({ questionsAttempted: 20, questionsCorrect: 18, confidenceAfter: 8 }, "Learning now")).toBe("Practice ready");
    expect(nextStatusAfterSession({ questionsAttempted: 10, questionsCorrect: 7, confidenceAfter: 6 }, "Learning now")).toBe("Practiced");
    expect(nextStatusAfterSession({ questionsAttempted: 0, questionsCorrect: 0, confidenceAfter: 5 }, "Learning now")).toBe("Reviewed");
    expect(nextStatusAfterSession({ questionsAttempted: 10, questionsCorrect: 2, confidenceAfter: 3 }, "Practiced")).toBe("Learning now");
  });

  test("with no confidence recorded, keeps the status (but a never-studied topic becomes Learning now)", () => {
    expect(nextStatusAfterSession({ questionsAttempted: 10, questionsCorrect: 9, confidenceAfter: null }, "Practiced")).toBe("Practiced");
    expect(nextStatusAfterSession({ questionsAttempted: 0, questionsCorrect: 0, confidenceAfter: null }, "Not learned yet")).toBe("Learning now");
  });
});

describe("applySessionToTopic", () => {
  test("adds counts, sets last reviewed, and eases weakness after a strong session", () => {
    const next = applySessionToTopic(topic(), session(), "2026-06-02");
    expect(next).toMatchObject({
      questionsAttempted: 14,
      questionsCorrect: 11,
      flashcardsDue: 4,
      weakness: 4.5,
      retestUrgency: 3,
      explanationConfidence: 8,
      lastReviewed: "2026-06-02",
      status: "Practice ready",
    });
  });

  test("a weak session raises weakness and retest urgency, capped at 10", () => {
    const next = applySessionToTopic(topic({ weakness: 10, retestUrgency: 10 }), session({ questionsCorrect: 3, confidenceAfter: 4 }), "2026-06-02");
    expect(next.weakness).toBe(10);
    expect(next.retestUrgency).toBe(10);
  });

  test("a session with no questions leaves weakness and urgency alone", () => {
    const next = applySessionToTopic(topic(), session({ questionsAttempted: 0, questionsCorrect: 0 }), "2026-06-02");
    expect(next.weakness).toBe(5);
    expect(next.retestUrgency).toBe(3);
  });

  test("weakness never drops below 1", () => {
    expect(applySessionToTopic(topic({ weakness: 1 }), session(), "2026-06-02").weakness).toBe(1);
  });

  test("blank confidence keeps the previous explanation confidence", () => {
    expect(applySessionToTopic(topic({ explanationConfidence: 6 }), session({ confidenceAfter: null }), "2026-06-02").explanationConfidence).toBe(6);
  });
});

describe("applyErrorToTopic (legacy bump)", () => {
  test("raises weakness and urgency by 1 (max 10) and starts a never-studied topic", () => {
    expect(applyErrorToTopic(topic({ status: "Not learned yet", weakness: 9.5, retestUrgency: 10 }))).toMatchObject({
      status: "Learning now",
      weakness: 10,
      retestUrgency: 10,
    });
    expect(applyErrorToTopic(topic({ status: "Practiced" })).status).toBe("Practiced");
  });
});

describe("topicToProgressRow", () => {
  test("maps exactly the 14 mutable fields plus topic_id", () => {
    const row = topicToProgressRow(topic({ id: "chemical-processes-buffers", lastReviewedAt: "2026-06-02T12:00:00.000Z" }));
    expect(Object.keys(row).sort()).toEqual([
      "ease_factor", "explanation_confidence", "flashcards_due", "interval_days", "last_retested",
      "last_reviewed", "last_reviewed_at", "next_review_date", "questions_attempted", "questions_correct",
      "retest_success", "retest_urgency", "status", "topic_id", "weakness",
    ]);
    expect(row.topic_id).toBe("chemical-processes-buffers");
    expect(row.last_reviewed_at).toBe("2026-06-02T12:00:00.000Z");
  });
});
