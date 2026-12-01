import { afterEach, describe, expect, test } from "vitest";
import { buildOccurrenceTaskPayload, localMidnightIso } from "./materialize";
import { generateMcatPhase0PlanOccurrences } from "./plan";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

function occurrence(plannedDate = "2026-06-05") {
  const [first] = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" });
  return { ...first, id: "11111111-2222-4333-8444-555555555555", planned_date: plannedDate };
}

describe("localMidnightIso", () => {
  test("is the start of the local calendar day, not UTC midnight", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(localMidnightIso("2026-06-20")).toBe("2026-06-20T07:00:00.000Z");
  });
});

describe("buildOccurrenceTaskPayload (spec §7)", () => {
  test("carries the fields the start RPC reads and the durable MCAT identity", () => {
    const occ = occurrence();
    const payload = buildOccurrenceTaskPayload(occ, "2026-06-01");
    expect(payload).toMatchObject({
      title: occ.title,
      task_type: "MCAT",
      source: "mcat_active_study",
      daily_role: "Must Do",
      priority: "high",
      consequence_level: "medium",
      mcat_occurrence_id: occ.id,
      template_key: occ.template_key,
      template_day_index: occ.template_day_index,
      template_week_index: occ.template_week_index,
    });
    expect(typeof payload.priority_score).toBe("number");
    expect(payload).not.toHaveProperty("user_id");
    expect(payload.generated_from).toMatchObject({
      mcat_occurrence_id: occ.id,
      plan_instance_id: "plan-1",
      topic: occ.topic,
      planned_date: occ.planned_date,
    });
  });

  test("a future day is due at its own local midnight", () => {
    process.env.TZ = "America/New_York";
    expect(buildOccurrenceTaskPayload(occurrence("2026-06-05"), "2026-06-01").due_date).toBe("2026-06-05T04:00:00.000Z");
  });

  test("an overdue day being done now is due today", () => {
    process.env.TZ = "America/New_York";
    expect(buildOccurrenceTaskPayload(occurrence("2026-05-20"), "2026-06-01").due_date).toBe("2026-06-01T04:00:00.000Z");
  });

  test("the task id is a UUID or left for the database to generate", () => {
    const { id } = buildOccurrenceTaskPayload(occurrence(), "2026-06-01");
    expect(id === undefined || /^[0-9a-f-]{36}$/i.test(String(id))).toBe(true);
  });
});
