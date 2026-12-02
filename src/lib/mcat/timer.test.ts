import { describe, expect, test } from "vitest";
import type { ActiveMcatSession, McatSession } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import {
  canLogPlanDay,
  describeReplacedTimer,
  isLiveStudyNow,
  isSameRunningStretch,
  isSameTimerState,
  replacedTimerMessage,
  staleTimerMessage,
  timerElapsedMs,
  timerFinishedDay,
  timerPausedAtFinish,
  timerStopsAt,
} from "./timer";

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

describe("making the stop at a day's finish final (third review)", () => {
  test("a running timer on a day finished elsewhere is paused at the finish", () => {
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    const paused = timerPausedAtFinish({ ...runningOn("occ-1", at(19)), elapsedMs: 10 * 60_000 }, plan(occurrences), at(23));
    expect(paused).toMatchObject({ occurrenceId: "occ-1", isRunning: false, lastResumedAt: null, pausedAt: at(23), elapsedMs: 50 * 60_000 });
    // Once paused, a snapshot without the day (a restart elsewhere) can't start the clock again.
    expect(timerElapsedMs(paused!, plan([]), at(23, 59))).toBe(50 * 60_000);
  });

  test("nothing changes for a day still open, a paused timer, a timer on no day, or a finish with no time", () => {
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    expect(timerPausedAtFinish(runningOn("occ-1", at(19)), plan(), at(23))).toBeNull();
    expect(timerPausedAtFinish({ ...runningOn("occ-1", at(19)), isRunning: false, lastResumedAt: null }, plan(occurrences), at(23))).toBeNull();
    expect(timerPausedAtFinish(runningOn(null, at(19)), plan(occurrences), at(23))).toBeNull();
    expect(timerPausedAtFinish(runningOn("occ-1", at(19)), plan(finished("occ-1", null)), at(23))).toBeNull();
  });

  test("a finish time ahead of this device's clock stops the timer at now", () => {
    const occurrences = finished("occ-1", new Date(at(20, 5)).toISOString());
    expect(timerPausedAtFinish(runningOn("occ-1", at(19)), plan(occurrences), at(20))?.elapsedMs).toBe(60 * 60_000);
  });
});

describe("which saved copy the automatic pause at a finish may replace (fourth review)", () => {
  const running = runningOn("occ-1", at(19));

  test("the same timer, running since the same resume", () => {
    expect(isSameRunningStretch(running, { ...running, elapsedMs: 0, pausedAt: null })).toBe(true);
  });

  test("not a timer whose topic was changed on another device (fifth review)", () => {
    // The phone pointed the running timer at another topic. The laptop's
    // pause, worked out from its older copy, must not put the old topic back.
    expect(isSameRunningStretch(running, { ...running, topicId: "other-topic" })).toBe(false);
  });

  test("not a timer paused, resumed, restarted, moved to another day or cleared elsewhere meanwhile", () => {
    expect(isSameRunningStretch(running, { ...running, isRunning: false, lastResumedAt: null })).toBe(false);
    expect(isSameRunningStretch(running, { ...running, lastResumedAt: at(19, 30) })).toBe(false);
    expect(isSameRunningStretch(running, runningOn("occ-1", at(20)))).toBe(false);
    expect(isSameRunningStretch(running, { ...running, occurrenceId: "occ-2" })).toBe(false);
    expect(isSameRunningStretch(running, null)).toBe(false);
    expect(isSameRunningStretch(null, running)).toBe(false);
  });

  test("a timer on no day matches only a timer on no day", () => {
    const studyNow = runningOn(null, at(19));
    expect(isSameRunningStretch(studyNow, { ...studyNow, occurrenceId: undefined })).toBe(true);
    expect(isSameRunningStretch(studyNow, running)).toBe(false);
  });
});

describe("whether a read of the saved timer changes anything here (fifth review)", () => {
  const timer = runningOn("occ-1", at(19));

  test("equal copies, with missing optional fields read as none", () => {
    expect(isSameTimerState(timer, { ...timer })).toBe(true);
    expect(isSameTimerState({ ...timer, pausedAt: null, detachedFrom: null }, timer)).toBe(true);
    expect(isSameTimerState(null, null)).toBe(true);
  });

  test("any field changed elsewhere, or a timer on one side only, is a change", () => {
    const paused = { ...timer, isRunning: false, lastResumedAt: null, elapsedMs: 60_000, pausedAt: at(19, 1) };
    for (const other of [paused, { ...timer, topicId: "x" }, { ...timer, occurrenceId: "occ-2" }, { ...timer, detachedFrom: "occ-1" }, runningOn("occ-1", at(20))]) {
      expect(isSameTimerState(timer, other)).toBe(false);
    }
    expect(isSameTimerState(timer, null)).toBe(false);
    expect(isSameTimerState(null, timer)).toBe(false);
  });
});

describe("what a replaced timer held, and the toast that says so", () => {
  const titled = days.map((d) => (d.id === "occ-1" ? { ...d, title: "Buffers" } : d));
  const keptFor = (id: string, minutes: number): ActiveMcatSession => ({
    topicId: "t", elapsedMs: minutes * 60_000, isRunning: false, lastResumedAt: null, startedAt: at(19), occurrenceId: id,
  });
  const done = (id: string) => titled.map((d) => (d.id === id ? { ...d, status: "completed" as const, completed_at: new Date(at(20)).toISOString() } : d));
  const logged = [{ id: "s1", occurrenceId: "occ-1", date: "2026-06-15", topicId: "t", minutes: 40 } as McatSession];

  test("a timer kept for a finished, unlogged day: its minutes belong in that day's log", () => {
    const replaced = describeReplacedTimer(keptFor("occ-1", 40), plan(done("occ-1")), at(21));
    expect(replaced).toEqual({ minutes: 40, finishedDayId: "occ-1", loggedDayId: null });
    expect(replacedTimerMessage(replaced!, done("occ-1"))).toBe(
      'Your timer for "Buffers" (40 min) was replaced. Enter those minutes when you log that day under Needs logging.',
    );
  });

  test("a timer on a day that already has its log: extra study only", () => {
    const replaced = describeReplacedTimer(keptFor("occ-1", 40), plan(done("occ-1"), logged), at(21));
    expect(replaced).toEqual({ minutes: 40, finishedDayId: null, loggedDayId: "occ-1" });
    expect(replacedTimerMessage(replaced!, done("occ-1"))).toContain("That day already has its log");
  });

  test("any other timer: add the minutes with Log session if they count", () => {
    const replaced = describeReplacedTimer(runningOn(null, at(19)), plan(), at(19, 30));
    expect(replaced).toEqual({ minutes: 30, finishedDayId: null, loggedDayId: null });
    expect(replacedTimerMessage(replaced!, days)).toBe(
      "Your earlier study timer (30 min) was replaced. If those minutes should count, add them with Log session.",
    );
  });

  test("a running timer on a day finished elsewhere counts only up to the finish", () => {
    const occurrences = finished("occ-1", new Date(at(19, 40)).toISOString());
    expect(describeReplacedTimer(runningOn("occ-1", at(19)), plan(occurrences), at(23))?.minutes).toBe(40);
  });

  test("nothing to say for no timer, or under a minute", () => {
    expect(describeReplacedTimer(null, plan(), at(19))).toBeNull();
    expect(describeReplacedTimer(runningOn(null, at(19)), plan(), at(19) + 20_000)).toBeNull();
  });

  test("a day no longer loaded is named generically", () => {
    expect(replacedTimerMessage({ minutes: 5, finishedDayId: "gone", loggedDayId: null }, days)).toContain("Your timer for a finished day (5 min)");
  });
});

describe("the toast for a timer dropped as a leftover", () => {
  const base = { topicId: "t", occurrenceId: null, startedAt: at(21, 0, 14) };
  const day = (time: number) => new Date(time).toLocaleDateString();

  test("a timer left running gives the minutes it held before its last resume", () => {
    const message = staleTimerMessage({ ...base, isRunning: true, elapsedMs: 45 * 60_000, lastResumedAt: at(20) });
    expect(message).toContain(`left running since ${day(at(20))}`);
    expect(message).toContain("It held 45 min from before then.");
    expect(message).toContain("Log session");
    expect(staleTimerMessage({ ...base, isRunning: true, elapsedMs: 0, lastResumedAt: at(20) })).toBe(
      `Cleared a study timer left running since ${day(at(20))}.`,
    );
  });

  test("a paused timer gives its minutes and the day it was last paused", () => {
    const message = staleTimerMessage({ ...base, isRunning: false, elapsedMs: 105 * 60_000, lastResumedAt: null, pausedAt: at(21) });
    expect(message).toBe(
      `Cleared an old paused study timer from ${day(at(21))} (105 min). If those minutes should count, add them with Log session.`,
    );
    expect(staleTimerMessage({ ...base, isRunning: false, elapsedMs: 10_000, lastResumedAt: null })).toBe(
      `Cleared an old study timer from ${day(base.startedAt)}.`,
    );
  });
});
