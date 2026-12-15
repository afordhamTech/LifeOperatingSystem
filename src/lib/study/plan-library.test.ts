import { describe, it, expect } from "vitest";
import { buildStudyPlan } from "./plan";
import {
  changeLocalPlan,
  localPlans,
  packetOutline,
  portablePlan,
  studyAgenda,
  studyLink,
  sessionBrief,
} from "./plan-library";

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}
const plan = buildStudyPlan({
  id: "study",
  course: "ENG 100",
  title: "Midterm",
  topics: ["Writing", "Reading"],
  minutes: 30,
  start: "2027-01-04",
  weekdays: [1, 2],
  reviewDays: 7,
});

describe("Life OS schedule", () => {
  it("shows the earliest pending item per plan without mixing courses", () => {
    const storage = memory();
    changeLocalPlan(storage, "a", plan, null);
    changeLocalPlan(storage, "b", { ...plan, course: "PHYS 101" }, null);
    const rows = localPlans(storage);
    const done = structuredClone(plan);
    done.steps[0].completedOn = "2027-01-04";
    const saved = changeLocalPlan(storage, "a", done, rows[0].revision);
    expect(
      studyAgenda(saved, "2027-01-04", "next").map(x => x.entry.courseId)
    ).toEqual(["b", "a"]);
    const [today] = studyAgenda(saved, "2027-01-04", "day");
    expect(today.entry.courseId).toBe("b");
    expect(studyLink(today.entry, today.step)).toContain(
      "studyCourse=b&plan=study&step="
    );
    expect(portablePlan(done)).toEqual(plan);
    expect(done.steps[0].completedOn).toBe("2027-01-04");
    expect(() =>
      changeLocalPlan(storage, "a", plan, rows[0].revision, true)
    ).toThrow(/changed/);
    expect(
      changeLocalPlan(storage, "a", done, saved[0].revision, true)
    ).toHaveLength(1);
  });
  it("keeps delayed retests independent", () => {
    expect(sessionBrief(plan, plan.steps[2])).toContain("without AI");
    expect(sessionBrief(plan, plan.steps[0])).toContain("wait for my attempt");
  });
  it("selects only covered actions and page numbers for future schedules", () => {
    const outline = {
      schema: "exam-prep/1",
      course: "ENG-100",
      state: "partial",
      start: { prompt: "do not import" },
      coverage: [
        {
          action: "Compare texts",
          status: "covered",
          page: 2,
          practice_page: 18,
          key_page: 30,
          question: "private",
        },
        { action: "Missing evidence", status: "missing" },
        { action: "Skip", status: "excluded" },
      ],
    };
    const result = packetOutline(outline, "ENG 100");
    expect(result?.partial).toBe(true);
    expect([...(result?.topics ?? [])]).toEqual([
      ["Compare texts", "Guide p. 2 · Practice p. 18 · Key p. 30"],
    ]);
    expect(result?.excluded).toBe(2);
    expect(() => packetOutline(outline, "BIO 171")).toThrow(/different course/);
    expect(() =>
      packetOutline({ ...outline, state: "blocked" }, "ENG 100")
    ).toThrow(/usable/);
    expect(packetOutline(plan, "ENG 100")).toBeNull();
  });
});
