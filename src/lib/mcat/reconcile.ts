// Daily OS → plan reconciliation (spec §14.1 row 9, §15.4). The generic task
// system knows nothing about MCAT, so when a linked task is finished from the
// Daily OS the loader advances its plan day on the next load.
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { Task } from "@/lib/task-system";

export type McatReconciliation = { occurrenceId: string; completedAt: string | null };

const OPEN_STATUSES = new Set<McatPlanOccurrence["status"]>(["planned", "available", "in_progress"]);

export function findOccurrencesToReconcile(occurrences: McatPlanOccurrence[], tasks: Task[]): McatReconciliation[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const byOccurrence = new Map(
    tasks.filter((task) => task.mcat_occurrence_id).map((task) => [task.mcat_occurrence_id as string, task]),
  );
  const result: McatReconciliation[] = [];
  for (const occurrence of occurrences) {
    if (!OPEN_STATUSES.has(occurrence.status)) continue;
    const task =
      (occurrence.linked_task_id ? byId.get(occurrence.linked_task_id) : undefined) ?? byOccurrence.get(occurrence.id);
    if (task && (task.status === "done" || task.status === "completed")) {
      result.push({ occurrenceId: occurrence.id, completedAt: task.completed_at ?? null });
    }
  }
  return result;
}
