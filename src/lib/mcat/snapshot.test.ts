import { afterEach, describe, expect, test } from "vitest";
import { makeTask } from "@/lib/task-system";
import { getSeedMcatTopics, type McatSession } from "./foundation";
import { generateMcatPhase0PlanOccurrences, type McatPlanOccurrence } from "./plan";
import { getMcatControlCenterSnapshot, planDayStudyDate } from "./snapshot";
import type { McatPlanInstance, McatSnapshotInput } from "./types";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

const instance = { id: "plan-1", seed_start_date: "2026-06-01", seed_end_date: "2026-08-09" } as McatPlanInstance;

function plan(start = "2026-06-01"): McatPlanOccurrence[] {
  return generateMcatPhase0PlanOccurrences(start, { today: start, planInstanceId: "plan-1" });
}

function input(over: Partial<McatSnapshotInput> = {}): McatSnapshotInput {
  return {
    today: "2026-06-01", topics: getSeedMcatTopics(), sessions: [], errors: [], carsEntries: [],
    planInstance: null, occurrences: [], tasks: [], hasActiveSession: false, ...over,
  };
}

function session(over: Partial<McatSession> = {}): McatSession {
  return {
    id: "s1", date: "2026-06-01", topicId: "t", minutes: 30, questionsAttempted: 0, questionsCorrect: 0,
    confidenceBefore: null, confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0,
    occurrenceId: null, ...over,
  };
}

function withStatus(days: McatPlanOccurrence[], indexes: number[], status: McatPlanOccurrence["status"], extra: Partial<McatPlanOccurrence> = {}) {
  return days.map((d, i) => (indexes.includes(i) ? { ...d, status, ...extra } : d));
}

describe("plan state (spec §8, §15.1)", () => {
  test("unseeded: not started, seed command, nothing overdue, never throws", () => {
    const snap = getMcatControlCenterSnapshot(input());
    expect(snap.planState).toMatchObject({ seeded: false, status: "not_started", isStale: false });
    expect(snap.today.command.state).toBe("unseeded");
    expect(snap.overdue).toEqual([]);
    expect(snap.needsLogging).toEqual([]);
  });

  test("fewer than 70 days is a partial seed with a resume explanation", () => {
    const snap = getMcatControlCenterSnapshot(input({ occurrences: plan().slice(0, 40), planInstance: instance }));
    expect(snap.planState.status).toBe("partial");
    expect(snap.planState.explanation).toMatch(/40 of 70/);
  });

  test("on schedule: today's day is current and the plan reads on track", () => {
    const days = withStatus(plan(), [0, 1], "completed", { completed_at: "2026-06-02T20:00:00Z" });
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-03", occurrences: days, planInstance: instance }));
    expect(snap.planState).toMatchObject({ status: "active", dayIndex: 3, weekIndex: 1, daysCompleted: 2, daysBehind: 0, isStale: false, statusLabel: "On track" });
    expect(snap.planState.explanation).toMatch(/^Day 3 of 70 · Week 1 · 2 done · on track/);
    expect(snap.today.command).toMatchObject({ state: "ready", primaryAction: "Start", dayLabel: "Day 3 of 70" });
    expect(snap.today.command.why).toMatch(/^Day 3 of 70 keeps Phase 0 chronological/);
    expect(snap.today.command.successCondition.length).toBeGreaterThan(10);
    expect(snap.today.command.guidance).toMatch(/Do this first/);
  });

  test("31 days behind: counts the days, flags the plan stale, lists overdue oldest first", () => {
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-01", occurrences: plan("2026-05-01"), planInstance: instance }));
    expect(snap.planState).toMatchObject({ daysBehind: 31, isStale: true, dayIndex: 1, statusLabel: "Far behind" });
    expect(snap.overdue).toHaveLength(31);
    expect(snap.overdue[0].template_day_index).toBe(1);
    expect(snap.today.command.state).toBe("overdue");
  });

  test("coming back to a plan left behind: the next day and one way back, not a list of missed days", () => {
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-01", occurrences: plan("2026-05-01"), planInstance: instance }));
    expect(snap.today.command).toMatchObject({ state: "overdue", primaryAction: "Start", guidance: "Next in your plan." });
    expect(snap.today.command.why).not.toMatch(/planned for|2026-05/);
    expect(snap.planState.explanation).toBe("Day 1 of 70 · Week 1 · 0 done");
    expect(snap.pickUp).toMatchObject({ daysBehind: 31, dayCount: 70, startsOn: "2026-06-01", endsOn: "2026-08-09" });
    expect(snap.pickUp?.next.template_day_index).toBe(1);
  });

  test("on schedule there is nothing to pick up", () => {
    expect(getMcatControlCenterSnapshot(input({ occurrences: plan(), planInstance: instance })).pickUp).toBeNull();
  });

  test("a day started on an earlier day says when, so the person can tell whether it was finished", () => {
    const days = withStatus(plan(), [0], "in_progress", { started_at: "2026-06-02T15:00:00Z" });
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-05", occurrences: days, planInstance: instance }));
    expect(snap.today.command).toMatchObject({ state: "in_progress", primaryAction: "Mark done" });
    expect(snap.today.command.guidance).toBe("You started this on Jun 2. Mark it done if you finished it.");
    const sameDay = getMcatControlCenterSnapshot(input({ today: "2026-06-02", occurrences: days, planInstance: instance }));
    expect(sameDay.today.command.guidance).toBe("Finish this block, then mark it done.");
  });
});

describe("today's command (spec §15.7)", () => {
  test("an in-progress day is current, with its task matched by mcat_occurrence_id", () => {
    const days = withStatus(plan(), [0], "in_progress");
    const task = makeTask({ title: "Study", mcat_occurrence_id: days[0].id, status: "today" });
    const snap = getMcatControlCenterSnapshot(input({ occurrences: days, tasks: [task], planInstance: instance }));
    expect(snap.today.command).toMatchObject({ state: "in_progress", primaryAction: "Mark done" });
    expect(snap.today.committedTask?.id).toBe(task.id);
  });

  test("a day marked done today asks to be logged; once logged the queue moves on", () => {
    process.env.TZ = "America/New_York";
    const days = withStatus(plan(), [0], "completed", { completed_at: "2026-06-01T19:00:00Z" });
    const before = getMcatControlCenterSnapshot(input({ occurrences: days, planInstance: instance }));
    expect(before.today.command).toMatchObject({ state: "completed_needs_logging", primaryAction: "Log results" });
    expect(before.today.occurrence?.id).toBe(days[0].id);

    const after = getMcatControlCenterSnapshot(input({
      occurrences: days, planInstance: instance, sessions: [session({ occurrenceId: days[0].id })],
    }));
    expect(after.today.occurrence?.id).toBe(days[1].id);
    expect(after.today.command.state).toBe("ready");
  });

  test("every day done or skipped: the plan is complete and the command says so", () => {
    const days = plan().map((d, i) => ({ ...d, status: (i % 10 === 0 ? "skipped" : "completed") as McatPlanOccurrence["status"] }));
    const sessions = days.filter((d) => d.status === "completed").map((d, i) => session({ id: `s${i}`, occurrenceId: d.id }));
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-09-01", occurrences: days, sessions, planInstance: instance }));
    expect(snap.planState).toMatchObject({ status: "complete", daysRemaining: 0, statusLabel: "Complete" });
    expect(snap.today.command.state).toBe("plan_complete");
  });
});

describe("overdue and needs logging (spec §14.1)", () => {
  test("completed-but-unlogged days are in needs logging, never overdue; dismissed days leave the list", () => {
    const days = withStatus(plan(), [0, 1, 2], "completed", { completed_at: "2026-06-03T20:00:00Z" })
      .map((d, i) => (i === 2 ? { ...d, logging_dismissed_at: "2026-06-04T09:00:00Z" } : d));
    const snap = getMcatControlCenterSnapshot(input({
      today: "2026-06-04", occurrences: days, planInstance: instance, sessions: [session({ occurrenceId: days[0].id })],
    }));
    expect(snap.needsLogging.map((o) => o.id)).toEqual([days[1].id]);
    expect(snap.overdue.map((o) => o.id)).not.toContain(days[1].id);
  });

  test("a day finished more than a week ago is no longer asked about; it stays done", () => {
    const days = withStatus(plan(), [0], "completed", { completed_at: "2026-06-01T20:00:00Z" })
      .map((d, i) => (i === 1 ? { ...d, status: "completed" as const, completed_at: "2026-06-02T20:00:00Z" } : d));
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-09", occurrences: days, planInstance: instance }));
    expect(snap.needsLogging.map((o) => o.template_day_index)).toEqual([2]);
    expect(snap.planState.daysCompleted).toBe(2);
  });

  test("a rescheduled day is not overdue before its new date", () => {
    const days = plan().map((d, i) => (i === 0 ? { ...d, planned_date: "2026-06-20", moved_from_date: d.planned_date } : d));
    const snap = getMcatControlCenterSnapshot(input({ today: "2026-06-10", occurrences: days, planInstance: instance }));
    expect(snap.overdue.map((o) => o.id)).not.toContain(days[0].id);
    expect(snap.overdue).toHaveLength(8);
  });
});

describe("weekly progress (spec §8, §14.3)", () => {
  test("uses the local calendar week, counts sessions and CARS minutes, and the plan week's target", () => {
    process.env.TZ = "America/Los_Angeles";
    const days = withStatus(plan(), [0], "completed", { completed_at: "2026-06-01T20:00:00Z" });
    const snap = getMcatControlCenterSnapshot(input({
      today: "2026-06-03",
      occurrences: days,
      planInstance: instance,
      sessions: [
        session({ id: "a", date: "2026-06-01", minutes: 60, questionsAttempted: 10, questionsCorrect: 8 }),
        session({ id: "old", date: "2026-05-31", minutes: 999 }),
      ],
      carsEntries: [{ id: "c", date: "2026-06-02", passages: 1, questionsAttempted: 10, questionsCorrect: 6, errorTypes: [], minutes: 30 }],
    }));
    expect(snap.weeklyProgress).toMatchObject({
      weekIndex: 1, daysCompleted: 1, minutesDone: 90, minutesTarget: 360, adherencePct: 25,
      sessionsThisWeek: 1, questionsThisWeek: 20, accuracyThisWeek: 70,
    });
    expect(snap.weeklyProgress.daysScheduled).toBeGreaterThan(0);
    expect(snap.metrics.totalMinutes).toBe(60 + 999 + 30);
  });
});

describe("analytics slices", () => {
  test("weak topics and recent errors come from the deterministic rankings", () => {
    const topics = getSeedMcatTopics().map((t, i) => (i === 7 ? { ...t, weakness: 10 } : t));
    const snap = getMcatControlCenterSnapshot(input({ topics }));
    expect(snap.weakTopics).toHaveLength(5);
    expect(snap.weakTopics[0].id).toBe(topics[7].id);
    expect(snap.topics).toBe(topics);
  });
});

describe("planDayStudyDate (pre-promotion review)", () => {
  const local = (d: number, h: number) => new Date(2026, 11, d, h, 30).toISOString();
  test("a day finished on an earlier local day counts toward that day", () => {
    expect(planDayStudyDate({ completed_at: local(6, 22) }, "2026-12-07")).toBe("2026-12-06");
    expect(planDayStudyDate({ completed_at: local(6, 0) }, "2026-12-07")).toBe("2026-12-06");
  });
  test("today, unfinished, unreadable, or future finish times count toward today", () => {
    expect(planDayStudyDate({ completed_at: local(7, 8) }, "2026-12-07")).toBe("2026-12-07");
    expect(planDayStudyDate({ completed_at: null }, "2026-12-07")).toBe("2026-12-07");
    expect(planDayStudyDate({ completed_at: "not a date" }, "2026-12-07")).toBe("2026-12-07");
    expect(planDayStudyDate({ completed_at: local(9, 8) }, "2026-12-07")).toBe("2026-12-07");
    expect(planDayStudyDate(undefined, "2026-12-07")).toBe("2026-12-07");
  });
});
