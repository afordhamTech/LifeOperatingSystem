import { describe, expect, test } from "vitest";
import { createDefaultMcatFoundationState } from "./foundation";
import { decomposeFoundationState } from "./decompose";

describe("decomposeFoundationState (spec §4.5, §15.9)", () => {
  test("an untouched state yields no rows", () => {
    const result = decomposeFoundationState(createDefaultMcatFoundationState());
    expect(result.topics).toEqual([]);
    expect(result.sessions).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.carsEntries).toEqual([]);
    expect(result.skipped).toEqual({ sessions: 0, errors: 0, carsEntries: 0 });
  });

  test("a topic differing from its seed in any mutable field becomes a row", () => {
    const state = createDefaultMcatFoundationState();
    state.topics[0] = { ...state.topics[0], easeFactor: 2.1 };
    const result = decomposeFoundationState(state);
    expect(result.topics).toHaveLength(1);
    expect(result.topics[0]).toMatchObject({ topic_id: state.topics[0].id, ease_factor: 2.1 });
  });

  test("sessions, errors, and CARS entries map with no plan-day link", () => {
    const state = createDefaultMcatFoundationState();
    const topicId = state.topics[0].id;
    state.sessions = [{
      id: "s1", date: "2026-05-01", topicId, minutes: 35, questionsAttempted: 10, questionsCorrect: 7,
      confidenceBefore: 3, confidenceAfter: 6, mistakeTypes: ["Concept gap"], notes: "ok", flashcardsMade: 5,
    }];
    state.errors = [{ id: "e1", date: "2026-05-01", topicId, type: "Concept gap", note: "n", resolved: false }];
    state.carsEntries = [{
      id: "c1", date: "2026-05-01", passages: 1, questionsAttempted: 6, questionsCorrect: 4,
      errorTypes: ["Tone miss" as never], minutes: 12,
    }];
    const result = decomposeFoundationState(state);
    expect(result.sessions).toEqual([{
      occurrence_id: null, date: "2026-05-01", topic_id: topicId, minutes: 35, questions_attempted: 10,
      questions_correct: 7, confidence_before: 3, confidence_after: 6, mistake_types: ["Concept gap"],
      notes: "ok", flashcards_made: 5,
    }]);
    expect(result.errors).toEqual([{ date: "2026-05-01", topic_id: topicId, type: "Concept gap", note: "n", resolved: false }]);
    expect(result.carsEntries[0]).toMatchObject({ passages: 1, questions_attempted: 6, questions_correct: 4, minutes: 12 });
  });

  test("rows the tables cannot store are skipped and counted; impossible counts are clamped", () => {
    const state = createDefaultMcatFoundationState();
    const topicId = state.topics[0].id;
    state.sessions = [
      { id: "ok", date: "2026-05-02", topicId, minutes: 20, questionsAttempted: 3, questionsCorrect: 5,
        confidenceBefore: 4, confidenceAfter: 4, mistakeTypes: [], notes: "", flashcardsMade: 0 },
      { id: "no-date", topicId } as never,
    ];
    state.errors = [{ id: "no-topic", date: "2026-05-02", type: "Concept gap" } as never];
    const result = decomposeFoundationState(state);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].questions_correct).toBe(3);
    expect(result.skipped).toEqual({ sessions: 1, errors: 1, carsEntries: 0 });
  });
});
