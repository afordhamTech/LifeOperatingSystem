import { describe, expect, it } from "vitest";
import {
  buildStudyDocPrompt,
  listUnits,
  pipelineStatus,
  stageForKind,
  summarizeUnassisted,
  validateUnassistedAttempt,
  type StudyDocRow,
  type StudySourceRow,
  type UnassistedAttemptRow,
} from "./study-pipeline";

const base = {
  user_id: "u1",
  course_id: "c1",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

function source(
  partial: Partial<StudySourceRow> &
    Pick<StudySourceRow, "id" | "stage" | "kind" | "title">
): StudySourceRow {
  return {
    unit: null,
    source_date: null,
    content: null,
    link: null,
    external_ref: null,
    ...base,
    ...partial,
  };
}

function attempt(
  partial: Partial<UnassistedAttemptRow> &
    Pick<UnassistedAttemptRow, "id" | "attempted_on">
): UnassistedAttemptRow {
  return {
    unit: null,
    material: null,
    items_attempted: 10,
    items_correct: 5,
    minutes: null,
    no_ai_confirmed: true,
    broke_down: null,
    ...base,
    ...partial,
  };
}

const doc: StudyDocRow = {
  id: "d1",
  title: "Unit 3 doc",
  unit: "Unit 3",
  exam_id: null,
  version: "v1",
  body: "…",
  source_ids: [],
  synthesized_at: null,
  ...base,
};

describe("stageForKind", () => {
  it("maps Hedy and Canvas kinds to their stage", () => {
    expect(stageForKind("verbal_emphasis")).toBe("hedy");
    expect(stageForKind("exam_objectives")).toBe("canvas");
  });
});

describe("listUnits", () => {
  it("groups units case- and whitespace-insensitively and sorts numerically", () => {
    expect(
      listUnits(
        [{ unit: "Unit 10" }, { unit: "unit 2" }],
        [{ unit: "UNIT  2" }, { unit: null }]
      )
    ).toEqual(["unit 2", "Unit 10"]);
  });
});

describe("pipelineStatus", () => {
  it("walks Hedy, Canvas, doc, then unassisted practice in order", () => {
    expect(
      pipelineStatus({ sources: [], docs: [], attempts: [] }).nextMove
    ).toMatch(/Hedy/);

    const hedy = source({
      id: "s1",
      stage: "hedy",
      kind: "lecture_capture",
      title: "L1",
      unit: "Unit 3",
    });
    expect(
      pipelineStatus({ sources: [hedy], docs: [], attempts: [] }).nextMove
    ).toMatch(/Canvas/);

    const canvas = source({
      id: "s2",
      stage: "canvas",
      kind: "slides",
      title: "Slides",
      unit: "Unit 3",
    });
    expect(
      pipelineStatus({ sources: [hedy, canvas], docs: [], attempts: [] })
        .nextMove
    ).toMatch(/synthesis/);
    expect(
      pipelineStatus({ sources: [hedy, canvas], docs: [doc], attempts: [] })
        .nextMove
    ).toMatch(/no AI/);

    const result = pipelineStatus({
      sources: [hedy, canvas],
      docs: [doc],
      attempts: [
        attempt({
          id: "a1",
          attempted_on: "2026-11-20",
          unit: "Unit 3",
          broke_down: "rate laws",
        }),
      ],
    });
    expect(result.steps.every(s => s.done)).toBe(true);
    expect(result.nextMove).toContain("rate laws");
  });

  it("scopes to a unit", () => {
    const hedy = source({
      id: "s1",
      stage: "hedy",
      kind: "lecture_capture",
      title: "L1",
      unit: "Unit 3",
    });
    const status = pipelineStatus({
      sources: [hedy],
      docs: [],
      attempts: [],
      unit: "unit 4",
    });
    expect(status.hedyCount).toBe(0);
  });
});

describe("summarizeUnassisted", () => {
  it("compares the latest attempt in each unit with the one before, without scoring", () => {
    const summaries = summarizeUnassisted([
      attempt({
        id: "a1",
        attempted_on: "2026-11-10",
        unit: "Unit 3",
        items_correct: 4,
      }),
      attempt({
        id: "a2",
        attempted_on: "2026-11-20",
        unit: "unit 3",
        items_correct: 7,
      }),
      attempt({
        id: "a3",
        attempted_on: "2026-11-18",
        unit: "Unit 4",
        items_correct: 6,
      }),
    ]);
    expect(summaries).toHaveLength(2);
    expect(summaries[0].latest.id).toBe("a2");
    expect(summaries[0].change).toBe("Up from 4 of 10 last time.");
    expect(summaries[1].change).toBe("First unassisted attempt in this unit.");
  });
});

describe("validateUnassistedAttempt", () => {
  const ok = {
    unit: "",
    attemptedOn: "2026-11-30",
    material: "",
    itemsAttempted: 10,
    itemsCorrect: 6,
    minutes: null,
    noAiConfirmed: true,
    brokeDown: "",
  };
  it("requires the no-AI confirmation", () => {
    expect(validateUnassistedAttempt({ ...ok, noAiConfirmed: false })).toMatch(
      /no AI/
    );
  });
  it("rejects more correct than attempted", () => {
    expect(validateUnassistedAttempt({ ...ok, itemsCorrect: 11 })).toMatch(
      /more than attempted/
    );
  });
  it("accepts a valid attempt", () => {
    expect(validateUnassistedAttempt(ok)).toBeNull();
  });
});

describe("buildStudyDocPrompt", () => {
  const sources = [
    source({
      id: "s1",
      stage: "hedy",
      kind: "verbal_emphasis",
      title: "Will be on the exam",
      unit: "Unit 3",
      content: "Know Michaelis-Menten cold",
    }),
    source({
      id: "s2",
      stage: "hedy",
      kind: "example",
      title: "Lineweaver-Burk example",
      unit: "Unit 3",
    }),
    source({
      id: "s3",
      stage: "canvas",
      kind: "exam_objectives",
      title: "Exam 2 objectives",
      unit: "Unit 3",
    }),
    source({
      id: "s4",
      stage: "canvas",
      kind: "slides",
      title: "Unit 4 slides",
      unit: "Unit 4",
    }),
  ];

  it("orders sources by the hierarchy and scopes to the unit", () => {
    const prompt = buildStudyDocPrompt({
      course: { course_name: "BIOC 301", professor: "Dr. Lee" },
      sources,
      unit: "Unit 3",
      attempts: [
        attempt({
          id: "a1",
          attempted_on: "2026-11-20",
          unit: "Unit 3",
          broke_down: "Inhibitor types",
        }),
      ],
    });
    expect(prompt).toContain("BIOC 301, Unit 3, taught by Dr. Lee");
    // Exam instructions (tier 01) before professor examples (02) before lecture (03).
    expect(prompt.indexOf("Exam 2 objectives")).toBeLessThan(
      prompt.indexOf("Lineweaver-Burk example")
    );
    expect(prompt.indexOf("Lineweaver-Burk example")).toBeLessThan(
      prompt.indexOf("Know Michaelis-Menten cold")
    );
    expect(prompt).not.toContain("Unit 4 slides");
    expect(prompt).toContain("Inhibitor types");
  });

  it("marks empty sections instead of inventing content", () => {
    const prompt = buildStudyDocPrompt({
      course: { course_name: "CHEM 241", professor: null },
      sources: [],
    });
    expect(prompt).toContain("(none supplied)");
    expect(prompt).toContain("taught by the professor");
  });
});
