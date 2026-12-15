import { describe, expect, test } from "vitest";
import { getSeedMcatTopics } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { buildMcatPromptBlock, fillMcatTutorPrompt, fillMcatWeeklyReviewPrompt } from "./prompt-export";
import { getMcatControlCenterSnapshot } from "./snapshot";
import type { McatSnapshotInput } from "./types";

function snap(over: Partial<McatSnapshotInput> = {}) {
  return getMcatControlCenterSnapshot({
    today: "2026-06-03", topics: getSeedMcatTopics(), sessions: [], errors: [], carsEntries: [],
    planInstance: null, occurrences: [], tasks: [], hasActiveSession: false, ...over,
  });
}

const onTrack = () => {
  const days = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" })
    .map((d, i) => (i < 2 ? { ...d, status: "completed" as const, completed_at: "2026-06-02T20:00:00Z" } : d));
  return snap({ occurrences: days });
};

describe("buildMcatPromptBlock (spec §7, §14.7)", () => {
  test("a critical failure produces the explicit unavailable line, never a made-up status", () => {
    expect(buildMcatPromptBlock({ snapshot: onTrack(), status: "error", failedQueries: [] })).toBe(
      "MCAT context unavailable — plan data failed to load; do not assume MCAT status.",
    );
  });

  test("signed out or still loading → no block at all", () => {
    expect(buildMcatPromptBlock({ snapshot: null, status: "unauthenticated", failedQueries: [] })).toBeUndefined();
    expect(buildMcatPromptBlock({ snapshot: null, status: "loading", failedQueries: [] })).toBeUndefined();
  });

  test("ready → plan day, behind count, today's command, and the logging backlog", () => {
    const block = buildMcatPromptBlock({ snapshot: onTrack(), status: "ready", failedQueries: [] }) ?? "";
    expect(block).toMatch(/Phase 0 day 3\/70 \(week 1\)/);
    expect(block).toMatch(/0 days behind/);
    expect(block).toMatch(/Today: /);
    expect(block).toMatch(/Needs logging: 2/);
  });

  test("a stale plan says so", () => {
    const days = generateMcatPhase0PlanOccurrences("2026-05-01", { today: "2026-05-01", planInstanceId: "plan-1" });
    const block = buildMcatPromptBlock({ snapshot: snap({ occurrences: days }), status: "ready", failedQueries: [] }) ?? "";
    expect(block).toMatch(/33 days behind/);
    expect(block).toMatch(/again from today/);
  });

  test("partial and stale data carry a warning naming what is missing", () => {
    expect(buildMcatPromptBlock({ snapshot: onTrack(), status: "partial", failedQueries: ["errors"] })).toMatch(/partial: errors unavailable/);
    expect(buildMcatPromptBlock({ snapshot: onTrack(), status: "stale", failedQueries: [] })).toMatch(/stale:/);
  });
});

/** Field lines whose value is empty, e.g. "Accuracy:" with nothing after it. */
function blankFields(text: string, labels: string[]): string[] {
  return labels.filter((label) => new RegExp(`^${label}:\\s*$`, "m").test(text) || !text.includes(`${label}:`));
}

describe("prompt fillers", () => {
  test("the weekly review is filled with real numbers and leaves no blank labels", () => {
    const s = snap({
      sessions: [{
        id: "s", date: "2026-06-02", topicId: getSeedMcatTopics()[0].id, minutes: 45, questionsAttempted: 10,
        questionsCorrect: 7, confidenceBefore: 4, confidenceAfter: 6, mistakeTypes: ["Concept gap"], notes: "",
        flashcardsMade: 3, occurrenceId: null,
      }],
    });
    const text = fillMcatWeeklyReviewPrompt(s);
    expect(text).toMatch(/Minutes studied: 45/);
    expect(text).toMatch(/Accuracy: 70%/);
    expect(text).toMatch(/Mistake types: Concept gap ×1/);
    expect(blankFields(text, [
      "Topics studied", "Sessions completed", "Minutes studied", "Questions attempted", "Questions correct",
      "Accuracy", "Mistake types", "CARS passages", "Flashcards made", "Retests completed", "Topics still weak",
    ])).toEqual([]);
    expect(text).toMatch(/Create a 5 to 7 hour MCAT foundation schedule\./);
  });

  test("the tutor prompt is filled for the chosen topic", () => {
    const topic = { ...getSeedMcatTopics()[0], questionsAttempted: 12, questionsCorrect: 9 };
    const text = fillMcatTutorPrompt(snap({ topics: [topic, ...getSeedMcatTopics().slice(1)] }), topic.id);
    expect(text).toMatch(new RegExp(`Today's topic: ${topic.title}`));
    expect(text).toMatch(/Questions attempted: 12/);
    expect(blankFields(text, [
      "Today's topic", "Current status", "Priority label", "Questions attempted", "Questions correct",
      "Mistake types", "Confidence after", "Notes",
    ])).toEqual([]);
    // Confidence before is no longer asked for, so it appears only when an older session has it.
    expect(text).not.toMatch(/Confidence before/);
  });

  test("the tutor prompt keeps an older session's confidence before", () => {
    const topic = getSeedMcatTopics()[0];
    const text = fillMcatTutorPrompt(
      snap({
        sessions: [{
          id: "s", date: "2026-06-02", topicId: topic.id, minutes: 30, questionsAttempted: 5,
          questionsCorrect: 4, confidenceBefore: 3, confidenceAfter: 6, mistakeTypes: [], notes: "",
          flashcardsMade: 0, occurrenceId: null,
        }],
      }),
      topic.id,
    );
    expect(text).toMatch(/Confidence before: 3\/10/);
    expect(text).toMatch(/Confidence after: 6\/10/);
  });
});
