import { describe, expect, it } from "vitest";
import {
  buildStudyPlan,
  mergeStudyPlan,
  nextStep,
  parseStudyPlan,
  type StudyPlan,
} from "./plan";

const input = {
  id: "winter-2026",
  course: "CHM 221",
  title: "Winter practice",
  start: "2026-12-15",
  weekdays: [2, 4, 6],
  minutes: 30,
  topics: ["Bond lines", "Groups", "Acidity"],
  reviewDays: null,
};

const plan: StudyPlan = {
  schema: "life-os-study-plan/1",
  id: "bio217.2027",
  course: "BIO 217",
  title: "Exam 2",
  steps: [
    {
      id: "s1",
      title: "Transport",
      date: "2027-04-02",
      action: "Draw the membrane",
      minutes: 15,
      mode: "instruction",
    },
    {
      id: "s2",
      title: "Check",
      date: "2027-04-04",
      action: "Try it unaided",
      minutes: 10,
      mode: "independent",
    },
  ],
};
const [lesson, check] = plan.steps;
const done = { ...lesson, completedOn: "2027-04-03" };

describe("study plan import", () => {
  it("sorts dates stably without changing the input", () => {
    const raw = { ...plan, steps: [check, done, { ...lesson, id: "extra" }] };
    const parsed = parseStudyPlan(raw);
    expect(parsed.steps.map(s => s.id)).toEqual(["s1", "extra", "s2"]);
    expect(parsed.steps[0]).toEqual(done);
    expect(raw.steps[0].id).toBe("s2");
    expect(nextStep(raw)?.id).toBe("extra");
    expect(nextStep({ ...plan, steps: [done] })).toBeUndefined();
  });

  it("rejects foreign data, extra keys, duplicate IDs and out-of-range plans", () => {
    for (const change of [
      { schema: "exam-prep/1" },
      { id: "../plan" },
      { course: "  " },
      { steps: [] },
      { answers: [] },
      { questions: ["private"] },
      { steps: [lesson, lesson] },
      {
        steps: Array.from({ length: 201 }, (_, i) => ({
          ...lesson,
          id: String(i),
        })),
      },
    ])
      expect(() => parseStudyPlan({ ...plan, ...change })).toThrow();
    for (const change of [
      { date: "2027-02-29" },
      { date: "0000-01-01" },
      { completedOn: "2027-11-31" },
      { date: "2027-2-1" },
      { id: "s/1" },
      { mode: "other" },
      { minutes: -2 },
      { minutes: 0.5 },
      { minutes: 481 },
      { action: " " },
      { question: "hidden" },
      { answer: "hidden" },
      { reference: "x".repeat(241) },
    ])
      expect(() =>
        parseStudyPlan({ ...plan, steps: [{ ...lesson, ...change }] })
      ).toThrow();
  });
});

describe("building a calendar", () => {
  it("handles electives, calendar boundaries and one lesson per selected day", () => {
    const a = buildStudyPlan({
      ...input,
      course: "Modern poetry",
      topics: ["Stanzas", "Voice", "Meter"],
      start: "2028-02-28",
    });
    expect(a.steps.map(s => s.date)).toEqual([
      "2028-02-29",
      "2028-03-02",
      "2028-03-04",
    ]);
    expect(a.course).toBe("Modern poetry");
    const b = buildStudyPlan({ ...input, weekdays: [0], start: "2027-03-07" });
    expect(b.steps.map(s => s.date)).toEqual([
      "2027-03-07",
      "2027-03-14",
      "2027-03-21",
    ]);
  });

  it("reserves the first eligible free date for each delayed review", () => {
    const a = buildStudyPlan({ ...input, reviewDays: 3, end: "2026-12-29" });
    expect(a.steps.map(s => [s.date, s.mode])).toEqual([
      ["2026-12-15", "instruction"],
      ["2026-12-17", "instruction"],
      ["2026-12-19", "independent"],
      ["2026-12-22", "independent"],
      ["2026-12-24", "instruction"],
      ["2026-12-29", "independent"],
    ]);
  });

  it("fits feasible tight deadlines before asking for extra time", () => {
    const a = buildStudyPlan({
      ...input,
      weekdays: [2, 4, 5, 6],
      topics: ["A", "B"],
      reviewDays: 2,
      end: "2026-12-19",
    });
    expect(a.steps.map(s => s.date)).toEqual([
      "2026-12-15",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
    ]);
    expect(a.steps.map(s => s.mode)).toEqual([
      "instruction",
      "instruction",
      "independent",
      "independent",
    ]);
  });

  it("keeps IDs stable after rescheduling or reordering and distinguishes repeated topics", () => {
    const a = buildStudyPlan(input);
    const b = buildStudyPlan({
      ...input,
      start: "2027-01-01",
      topics: ["Groups", "Groups", "Bond lines"],
    });
    expect(b.steps[0].id).toEqual(a.steps[1].id);
    expect(b.steps[2].id).toEqual(a.steps[0].id);
    expect(b.steps[0].id).not.toEqual(b.steps[1].id);
  });

  it("never loops or silently drops an impossible lesson or review", () => {
    for (const change of [
      { weekdays: [] },
      { weekdays: [7] },
      { topics: [" "] },
      { minutes: 0 },
      { reviewDays: -1 },
      { start: "2026-02-29" },
      { end: "2026-12-12" },
      { end: "2026-12-18" },
      { reviewDays: 7, end: "2026-12-25" },
      { start: "9999-12-31" },
    ])
      expect(() => buildStudyPlan({ ...input, ...change })).toThrow();
  });
});

describe("safe plan refresh", () => {
  it("imports a schedule without transferring completion or mutating input", () => {
    const source = { ...plan, steps: [done] };
    expect(mergeStudyPlan(null, source).steps).toEqual([lesson]);
    expect(source.steps[0]).toEqual(done);
    expect(mergeStudyPlan({ ...plan, steps: [check] }, source)).toEqual(plan);
    expect(mergeStudyPlan(plan, source)).toEqual(plan);
  });

  it("updates pending steps in place, keeping completed and unlisted steps across repeated imports", () => {
    const current = { ...plan, steps: [done, check] };
    const shifted = { ...check, date: "2027-05-02", minutes: 25 };
    const draft = { ...plan, steps: [shifted] };
    const result = mergeStudyPlan(current, draft);
    expect(result.steps).toEqual([done, shifted]);
    expect(mergeStudyPlan(result, draft)).toEqual(result);
    expect(
      mergeStudyPlan(current, {
        ...plan,
        steps: [{ ...lesson, date: "2027-06-01" }],
      })
    ).toEqual(current);
  });

  it("rejects mismatched plans, other courses and completed IDs reused for different work", () => {
    const current = { ...plan, steps: [done, check] };
    for (const incoming of [
      { ...plan, id: "other" },
      { ...plan, course: "Physics" },
      { ...plan, steps: [{ ...lesson, title: "Other topic" }] },
      { ...plan, steps: [{ ...lesson, action: "New activity" }] },
    ])
      expect(() => mergeStudyPlan(current, incoming)).toThrow();
  });
});
