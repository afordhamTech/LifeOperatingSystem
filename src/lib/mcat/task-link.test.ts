import { describe, expect, test } from "vitest";
import { rowToTask, taskToRow, type UniversalTaskRow } from "@/lib/lifeee-persistence";
import { makeTask, normalizeTask } from "@/lib/task-system";

describe("universal task ↔ MCAT occurrence link (spec §7)", () => {
  test("makeTask and normalizeTask keep mcat_occurrence_id", () => {
    expect(makeTask({ title: "Study", mcat_occurrence_id: "occ-1" }).mcat_occurrence_id).toBe("occ-1");
    expect(normalizeTask({ title: "Study", mcat_occurrence_id: "occ-1" }).mcat_occurrence_id).toBe("occ-1");
    expect(makeTask({ title: "Laundry" }).mcat_occurrence_id).toBeNull();
  });

  test("taskToRow sends mcat_occurrence_id only when the task has one", () => {
    // Non-MCAT saves must not reference the column, so the Daily OS keeps
    // working before the MCAT migration is applied.
    expect(taskToRow("user-1", makeTask({ title: "Laundry" }), 5)).not.toHaveProperty("mcat_occurrence_id");
    expect(taskToRow("user-1", makeTask({ title: "Study", mcat_occurrence_id: "occ-1" }), 5).mcat_occurrence_id).toBe("occ-1");
  });

  test("rowToTask reads mcat_occurrence_id back", () => {
    const row = taskToRow("user-1", makeTask({ title: "Study", mcat_occurrence_id: "occ-1" }), 5);
    const task = rowToTask({ ...row, created_at: "2026-06-01T00:00:00Z", updated_at: "2026-06-01T00:00:00Z" } as UniversalTaskRow);
    expect(task.mcat_occurrence_id).toBe("occ-1");
  });
});
