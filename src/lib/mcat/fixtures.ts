// Sample MCAT data for the dev-only preview page (/mcat/preview) and tests.
// Every scenario goes through the real snapshot builder.
import { makeTask } from "@/lib/task-system";
import { getSeedMcatTopics, type McatErrorLog, type McatSession, type McatTopic } from "@/lib/mcat/foundation";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import { generateMcatPhase0PlanOccurrences, type McatPlanOccurrence } from "@/lib/mcat/plan";
import { getMcatControlCenterSnapshot } from "@/lib/mcat/snapshot";
import type { McatControlCenterSnapshot, McatPlanInstance } from "@/lib/mcat/types";

export const MCAT_PREVIEW_SCENARIOS = {
  unseeded: "Not started",
  "on-track": "On track",
  "in-progress": "Day in progress",
  "needs-logging": "Done, needs logging",
  stale: "Far behind",
  returning: "Back after months away",
  complete: "Plan complete",
} as const;

export type McatPreviewScenario = keyof typeof MCAT_PREVIEW_SCENARIOS;

// Calendar-date arithmetic with both ends at UTC midnight (spec §14.3).
function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const BUFFERS = "chemical-processes-buffers";
const ACID_BASE = "chemical-processes-acid-base-chemistry";
const CARS_MAIN = "cars-practice-cars-main-idea";

function topics(): McatTopic[] {
  return getSeedMcatTopics().map((t) => {
    if (t.id === ACID_BASE) return { ...t, status: "Practiced", questionsAttempted: 24, questionsCorrect: 19, weakness: 4.5, lastReviewed: "2026-05-20" };
    if (t.id === BUFFERS) return { ...t, status: "Learning now", questionsAttempted: 10, questionsCorrect: 5, weakness: 8, retestUrgency: 5, flashcardsDue: 6 };
    return t;
  });
}

function session(id: string, date: string, topicId: string, minutes: number, attempted: number, correct: number, occurrenceId: string | null = null): McatSession {
  return {
    id, date, topicId, minutes, questionsAttempted: attempted, questionsCorrect: correct,
    confidenceBefore: 4, confidenceAfter: 6, mistakeTypes: correct < attempted ? ["Concept gap"] : [],
    notes: "", flashcardsMade: 3, occurrenceId,
  };
}

function error(id: string, date: string, topicId: string, type: McatErrorLog["type"], resolved = false): McatErrorLog {
  return { id, date, topicId, type, note: "Mixed up pKa and pH near the buffer region.", resolved, createdAt: `${date}T18:00:00Z` };
}

function planInstance(start: string): McatPlanInstance {
  return {
    id: "preview-plan", user_id: "preview-user", template_key: MCAT_PHASE_0_TEMPLATE.template_key,
    phase_name: MCAT_PHASE_0_TEMPLATE.phase_name, seed_start_date: start, seed_end_date: addDays(start, 69),
    total_planned_minutes: MCAT_PHASE_0_TEMPLATE.total_planned_minutes, status: "active",
    created_at: `${start}T12:00:00Z`, updated_at: `${start}T12:00:00Z`,
  };
}

function plan(start: string, today: string): McatPlanOccurrence[] {
  return generateMcatPhase0PlanOccurrences(start, { today, planInstanceId: "preview-plan" });
}

function complete(days: McatPlanOccurrence[], count: number): McatPlanOccurrence[] {
  return days.map((d, i) => (i < count ? { ...d, status: "completed", completed_at: `${d.planned_date}T20:00:00Z` } : d));
}

export function buildMcatPreviewSnapshot(scenario: McatPreviewScenario, today: string): McatControlCenterSnapshot {
  const base = {
    today, topics: topics(), errors: [] as McatErrorLog[], carsEntries: [] as McatControlCenterSnapshot["carsEntries"],
    tasks: [] as ReturnType<typeof makeTask>[], hasActiveSession: false,
  };

  if (scenario === "unseeded") {
    return getMcatControlCenterSnapshot({ ...base, sessions: [], planInstance: null, occurrences: [] });
  }

  if (scenario === "stale") {
    // Seeded in May, three days done, untouched since — the real account's state.
    const start = "2026-05-19";
    const days = complete(plan(start, today), 3);
    return getMcatControlCenterSnapshot({
      ...base,
      planInstance: planInstance(start),
      occurrences: days,
      sessions: [session("s1", "2026-05-19", ACID_BASE, 35, 12, 9), session("s2", "2026-05-20", BUFFERS, 40, 10, 5)],
      errors: [
        error("e1", "2026-05-20", BUFFERS, "Concept gap"),
        error("e2", "2026-05-20", BUFFERS, "Reasoning error"),
        error("e3", "2026-05-19", ACID_BASE, "Careless error", true),
        error("e4", "2026-05-21", CARS_MAIN, "Main idea miss"),
      ],
    });
  }

  if (scenario === "returning") {
    // Seeded seven months ago and left: two odd days done and never logged,
    // and one day opened two weeks ago and never finished.
    const start = addDays(today, -225);
    let days = plan(start, today).map((d) => {
      if (d.template_day_index === 1) return { ...d, status: "completed" as const, completed_at: `${addDays(start, 19)}T01:53:00Z` };
      if (d.template_day_index >= 11 && d.template_day_index <= 13) {
        return { ...d, status: "completed" as const, completed_at: `${addDays(start, 12)}T19:13:00Z` };
      }
      return d;
    });
    days = days.map((d) => (d.template_day_index === 2 ? { ...d, status: "in_progress", started_at: `${addDays(today, -13)}T17:11:00Z` } : d));
    const opened = days.find((d) => d.template_day_index === 2)!;
    return getMcatControlCenterSnapshot({
      ...base,
      planInstance: planInstance(start),
      occurrences: days,
      sessions: [
        session("s1", addDays(start, 3), ACID_BASE, 35, 12, 9),
        session("s2", addDays(start, 10), BUFFERS, 40, 10, 5),
        session("s3", addDays(start, 18), BUFFERS, 25, 8, 5),
      ],
      tasks: [makeTask({ title: opened.title, mcat_occurrence_id: opened.id, status: "today", task_type: "MCAT" })],
    });
  }

  if (scenario === "complete") {
    const start = addDays(today, -80);
    const days = plan(start, today).map((d, i) => ({
      ...d,
      status: (i % 9 === 4 ? "skipped" : "completed") as McatPlanOccurrence["status"],
      completed_at: `${d.planned_date}T20:00:00Z`,
    }));
    const sessions = days
      .filter((d) => d.status === "completed")
      .map((d, i) => session(`s${i}`, d.planned_date, i % 3 === 0 ? BUFFERS : ACID_BASE, d.estimated_minutes, 10, 7 + (i % 3), d.id));
    return getMcatControlCenterSnapshot({ ...base, planInstance: planInstance(start), occurrences: days, sessions });
  }

  // On track: nine days done and logged, day 10 is today.
  const start = addDays(today, -9);
  let days = complete(plan(start, today), 9);
  const sessions = days.slice(0, 9).map((d, i) => session(`s${i}`, d.planned_date, i % 2 ? BUFFERS : ACID_BASE, 45, 10, 6 + (i % 4), d.id));
  const errors = [error("e1", addDays(today, -2), BUFFERS, "Concept gap"), error("e2", addDays(today, -1), BUFFERS, "Reasoning error")];
  const carsEntries = [{ id: "c1", date: addDays(today, -1), passages: 2, questionsAttempted: 12, questionsCorrect: 9, errorTypes: [], minutes: 25 }];
  let tasks = base.tasks;

  if (scenario === "in-progress") {
    days = days.map((d, i) => (i === 9 ? { ...d, status: "in_progress", started_at: new Date(`${today}T14:00:00`).toISOString() } : d));
    tasks = [makeTask({ title: days[9].title, mcat_occurrence_id: days[9].id, status: "today", task_type: "MCAT" })];
  }
  if (scenario === "needs-logging") {
    days = days.map((d, i) => (i === 9 ? { ...d, status: "completed", completed_at: new Date(`${today}T15:00:00`).toISOString() } : d));
  }

  return getMcatControlCenterSnapshot({
    ...base,
    planInstance: planInstance(start),
    occurrences: days,
    sessions,
    errors,
    carsEntries,
    tasks,
    hasActiveSession: scenario === "in-progress",
  });
}
