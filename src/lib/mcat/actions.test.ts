import { beforeEach, describe, expect, test, vi } from "vitest";
import { getSeedMcatTopics, type ActiveMcatSession, type McatSession, type McatTopic } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { getMcatControlCenterSnapshot } from "./snapshot";
import type { McatPlanInstance } from "./types";

vi.mock("./repository", () => ({
  rpcSeedPhase0: vi.fn(async () => ({})),
  rpcRestartPlan: vi.fn(async () => ({})),
  rpcStartOccurrence: vi.fn(async () => ({ occurrence_id: "o", task_id: "t" })),
  rpcMarkDone: vi.fn(async () => ({ occurrence_id: "o", task_id: null })),
  rpcLogSession: vi.fn(async () => ({ session_id: "s" })),
  rpcLogError: vi.fn(async () => ({ error_id: "e" })),
  rpcSkipOccurrence: vi.fn(async () => undefined),
  rpcMoveOccurrence: vi.fn(async () => undefined),
  setMcatErrorResolved: vi.fn(async () => undefined),
  insertMcatCarsEntry: vi.fn(async () => undefined),
  upsertMcatTopicProgress: vi.fn(async () => undefined),
  dismissMcatOccurrenceLogging: vi.fn(async () => undefined),
  deleteMcatSession: vi.fn(async () => undefined),
  deleteMcatCarsEntry: vi.fn(async () => undefined),
  deleteMcatError: vi.fn(async () => undefined),
}));

const repo = await import("./repository");
const { createMcatActions } = await import("./actions");

const days = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" })
  .map((d, i) => ({ ...d, id: `occ-${i + 1}` }));
const buffersDay = days.find((d) => d.topic === "buffers")!;
const topics = getSeedMcatTopics();
/** 7 PM local time on the test's "today" (2026-06-15). */
const TODAY_7PM = new Date(2026, 5, 15, 19, 0).getTime();
/** The plan with one day started: Mark done is only offered for a day in progress. */
const inProgress = (id: string) => days.map((d) => (d.id === id ? { ...d, status: "in_progress" as const } : d));

function setup(
  options: {
    timer?: ActiveMcatSession | null;
    planInstance?: McatPlanInstance | null;
    now?: number;
    occurrences?: typeof days;
    sessions?: McatSession[];
    topics?: McatTopic[];
    /** The newest plan days in the cache, if newer than the snapshot. */
    latestPlan?: { occurrences: typeof days; sessions: McatSession[] };
  } = {},
) {
  const snapshot = getMcatControlCenterSnapshot({
    today: "2026-06-15", topics: options.topics ?? topics, sessions: options.sessions ?? [], errors: [], carsEntries: [],
    planInstance: options.planInstance ?? null, occurrences: options.occurrences ?? days, tasks: [], hasActiveSession: Boolean(options.timer),
  });
  const timer = { current: options.timer ?? null };
  const actions = createMcatActions({
    userId: "user-1",
    today: "2026-06-15",
    snapshot,
    planInstance: options.planInstance ?? null,
    timer: { get: () => timer.current, set: (next) => { timer.current = next; } },
    now: () => options.now ?? 1_000_000,
    latestPlan: options.latestPlan ? () => options.latestPlan! : undefined,
  });
  return { actions, timer };
}

beforeEach(() => vi.clearAllMocks());

describe("plan actions", () => {
  test("starting a day materializes its task and starts a timer on its catalog topic", async () => {
    const { actions, timer } = setup();
    await actions.startOccurrence(buffersDay.id);
    expect(repo.rpcStartOccurrence).toHaveBeenCalledWith(buffersDay.id, expect.objectContaining({ mcat_occurrence_id: buffersDay.id }));
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, topicId: "chemical-processes-buffers", isRunning: true });
  });

  test("starting a day takes over a Study now session from today, keeping its minutes and topic", async () => {
    const running = { topicId: "x", elapsedMs: 5, isRunning: true, lastResumedAt: TODAY_7PM, startedAt: TODAY_7PM, occurrenceId: null };
    const { actions, timer } = setup({ timer: running, now: TODAY_7PM + 20 * 60_000 });
    expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
    expect(timer.current).toEqual({ ...running, occurrenceId: buffersDay.id });
  });

  test("starting a day replaces a timer on another day, which the start moves back to available", async () => {
    const running = { topicId: "x", elapsedMs: 0, isRunning: true, lastResumedAt: TODAY_7PM, startedAt: TODAY_7PM, occurrenceId: days[0].id };
    const { actions, timer } = setup({ timer: running, now: TODAY_7PM + 30 * 60_000 });
    expect(await actions.startOccurrence(buffersDay.id)).toEqual({ minutes: 30, finishedDayId: null, loggedDayId: null });
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0, isRunning: true, topicId: "chemical-processes-buffers" });
  });

  test("marking a timed day done pauses the timer on that day and returns a log prefill with the real minutes", async () => {
    const started = 1_000_000 - 47 * 60_000;
    const timed = { topicId: "chemical-processes-buffers", elapsedMs: 0, isRunning: true, lastResumedAt: started, startedAt: started, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: timed, occurrences: inProgress(buffersDay.id) });
    const prefill = await actions.markDone(buffersDay.id);
    expect(repo.rpcMarkDone).toHaveBeenCalledWith(buffersDay.id, null);
    // Kept, so "log later" doesn't lose the minutes; logging the day clears it.
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: false, lastResumedAt: null, elapsedMs: 47 * 60_000 });
    expect(prefill).toEqual({ occurrenceId: buffersDay.id, topicId: "chemical-processes-buffers", minutes: 47, timerStartedAt: started });
  });

  test("marking an untimed day done returns no prefill (log later)", async () => {
    const { actions } = setup();
    expect(await actions.markDone(days[0].id)).toBeNull();
  });

  test("rescheduling sends the new date's local midnight as the task due time", async () => {
    const { actions } = setup();
    await actions.moveOccurrence(days[3].id, "2026-06-20");
    expect(repo.rpcMoveOccurrence).toHaveBeenCalledWith(days[3].id, "2026-06-20", new Date("2026-06-20T00:00:00").toISOString());
  });

  test("seeding resumes a partial plan from its own start date; restarting uses the chosen date", async () => {
    const partial = { id: "plan-1", seed_start_date: "2026-05-19" } as McatPlanInstance;
    const { actions } = setup({ planInstance: partial });
    await actions.seedPlan();
    expect(repo.rpcSeedPhase0).toHaveBeenCalledWith(expect.objectContaining({ seedStartDate: "2026-05-19" }));
    await actions.restartPlan("2026-12-01");
    expect(repo.rpcRestartPlan).toHaveBeenCalledWith(expect.objectContaining({ seedStartDate: "2026-12-01", occurrences: expect.any(Array) }));
  });
});

describe("logging actions", () => {
  test("logging results sends the session and the updated topic progress", async () => {
    const { actions } = setup();
    const topic = topics.find((t) => t.id === "chemical-processes-buffers")!;
    await actions.logSession({
      topicId: topic.id, occurrenceId: buffersDay.id, minutes: 40, questionsAttempted: 10, questionsCorrect: 9,
      confidenceBefore: 4, confidenceAfter: 8, mistakeTypes: [], notes: "good", flashcardsMade: 2,
    });
    const [session, topicRow] = vi.mocked(repo.rpcLogSession).mock.calls[0];
    expect(session).toMatchObject({ occurrence_id: buffersDay.id, date: "2026-06-15", minutes: 40, questions_correct: 9 });
    expect(topicRow).toMatchObject({
      topic_id: topic.id, questions_attempted: topic.questionsAttempted + 10, last_reviewed: "2026-06-15", status: "Practice ready",
    });
  });

  test("a log from the timer clears the timer", async () => {
    const timed = { topicId: "t", elapsedMs: 60_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: null };
    const { actions, timer } = setup({ timer: timed });
    await actions.logSession({
      topicId: topics[0].id, occurrenceId: null, minutes: 1, questionsAttempted: 0, questionsCorrect: 0,
      confidenceBefore: null, confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0, fromTimer: true,
    });
    expect(timer.current).toBeNull();
  });

  describe("a log dialog left open while a newer timer arrives (fifth review)", () => {
    // Stop & log on the laptop opened the dialog for timer S. Before it was
    // submitted, the phone replaced S with a timer of its own, and this page
    // took that one when it came back into view.
    const fromS = (occurrenceId: string | null, extra: Record<string, unknown> = {}) => ({
      topicId: topics[0].id, occurrenceId, minutes: 60, questionsAttempted: 0, questionsCorrect: 0,
      confidenceBefore: null, confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0, ...extra,
    });
    const phoneTimer = { topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: 5_000, startedAt: 5_000, occurrenceId: buffersDay.id };

    test("logging S leaves the phone's newer timer running", async () => {
      const { actions, timer } = setup({ timer: phoneTimer });
      await actions.logSession(fromS(null, { fromTimer: true, timerStartedAt: 1_000 }));
      expect(timer.current).toEqual(phoneTimer);
    });

    test("so does logging S's plan day, when the newer timer is on that same day", async () => {
      const { actions, timer } = setup({ timer: phoneTimer });
      await actions.logSession(fromS(buffersDay.id, { timerStartedAt: 1_000 }));
      expect(timer.current).toEqual(phoneTimer);
    });

    test("the timer the log came from is still cleared, however it changed since", async () => {
      const { actions, timer } = setup({ timer: { ...phoneTimer, isRunning: false, lastResumedAt: null, elapsedMs: 60 * 60_000 } });
      await actions.logSession(fromS(null, { fromTimer: true, timerStartedAt: 5_000 }));
      expect(timer.current).toBeNull();
    });

    test("a plan day logged without a timer still clears a timer kept on that day", async () => {
      const { actions, timer } = setup({ timer: phoneTimer });
      await actions.logSession(fromS(buffersDay.id));
      expect(timer.current).toBeNull();
    });
  });

  test("adding an error bumps the topic in the same call", async () => {
    const { actions } = setup();
    const topic = topics[0];
    await actions.addError({ topicId: topic.id, type: "Concept gap", note: "n" });
    expect(repo.rpcLogError).toHaveBeenCalledWith(
      { date: "2026-06-15", topic_id: topic.id, type: "Concept gap", note: "n" },
      expect.objectContaining({ topic_id: topic.id, weakness: Math.min(10, topic.weakness + 1) }),
    );
  });

  test("an unknown topic is refused before anything is sent", async () => {
    const { actions } = setup();
    await expect(actions.addError({ topicId: "nope", type: "Concept gap", note: "" })).rejects.toThrow(/Unknown topic/);
    expect(repo.rpcLogError).not.toHaveBeenCalled();
  });
});

describe("timer", () => {
  test("pause banks elapsed time, resume restarts the clock, stop pauses and returns whole minutes", () => {
    let now = 0;
    const timer = { current: null as ActiveMcatSession | null };
    const snapshot = getMcatControlCenterSnapshot({
      today: "2026-06-15", topics, sessions: [], errors: [], carsEntries: [], planInstance: null,
      occurrences: [], tasks: [], hasActiveSession: false,
    });
    const actions = createMcatActions({
      userId: "user-1", today: "2026-06-15", snapshot, planInstance: null,
      timer: { get: () => timer.current, set: (next) => { timer.current = next; } }, now: () => now,
    });
    actions.startTimer("t1", null);
    now = 10 * 60_000;
    actions.pauseTimer();
    expect(timer.current).toMatchObject({ isRunning: false, elapsedMs: 10 * 60_000 });
    now = 20 * 60_000;
    actions.resumeTimer();
    now = 25 * 60_000;
    expect(actions.stopTimer()).toEqual({ occurrenceId: null, topicId: "t1", minutes: 15, timerStartedAt: 0 });
    expect(timer.current).toMatchObject({ isRunning: false });
    actions.setTimerTopic("t2");
    expect(timer.current).toMatchObject({ topicId: "t2", elapsedMs: 15 * 60_000 });
    actions.cancelTimer();
    expect(timer.current).toBeNull();
    actions.setTimerTopic("t3");
    expect(timer.current).toBeNull();
  });
});

describe("edits and deletes", () => {
  test("deleting a session, CARS entry, or error removes only that row for this user", async () => {
    const { actions } = setup();
    await actions.deleteSession("s1");
    await actions.deleteCarsEntry("c1");
    await actions.deleteError("e1");
    expect(repo.deleteMcatSession).toHaveBeenCalledWith("user-1", "s1");
    expect(repo.deleteMcatCarsEntry).toHaveBeenCalledWith("user-1", "c1");
    expect(repo.deleteMcatError).toHaveBeenCalledWith("user-1", "e1");
  });

  test("changing a topic's status saves its progress row with the new status", async () => {
    const { actions } = setup();
    const topic = topics[0];
    await actions.setTopicStatus(topic.id, "Reviewed");
    expect(repo.upsertMcatTopicProgress).toHaveBeenCalledWith("user-1", expect.objectContaining({ topic_id: topic.id, status: "Reviewed", weakness: topic.weakness }));
  });
});

describe("timer and plan-day changes (final review)", () => {
  const timedOn = (occurrenceId: string) => ({
    topicId: "chemical-processes-buffers", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId,
  });

  test("skipping a timed day keeps the minutes but takes the timer off the skipped day", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.skipOccurrence(buffersDay.id, "Sick");
    expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, elapsedMs: 600_000, topicId: "chemical-processes-buffers" });
  });

  test("skipping a different day leaves the timer's link alone", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.skipOccurrence(days[0].id, "Sick");
    expect(timer.current?.occurrenceId).toBe(buffersDay.id);
  });

  test("restarting the plan takes a timer off the old plan's day", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.restartPlan("2026-12-01");
    expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, elapsedMs: 600_000 });
  });
});

describe("pre-promotion review fixes", () => {
  const finishedAt = (y: number, mo: number, d: number, h: number) => new Date(y, mo - 1, d, h, 30).toISOString();
  const withDay = (id: string, patch: Partial<(typeof days)[number]>) => days.map((d) => (d.id === id ? { ...d, ...patch } : d));
  const logInput = (occurrenceId: string | null) => ({
    topicId: "chemical-processes-buffers", occurrenceId, minutes: 30, questionsAttempted: 4, questionsCorrect: 3,
    confidenceBefore: null, confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0,
  });

  test("Mark done takes a Study now session from today (Study now, then Mark done)", async () => {
    const running = { topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: TODAY_7PM, startedAt: TODAY_7PM, occurrenceId: null };
    const { actions, timer } = setup({ timer: running, occurrences: inProgress(buffersDay.id), now: TODAY_7PM + 50 * 60_000 });
    expect(await actions.markDone(buffersDay.id)).toEqual({ occurrenceId: buffersDay.id, topicId: "t", minutes: 50, timerStartedAt: TODAY_7PM });
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: false });
  });

  test("Mark done leaves a timer on another day alone", async () => {
    const running = { topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: 1, startedAt: 1, occurrenceId: days[0].id };
    const { actions, timer } = setup({ timer: running });
    expect(await actions.markDone(buffersDay.id)).toBeNull();
    expect(timer.current).toBe(running);
  });

  test("starting the next day replaces a timer kept for a finished, unlogged day and reports its minutes", async () => {
    const kept = { topicId: "t", elapsedMs: 23 * 60_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: days[0].id };
    const occurrences = withDay(days[0].id, { status: "completed", completed_at: finishedAt(2026, 6, 14, 20) });
    const { actions, timer } = setup({ timer: kept, occurrences });
    expect(await actions.startOccurrence(buffersDay.id)).toEqual({ minutes: 23, finishedDayId: days[0].id, loggedDayId: null });
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0, isRunning: true, topicId: "chemical-processes-buffers" });
  });

  test("Start judges a timer this page took from the phone while its RPC was out against the newest plan (fifth review)", async () => {
    // The laptop's plan is from before the phone started days[0]; the read of
    // the saved timer brought in the phone's timer, kept for "log later", and
    // reloaded the plan days, before Start's RPC answered.
    const phones = { topicId: "t", elapsedMs: 40 * 60_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: days[0].id };
    const latestPlan = { occurrences: withDay(days[0].id, { status: "completed", completed_at: finishedAt(2026, 6, 15, 9) }), sessions: [] };
    const { actions } = setup({ timer: phones, latestPlan });
    expect(await actions.startOccurrence(buffersDay.id)).toEqual({ minutes: 40, finishedDayId: days[0].id, loggedDayId: null });
    // Judged against the click's own plan, it read as a timer on no finished day.
    const { actions: old } = setup({ timer: phones });
    expect(await old.startOccurrence(buffersDay.id)).toEqual({ minutes: 40, finishedDayId: null, loggedDayId: null });
  });

  test("a finished day's timer that day already has a log for gives way, reported as already logged rather than to log", async () => {
    const kept = { topicId: "t", elapsedMs: 23 * 60_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: days[0].id };
    const occurrences = withDay(days[0].id, { status: "completed", completed_at: finishedAt(2026, 6, 14, 20) });
    const sessions = [{ id: "s1", occurrenceId: days[0].id, date: "2026-06-14", topicId: "t", minutes: 23 } as McatSession];
    const { actions, timer } = setup({ timer: kept, occurrences, sessions });
    expect(await actions.startOccurrence(buffersDay.id)).toEqual({ minutes: 23, finishedDayId: null, loggedDayId: days[0].id });
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0 });
  });

  test("logging a plan day clears the timer kept on it", async () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: kept });
    await actions.logSession(logInput(buffersDay.id));
    expect(timer.current).toBeNull();
  });

  test("Nothing to log takes the timer off that day as a leftover but keeps its minutes", async () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: kept });
    await actions.dismissLogging(buffersDay.id);
    expect(repo.dismissMcatOccurrenceLogging).toHaveBeenCalledWith("user-1", buffersDay.id);
    expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, elapsedMs: 600_000 });
  });

  test("Stop & log for a day already logged elsewhere logs ad hoc instead of failing on the one-log-per-day index", () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const sessions = [{ id: "s1", occurrenceId: buffersDay.id, date: "2026-06-15", topicId: "t", minutes: 10 } as McatSession];
    const { actions, timer } = setup({ timer: kept, sessions });
    expect(actions.stopTimer()).toEqual({ occurrenceId: null, topicId: "t", minutes: 10, timerStartedAt: 1 });
    expect(timer.current?.occurrenceId).toBeNull();
  });

  test("Stop & log for a skipped day logs ad hoc", () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const { actions } = setup({ timer: kept, occurrences: withDay(buffersDay.id, { status: "skipped" }) });
    expect(actions.stopTimer()?.occurrenceId).toBeNull();
  });

  test("a plan day logged the morning after it was finished counts toward the day it was finished", async () => {
    const occurrences = withDay(buffersDay.id, { status: "completed", completed_at: finishedAt(2026, 6, 14, 22) });
    const { actions } = setup({ occurrences });
    await actions.logSession(logInput(buffersDay.id));
    const [session, topicRow] = vi.mocked(repo.rpcLogSession).mock.calls[0];
    expect(session).toMatchObject({ occurrence_id: buffersDay.id, date: "2026-06-14" });
    expect(topicRow).toMatchObject({ last_reviewed: "2026-06-14" });
  });

  test("a late log never moves the topic's last review backwards", async () => {
    const occurrences = withDay(buffersDay.id, { status: "completed", completed_at: finishedAt(2026, 6, 12, 9) });
    const reviewedLater = topics.map((t) => (t.id === "chemical-processes-buffers" ? { ...t, lastReviewed: "2026-06-14" } : t));
    const { actions } = setup({ occurrences, topics: reviewedLater });
    await actions.logSession(logInput(buffersDay.id));
    const [session, topicRow] = vi.mocked(repo.rpcLogSession).mock.calls[0];
    expect(session).toMatchObject({ date: "2026-06-12" });
    expect(topicRow).toMatchObject({ last_reviewed: "2026-06-14" });
  });

  test("ad-hoc logs, unfinished days, and finish times after today are dated today", async () => {
    const occurrences = withDay(buffersDay.id, { status: "completed", completed_at: finishedAt(2026, 6, 16, 9) });
    const { actions } = setup({ occurrences });
    await actions.logSession(logInput(buffersDay.id));
    await actions.logSession(logInput(days[0].id));
    await actions.logSession(logInput(null));
    const dates = vi.mocked(repo.rpcLogSession).mock.calls.map(([session]) => session.date);
    expect(dates).toEqual(["2026-06-15", "2026-06-15", "2026-06-15"]);
  });
});

describe("second review fixes", () => {
  const at = (hour: number, minute = 0, day = 15) => new Date(2026, 5, day, hour, minute).getTime();
  const withDay = (id: string, patch: Partial<(typeof days)[number]>) => days.map((d) => (d.id === id ? { ...d, ...patch } : d));
  const runningOn = (occurrenceId: string | null, since: number) => ({
    topicId: "chemical-processes-buffers", elapsedMs: 0, isRunning: true, lastResumedAt: since, startedAt: since, occurrenceId,
  });
  const finishedInDailyOs = (id: string, finishedAt: number) =>
    withDay(id, { status: "completed", completed_at: new Date(finishedAt).toISOString() });

  describe("a running timer whose day was finished in the Daily OS stops at that finish", () => {
    const occurrences = finishedInDailyOs(buffersDay.id, at(19, 40));

    test("Log results (stop) counts up to the finish, not the idle time after it", () => {
      const { actions, timer } = setup({ timer: runningOn(buffersDay.id, at(19)), occurrences, now: at(22, 40) });
      expect(actions.stopTimer()).toEqual({ occurrenceId: buffersDay.id, topicId: "chemical-processes-buffers", minutes: 40, timerStartedAt: at(19) });
      expect(timer.current).toMatchObject({ isRunning: false, elapsedMs: 40 * 60_000 });
    });

    test("the next morning's Start reports the same 40 minutes for that day", async () => {
      const { actions } = setup({ timer: runningOn(buffersDay.id, at(19)), occurrences, now: at(7, 30, 16) });
      expect(await actions.startOccurrence(days[0].id)).toEqual({ minutes: 40, finishedDayId: buffersDay.id, loggedDayId: null });
    });

    test("pausing it banks the minutes up to the finish", () => {
      const { actions, timer } = setup({ timer: runningOn(buffersDay.id, at(19)), occurrences, now: at(21) });
      actions.pauseTimer();
      expect(timer.current).toMatchObject({ isRunning: false, elapsedMs: 40 * 60_000 });
    });
  });

  describe("leftovers from a day that went away are never counted toward the next day", () => {
    test("Nothing to log, then Start: the leftover gives way and the new day gets its own running timer", async () => {
      const kept = { ...runningOn(buffersDay.id, at(19)), isRunning: false, lastResumedAt: null, elapsedMs: 47 * 60_000 };
      const first = setup({ timer: kept, now: at(20) });
      await first.actions.dismissLogging(buffersDay.id);
      const leftover = first.timer.current;
      expect(leftover).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, isRunning: false, elapsedMs: 47 * 60_000 });

      const next = setup({ timer: leftover, now: at(9, 0, 16) });
      expect(await next.actions.startOccurrence(days[0].id)).toEqual({ minutes: 47, finishedDayId: null, loggedDayId: null });
      expect(next.timer.current).toMatchObject({ occurrenceId: days[0].id, elapsedMs: 0, isRunning: true, detachedFrom: null });
    });

    test("Skip stops a running timer there, so it doesn't run on overnight", async () => {
      const { actions, timer } = setup({ timer: runningOn(buffersDay.id, at(18)), now: at(18, 5) });
      await actions.skipOccurrence(buffersDay.id, "Too tired");
      expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, isRunning: false, elapsedMs: 5 * 60_000 });
    });

    test("Mark done leaves a leftover alone instead of logging it for the day", async () => {
      const leftover = { ...runningOn(null, at(18)), detachedFrom: days[0].id, isRunning: false, lastResumedAt: null, elapsedMs: 5 * 60_000 };
      const { actions, timer } = setup({ timer: leftover, now: at(19) });
      expect(await actions.markDone(buffersDay.id)).toBeNull();
      expect(timer.current).toBe(leftover);
    });

    test("resuming a leftover makes it a session in progress again", () => {
      const leftover = { ...runningOn(null, at(18)), detachedFrom: days[0].id, isRunning: false, lastResumedAt: null, elapsedMs: 5 * 60_000 };
      const { actions, timer } = setup({ timer: leftover, now: at(19) });
      actions.resumeTimer();
      expect(timer.current).toMatchObject({ isRunning: true, lastResumedAt: at(19), detachedFrom: null });
    });

    test("Stop & log for a day it can't log against marks the timer as a leftover", () => {
      const kept = { ...runningOn(buffersDay.id, at(18)), isRunning: false, lastResumedAt: null, elapsedMs: 10 * 60_000 };
      const { actions, timer } = setup({ timer: kept, occurrences: withDay(buffersDay.id, { status: "skipped" }), now: at(19) });
      expect(actions.stopTimer()?.occurrenceId).toBeNull();
      expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id });
    });
  });

  describe("Study now and Start", () => {
    test("a paused Study now session is taken over and resumed by Start", async () => {
      const paused = { ...runningOn(null, at(18)), isRunning: false, lastResumedAt: null, elapsedMs: 15 * 60_000 };
      const { actions, timer } = setup({ timer: paused, now: at(19) });
      expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
      expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: true, lastResumedAt: at(19), elapsedMs: 15 * 60_000 });
    });

    test("a Study now session from an earlier day is replaced, not counted toward today's day", async () => {
      const lastNight = runningOn(null, at(23, 0, 14));
      const { actions, timer } = setup({ timer: lastNight, now: at(8) });
      expect(await actions.startOccurrence(buffersDay.id)).toEqual({ minutes: 540, finishedDayId: null, loggedDayId: null });
      expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0, startedAt: at(8) });
    });

    test("Start on the day its own paused timer is on resumes that timer", async () => {
      const paused = { ...runningOn(buffersDay.id, at(18)), isRunning: false, lastResumedAt: null, elapsedMs: 15 * 60_000 };
      const { actions, timer } = setup({ timer: paused, now: at(19) });
      expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
      expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: true, elapsedMs: 15 * 60_000 });
    });

    test("a replaced timer that held under a minute isn't reported", async () => {
      const { actions } = setup({ timer: runningOn(days[0].id, at(19)), now: at(19, 0) + 20_000 });
      expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
    });
  });

  describe("a day that already has its log (Stop & log before Mark done)", () => {
    const sessions = [{ id: "s1", occurrenceId: buffersDay.id, date: "2026-06-15", topicId: "t", minutes: 30 } as McatSession];

    test("Mark done leaves a Study now session alone, since a second log for the day would fail", async () => {
      const studyNow = runningOn(null, at(18, 30));
      const { actions, timer } = setup({ timer: studyNow, sessions, occurrences: inProgress(buffersDay.id), now: at(19) });
      expect(await actions.markDone(buffersDay.id)).toBeNull();
      expect(timer.current).toBe(studyNow);
    });

    test("Start (Do now) takes no timer for it and leaves a Study now session alone", async () => {
      const studyNow = runningOn(null, at(18, 30));
      const { actions, timer } = setup({ timer: studyNow, sessions, now: at(19) });
      expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
      expect(repo.rpcStartOccurrence).toHaveBeenCalled();
      expect(timer.current).toBe(studyNow);
    });
  });

  test("rescheduling the day a timer is on stops the timer there and keeps its minutes as a leftover", async () => {
    const { actions, timer } = setup({ timer: runningOn(buffersDay.id, at(18)), occurrences: inProgress(buffersDay.id), now: at(18, 20) });
    await actions.moveOccurrence(buffersDay.id, "2026-06-20");
    expect(timer.current).toMatchObject({ occurrenceId: null, detachedFrom: buffersDay.id, isRunning: false, elapsedMs: 20 * 60_000 });
  });

  test("Stop & log for a day another start moved back to available logs ad hoc", () => {
    const occurrences = days.map((d) => (d.id === buffersDay.id ? { ...d, status: "available" as const } : d));
    const { actions } = setup({ timer: runningOn(buffersDay.id, at(18)), occurrences, now: at(18, 20) });
    expect(actions.stopTimer()).toMatchObject({ occurrenceId: null, minutes: 20 });
  });

  describe("Topic details Start session", () => {
    test("points a timer in progress at the topic, keeping its minutes and day", () => {
      const running = runningOn(buffersDay.id, at(18));
      const { actions, timer } = setup({ timer: running, now: at(19) });
      expect(actions.startTopicSession("cars-practice-cars-main-idea")).toBeNull();
      expect(timer.current).toEqual({ ...running, topicId: "cars-practice-cars-main-idea" });
    });

    test("never retargets a timer kept for a finished day: it gives way and its minutes are reported", () => {
      const kept = { ...runningOn(buffersDay.id, at(18)), isRunning: false, lastResumedAt: null, elapsedMs: 47 * 60_000 };
      const occurrences = finishedInDailyOs(buffersDay.id, at(18, 47));
      const { actions, timer } = setup({ timer: kept, occurrences, now: at(19) });
      expect(actions.startTopicSession("cars-practice-cars-main-idea")).toEqual({ minutes: 47, finishedDayId: buffersDay.id, loggedDayId: null });
      expect(timer.current).toMatchObject({ topicId: "cars-practice-cars-main-idea", occurrenceId: null, elapsedMs: 0, isRunning: true });
    });

    test("starts a session when there is no timer", () => {
      const { actions, timer } = setup({ now: at(19) });
      expect(actions.startTopicSession("cars-practice-cars-main-idea")).toBeNull();
      expect(timer.current).toMatchObject({ topicId: "cars-practice-cars-main-idea", occurrenceId: null, isRunning: true });
    });
  });
});

describe("third review fixes: every pause records when it happened", () => {
  const at = (hour: number, minute = 0, day = 15) => new Date(2026, 5, day, hour, minute).getTime();
  const runningOn = (occurrenceId: string | null, since: number): ActiveMcatSession => ({
    topicId: "chemical-processes-buffers", elapsedMs: 0, isRunning: true, lastResumedAt: since, startedAt: since, occurrenceId,
  });

  test("Pause, Stop & log, Mark done and Skip each record the pause time; Start begins with none", async () => {
    const paused = setup({ timer: runningOn(null, at(19)), now: at(19, 30) });
    paused.actions.pauseTimer();
    expect(paused.timer.current).toMatchObject({ isRunning: false, pausedAt: at(19, 30) });

    const stopped = setup({ timer: runningOn(null, at(19)), now: at(19, 45) });
    stopped.actions.stopTimer();
    expect(stopped.timer.current).toMatchObject({ isRunning: false, pausedAt: at(19, 45) });

    const done = setup({ timer: runningOn(buffersDay.id, at(19)), occurrences: inProgress(buffersDay.id), now: at(20) });
    await done.actions.markDone(buffersDay.id);
    expect(done.timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: false, pausedAt: at(20) });

    const skipped = setup({ timer: runningOn(buffersDay.id, at(19)), now: at(19, 50) });
    await skipped.actions.skipOccurrence(buffersDay.id, "sick");
    expect(skipped.timer.current).toMatchObject({ detachedFrom: buffersDay.id, isRunning: false, pausedAt: at(19, 50) });

    const started = setup({ now: at(21) });
    await started.actions.startOccurrence(buffersDay.id);
    expect(started.timer.current).toMatchObject({ isRunning: true, pausedAt: null });
  });
});


describe("pick up from today", () => {
  const dayAfter = (dateKey: string, n: number) => {
    const d = new Date(`${dateKey}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  test("moves every day left onto one date each from today, with each date's local midnight as the due time", async () => {
    const { actions } = setup();
    const result = await actions.pickUpFromToday();
    expect(result).toEqual({ moved: 70, startsOn: "2026-06-15", endsOn: "2026-08-23" });
    expect(repo.rpcMoveOccurrence).toHaveBeenCalledTimes(70);
    expect(repo.rpcMoveOccurrence).toHaveBeenCalledWith(days[0].id, "2026-06-15", new Date("2026-06-15T00:00:00").toISOString());
    expect(repo.rpcMoveOccurrence).toHaveBeenCalledWith(days[69].id, "2026-08-23", new Date("2026-08-23T00:00:00").toISOString());
  });

  test("plans from the newest load, so a second press after a partial run moves only what is left", async () => {
    // The first press moved days 1-10 onto Jun 15-24 before failing; days 11-14 are still behind.
    const partial = days.map((d, i) => (i < 10 ? { ...d, planned_date: dayAfter("2026-06-15", i) } : d));
    const { actions } = setup({ latestPlan: { occurrences: partial, sessions: [] } });
    const result = await actions.pickUpFromToday();
    expect(result).toEqual({ moved: 60, startsOn: "2026-06-15", endsOn: "2026-08-23" });
    expect(repo.rpcMoveOccurrence).not.toHaveBeenCalledWith(days[0].id, expect.anything(), expect.anything());
    expect(repo.rpcMoveOccurrence).toHaveBeenCalledWith(days[10].id, "2026-06-25", expect.any(String));
  });

  test("a timer on a day that starts over stops there, keeping its minutes, as with Reschedule", async () => {
    const started = 1_000_000 - 20 * 60_000;
    const occurrences = days.map((d, i) => (i === 0 ? { ...d, status: "in_progress" as const, started_at: "2026-06-10T15:00:00Z" } : d));
    const timer = { topicId: "x", elapsedMs: 0, isRunning: true, lastResumedAt: started, startedAt: started, occurrenceId: days[0].id };
    const { actions, timer: store } = setup({ occurrences, timer });
    await actions.pickUpFromToday();
    expect(store.current).toMatchObject({ occurrenceId: null, detachedFrom: days[0].id, isRunning: false, elapsedMs: 20 * 60_000 });
  });

  test("a failure stops further moves and says how far it got", async () => {
    let calls = 0;
    vi.mocked(repo.rpcMoveOccurrence).mockImplementation(async () => {
      calls += 1;
      if (calls === 10) throw new Error("network down");
    });
    const { actions } = setup();
    await expect(actions.pickUpFromToday()).rejects.toThrow(/^moved \d+ of 70 days, then network down\. Press it again to move the rest\.$/);
    expect(calls).toBeLessThan(15);
    vi.mocked(repo.rpcMoveOccurrence).mockImplementation(async () => undefined);
  });

  test("nothing dated before today: nothing to do", async () => {
    const onTime = days.map((d, i) => ({ ...d, planned_date: dayAfter("2026-06-15", i) }));
    const { actions } = setup({ occurrences: onTime });
    expect(await actions.pickUpFromToday()).toBeNull();
    expect(repo.rpcMoveOccurrence).not.toHaveBeenCalled();
  });
});
