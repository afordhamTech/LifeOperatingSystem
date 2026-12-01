import { describe, expect, test } from "vitest";
import type { ActiveMcatSession, McatSession } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { canLogPlanDay, isLiveStudyNow, timerElapsedMs, timerFinishedDay, timerStopsAt } from "./timer";

const days = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" })
  .map((d, i) => ({ ...d, id: `occ-${i + 1}` }));
const at = (hour: number, minute = 0, day = 15) => new Date(2026, 5, day, hour, minute).getTime();
const finished = (id: string, completedAt: string | null) =>
  days.map((d) => (d.id === id ? { ...d, status: "completed" as const, completed_at: completedAt } : d));
const plan = (occurrences = days, sessions: McatSession[] = []) => ({ occurrences, sessions });
const runningOn = (occurrenceId: string | null, since: number): ActiveMcatSession => ({
  topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: since, startedAt: since, occurrenceId,
});

describe("timer and plan days (spec §15.6)", () => {
  test("a running timer on a day finished elsewhere stops at the finish", () => {
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    const timer = runningOn("occ-1", at(19));
    expect(timerFinishedDay(timer, plan(occurrences))?.id).toBe("occ-1");
    expect(timerStopsAt(timer, plan(occurrences))).toBe(at(19, 40));
    expect(timerElapsedMs(timer, plan(occurrences), at(23))).toBe(40 * 60_000);
  });

  test("an open day, a paused timer, or a finish without a valid time doesn't stop the clock", () => {
    const timer = runningOn("occ-1", at(19));
    expect(timerStopsAt(timer, plan())).toBeNull();
    expect(timerElapsedMs(timer, plan(), at(20))).toBe(60 * 60_000);
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    expect(timerStopsAt({ ...timer, isRunning: false, lastResumedAt: null, elapsedMs: 5 }, plan(occurrences))).toBeNull();
    expect(timerStopsAt(timer, plan(finished("occ-1", null)))).toBeNull();
    expect(timerStopsAt(timer, plan(finished("occ-1", "not a date")))).toBeNull();
  });

  test("time resumed after the finish doesn't count", () => {
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    const resumedLater = { ...runningOn("occ-1", at(18)), elapsedMs: 30 * 60_000, lastResumedAt: at(21) };
    expect(timerElapsedMs(resumedLater, plan(occurrences), at(22))).toBe(30 * 60_000);
  });

  test("a timer can log against a day under way or finished, unless it already has its log", () => {
    const withStatus = (status: "planned" | "available" | "in_progress" | "skipped") =>
      days.map((d) => (d.id === "occ-1" ? { ...d, status } : d));
    expect(canLogPlanDay(plan(withStatus("in_progress")), "occ-1")).toBe(true);
    expect(canLogPlanDay(plan(finished("occ-1", null)), "occ-1")).toBe(true);
    expect(canLogPlanDay(plan(withStatus("in_progress"), [{ id: "s", occurrenceId: "occ-1" } as McatSession]), "occ-1")).toBe(false);
    // Skipped, moved back to planned, or demoted to available by another start: not what the timer measured.
    expect(canLogPlanDay(plan(withStatus("skipped")), "occ-1")).toBe(false);
    expect(canLogPlanDay(plan(withStatus("planned")), "occ-1")).toBe(false);
    expect(canLogPlanDay(plan(withStatus("available")), "occ-1")).toBe(false);
    expect(canLogPlanDay(plan(), "gone")).toBe(false);
  });

  test("only a Study now session started today, on no day and not a leftover, is live", () => {
    expect(isLiveStudyNow(runningOn(null, at(9)), "2026-06-15")).toBe(true);
    expect(isLiveStudyNow({ ...runningOn(null, at(9)), isRunning: false }, "2026-06-15")).toBe(true);
    expect(isLiveStudyNow(runningOn(null, at(23, 30, 14)), "2026-06-15")).toBe(false);
    expect(isLiveStudyNow(runningOn("occ-1", at(9)), "2026-06-15")).toBe(false);
    expect(isLiveStudyNow({ ...runningOn(null, at(9)), detachedFrom: "occ-1" }, "2026-06-15")).toBe(false);
  });
});
