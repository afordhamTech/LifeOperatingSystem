import { describe, expect, it } from "vitest";
import {
  addDays,
  applyLevelChange,
  buildStudySessionPrompt,
  describeSessionResult,
  errorPatterns,
  examCountdown,
  latestContinuation,
  retestDateFor,
  studyPriorities,
  validateLevelChange,
  type StudySessionRow,
  type StudyTopicRow,
} from "./study-tracking";

const stamp = {
  user_id: "u1",
  course_id: "c1",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function session(
  p: Partial<StudySessionRow> & Pick<StudySessionRow, "id" | "session_date">
): StudySessionRow {
  return {
    exam_id: null,
    minutes: null,
    mode: "diagnostic",
    ai_used: true,
    doc_version: null,
    solved_independently: 0,
    solved_with_hints: 0,
    needed_explanation: 0,
    error_types: [],
    continuation_record: null,
    ...stamp,
    ...p,
  };
}

function topic(
  p: Partial<StudyTopicRow> & Pick<StudyTopicRow, "id" | "name">
): StudyTopicRow {
  return {
    exam_id: null,
    unit: null,
    mastery_level: 0,
    emphasized: false,
    prerequisite: false,
    retest_on: null,
    last_evidence_on: null,
    notes: null,
    ...stamp,
    ...p,
  };
}

describe("dates and retests", () => {
  it("adds days across month ends", () => {
    expect(addDays("2026-11-30", 3)).toBe("2026-12-03");
  });
  it("only schedules retests once a topic is independent, spacing them out as evidence grows", () => {
    expect(retestDateFor(3, "2026-12-01")).toBeNull();
    expect(retestDateFor(4, "2026-12-01")).toBe("2026-12-04");
    expect(retestDateFor(5, "2026-12-01")).toBe("2026-12-08");
    expect(retestDateFor(6, "2026-12-01")).toBe("2026-12-22");
  });
});

describe("mastery level changes", () => {
  it("won't mark retained without an earlier independent result after a delay", () => {
    expect(
      validateLevelChange(
        { mastery_level: 3, last_evidence_on: null },
        6,
        "2026-12-05"
      )
    ).toMatch(/independent first/);
    expect(
      validateLevelChange(
        { mastery_level: 4, last_evidence_on: "2026-12-04" },
        6,
        "2026-12-05"
      )
    ).toMatch(/2 days/);
    expect(
      validateLevelChange(
        { mastery_level: 4, last_evidence_on: "2026-12-01" },
        6,
        "2026-12-05"
      )
    ).toBeNull();
    expect(
      validateLevelChange(
        { mastery_level: 0, last_evidence_on: null },
        3,
        "2026-12-05"
      )
    ).toBeNull();
  });

  it("records the history event and moves evidence and retest dates", () => {
    const change = applyLevelChange(
      { id: "t1", mastery_level: 3, last_evidence_on: null },
      4,
      "2026-12-02",
      {
        errorType: "recall",
        note: " needed one hint before ",
      }
    );
    expect(change.topic).toEqual({
      mastery_level: 4,
      retest_on: "2026-12-05",
      last_evidence_on: "2026-12-02",
    });
    expect(change.event).toMatchObject({
      from_level: 3,
      to_level: 4,
      error_type: "recall",
      note: "needed one hint before",
    });

    const drop = applyLevelChange(
      { id: "t1", mastery_level: 4, last_evidence_on: "2026-12-02" },
      3,
      "2026-12-06"
    );
    expect(drop.topic).toEqual({
      mastery_level: 3,
      retest_on: null,
      last_evidence_on: "2026-12-02",
    });
  });
});

describe("reading the record", () => {
  it("describes how much help was needed", () => {
    expect(
      describeSessionResult({
        solved_independently: 3,
        solved_with_hints: 2,
        needed_explanation: 0,
      })
    ).toBe("3 on my own, 2 with hints");
    expect(
      describeSessionResult({
        solved_independently: 0,
        solved_with_hints: 0,
        needed_explanation: 0,
      })
    ).toBe("No problems logged");
  });

  it("finds the latest continuation record, preferring the same exam", () => {
    const sessions = [
      session({
        id: "a",
        session_date: "2026-12-01",
        exam_id: "e1",
        continuation_record: "exam 1 record",
      }),
      session({
        id: "b",
        session_date: "2026-12-03",
        exam_id: "e2",
        continuation_record: "exam 2 record",
      }),
      session({
        id: "c",
        session_date: "2026-12-04",
        continuation_record: "  ",
      }),
    ];
    expect(latestContinuation(sessions)?.id).toBe("b");
    expect(latestContinuation(sessions, "e1")?.id).toBe("a");
  });

  it("counts error types per session and orders by recurrence", () => {
    const patterns = errorPatterns([
      session({
        id: "a",
        session_date: "2026-12-01",
        error_types: ["recall", "calculation"],
      }),
      session({ id: "b", session_date: "2026-12-03", error_types: ["recall"] }),
    ]);
    expect(patterns[0]).toMatchObject({
      type: "recall",
      sessions: 2,
      lastSeen: "2026-12-03",
    });
    expect(patterns[1]).toMatchObject({ type: "calculation", sessions: 1 });
  });

  it("puts due retests first, then pulls prerequisites and emphasis forward", () => {
    const priorities = studyPriorities(
      [
        topic({ id: "plain", name: "Plain", mastery_level: 2 }),
        topic({
          id: "prereq",
          name: "Prereq",
          mastery_level: 3,
          prerequisite: true,
        }),
        topic({
          id: "due",
          name: "Due",
          mastery_level: 4,
          retest_on: "2026-12-01",
        }),
        topic({
          id: "done",
          name: "Done",
          mastery_level: 5,
          retest_on: "2026-12-20",
        }),
      ],
      "2026-12-02"
    );
    expect(priorities.map(p => p.topic.id)).toEqual(["due", "prereq", "plain"]);
    expect(priorities[0].reason).toBe("Delayed retest overdue by 1 day");
  });

  it("counts down to exams", () => {
    expect(
      examCountdown(
        { exam_date: "2026-12-09", status: "upcoming" },
        "2026-12-02"
      )
    ).toBe("In 7 days");
    expect(
      examCountdown({ exam_date: null, status: "upcoming" }, "2026-12-02")
    ).toBe("No date yet");
    expect(
      examCountdown({ exam_date: "2026-12-01", status: "taken" }, "2026-12-02")
    ).toBe("Taken");
  });
});

describe("buildStudySessionPrompt", () => {
  it("carries the last continuation record, priorities and recurring errors forward", () => {
    const prompt = buildStudySessionPrompt({
      courseName: "PHYS 201",
      professor: "Dr. Kim",
      mode: "exam_simulation",
      exam: { title: "Midterm 2", exam_date: "2026-12-10" },
      docVersion: "v3",
      continuation: "Start next session with: friction on inclines",
      priorities: [
        {
          topic: topic({ id: "t", name: "Energy with friction" }),
          reason: "Delayed retest due today",
        },
      ],
      patterns: [
        {
          type: "recall",
          label: "Recall failure",
          sessions: 3,
          lastSeen: "2026-12-01",
          fix: "Spaced retrieval",
        },
      ],
    });
    expect(prompt).toContain(
      "(V3) for PHYS 201, preparing for Midterm 2 on 2026-12-10"
    );
    expect(prompt).toContain("Assistance invalidates the assessment");
    expect(prompt).toContain("friction on inclines");
    expect(prompt).toContain(
      "- Energy with friction: Delayed retest due today"
    );
    expect(prompt).toContain("Recall failure (3 sessions)");
    expect(prompt.trimEnd().endsWith("- Start next session with:")).toBe(true);
  });

  it("starts with a diagnosis when there is no earlier record", () => {
    const prompt = buildStudySessionPrompt({
      courseName: "BIO 110",
      professor: null,
      mode: "diagnostic",
    });
    expect(prompt).toContain("no earlier continuation record");
  });
});
