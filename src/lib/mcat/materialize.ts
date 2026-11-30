// The task payload for a plan day's materialized Lifeee task (spec §7). The
// start RPC reads these fields; it forces user_id, status and source itself.
import { taskToRow } from "@/lib/lifeee-persistence";
import { makeTask } from "@/lib/task-system";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEUTRAL_ENERGY = 5; // priority_score input; the start RPC has no energy context

/** Local midnight of a YYYY-MM-DD date as an ISO instant (spec §14.3, §15.3). */
export function localMidnightIso(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00`).toISOString();
}

export function buildOccurrenceTaskPayload(occurrence: McatPlanOccurrence, today: string): Record<string, unknown> {
  // An overdue day being done now is due today, not on its missed date.
  const dueDate = occurrence.planned_date < today ? today : occurrence.planned_date;
  const task = makeTask({
    title: occurrence.title,
    description: occurrence.description ?? "",
    task_type: "MCAT",
    due_date: dueDate,
    estimated_minutes: occurrence.estimated_minutes,
    status: "today",
    daily_role: "Must Do",
    priority: "high",
    consequence_level: "medium",
    source: "mcat_active_study",
    template_key: occurrence.template_key,
    template_day_index: occurrence.template_day_index,
    template_week_index: occurrence.template_week_index,
    template_phase: MCAT_PHASE_0_TEMPLATE.phase_name,
    mcat_occurrence_id: occurrence.id,
    notes: `Phase 0 day ${occurrence.template_day_index} — from the MCAT plan.`,
    generated_from: {
      ...occurrence.generated_from,
      source: "mcat_active_study",
      mcat_occurrence_id: occurrence.id,
      plan_instance_id: occurrence.plan_instance_id,
      template_key: occurrence.template_key,
      template_day_index: occurrence.template_day_index,
      template_week_index: occurrence.template_week_index,
      learning_type: occurrence.learning_type,
      topic: occurrence.topic,
      planned_date: occurrence.planned_date,
    },
  });
  // taskToRow converts due_date to local midnight and computes priority_score.
  const payload: Record<string, unknown> = { ...taskToRow("", task, NEUTRAL_ENERGY) };
  delete payload.user_id;
  // makeTask falls back to a non-UUID id outside secure contexts; let the
  // database generate one rather than fail the uuid cast.
  if (!UUID.test(String(payload.id))) delete payload.id;
  return payload;
}
