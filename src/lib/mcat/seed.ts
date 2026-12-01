// The payload for seeding (or restarting) the 70-day Phase 0 plan.
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import { generateMcatPhase0PlanOccurrences } from "@/lib/mcat/plan";
import type { McatPlanInstance, McatSeedPayload } from "@/lib/mcat/types";

export function buildSeedPayload(seedStartDate: string): McatSeedPayload {
  const occurrences = generateMcatPhase0PlanOccurrences(seedStartDate, {
    today: seedStartDate,
    planInstanceId: null, // the RPC assigns the real plan instance
  }).sort((a, b) => a.template_day_index - b.template_day_index);
  return {
    templateKey: MCAT_PHASE_0_TEMPLATE.template_key,
    phaseName: MCAT_PHASE_0_TEMPLATE.phase_name,
    seedStartDate,
    // The template's own calendar math (UTC on both ends) is DST-safe, so the
    // last day's date is the end date.
    seedEndDate: occurrences.at(-1)?.planned_date ?? seedStartDate,
    totalPlannedMinutes: MCAT_PHASE_0_TEMPLATE.total_planned_minutes,
    occurrences: occurrences.map((o) => ({
      template_day_index: o.template_day_index,
      template_week_index: o.template_week_index,
      planned_date: o.planned_date,
      learning_type: o.learning_type,
      topic: o.topic,
      title: o.title,
      description: o.description,
      estimated_minutes: o.estimated_minutes,
      generated_from: o.generated_from,
    })),
  };
}

/** Resuming a partial seed keeps the existing plan's dates (spec §9 #9). */
export function seedStartFor(planInstance: McatPlanInstance | null, today: string): string {
  return planInstance?.seed_start_date ?? today;
}
