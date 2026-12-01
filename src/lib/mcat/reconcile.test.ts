import { describe, expect, test } from "vitest";
import { makeTask } from "@/lib/task-system";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { findOccurrencesToReconcile } from "./reconcile";

const days = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" });

describe("Daily OS completion reconciliation (spec §14.1 row 9, §15.4)", () => {
  test("an open day whose task is done is completed with the task's completion time", () => {
    const linked = makeTask({ title: "A", status: "done", completed_at: "2026-06-01T18:00:00Z" });
    const byOccurrence = makeTask({ title: "B", status: "done", completed_at: null, mcat_occurrence_id: days[1].id });
    const occurrences = [
      { ...days[0], status: "in_progress" as const, linked_task_id: linked.id },
      { ...days[1], status: "available" as const },
    ];
    expect(findOccurrencesToReconcile(occurrences, [linked, byOccurrence])).toEqual([
      { occurrenceId: days[0].id, completedAt: "2026-06-01T18:00:00Z" },
      { occurrenceId: days[1].id, completedAt: null },
    ]);
  });

  test("ignores days already completed or skipped, and tasks that are not done", () => {
    const done = makeTask({ title: "A", status: "done", mcat_occurrence_id: days[0].id });
    const open = makeTask({ title: "B", status: "today", mcat_occurrence_id: days[2].id });
    const occurrences = [
      { ...days[0], status: "completed" as const },
      { ...days[1], status: "skipped" as const, linked_task_id: done.id },
      { ...days[2], status: "in_progress" as const },
    ];
    expect(findOccurrencesToReconcile(occurrences, [done, open])).toEqual([]);
  });
});
