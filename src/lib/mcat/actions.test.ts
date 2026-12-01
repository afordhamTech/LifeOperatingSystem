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

function setup(
  options: {
    timer?: ActiveMcatSession | null;
    planInstance?: McatPlanInstance | null;
    now?: number;
    occurrences?: typeof days;
    sessions?: McatSession[];
    topics?: McatTopic[];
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

  test("starting a day takes over a timer that is on no day, keeping its minutes and topic", async () => {
    const running = { topicId: "x", elapsedMs: 5, isRunning: true, lastResumedAt: 1, startedAt: 1, occurrenceId: null };
    const { actions, timer } = setup({ timer: running });
    expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
    expect(timer.current).toEqual({ ...running, occurrenceId: buffersDay.id });
  });

  test("starting a day leaves a timer on another open day alone", async () => {
    const running = { topicId: "x", elapsedMs: 5, isRunning: true, lastResumedAt: 1, startedAt: 1, occurrenceId: days[0].id };
    const { actions, timer } = setup({ timer: running });
    expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
    expect(timer.current).toBe(running);
  });

  test("marking a timed day done pauses the timer on that day and returns a log prefill with the real minutes", async () => {
    const started = 1_000_000 - 47 * 60_000;
    const timed = { topicId: "chemical-processes-buffers", elapsedMs: 0, isRunning: true, lastResumedAt: started, startedAt: started, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: timed });
    const prefill = await actions.markDone(buffersDay.id);
    expect(repo.rpcMarkDone).toHaveBeenCalledWith(buffersDay.id, null);
    // Kept, so "log later" doesn't lose the minutes; logging the day clears it.
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, isRunning: false, lastResumedAt: null, elapsedMs: 47 * 60_000 });
    expect(prefill).toEqual({ occurrenceId: buffersDay.id, topicId: "chemical-processes-buffers", minutes: 47 });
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
    expect(actions.stopTimer()).toEqual({ occurrenceId: null, topicId: "t1", minutes: 15 });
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

  test("skipping a timed day keeps the minutes but unlinks the timer from the skipped day", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.skipOccurrence(buffersDay.id, "Sick");
    expect(timer.current).toMatchObject({ occurrenceId: null, elapsedMs: 600_000, topicId: "chemical-processes-buffers" });
  });

  test("skipping a different day leaves the timer's link alone", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.skipOccurrence(days[0].id, "Sick");
    expect(timer.current?.occurrenceId).toBe(buffersDay.id);
  });

  test("restarting the plan unlinks a timer from the old plan's day", async () => {
    const { actions, timer } = setup({ timer: timedOn(buffersDay.id) });
    await actions.restartPlan("2026-12-01");
    expect(timer.current).toMatchObject({ occurrenceId: null, elapsedMs: 600_000 });
  });
});

describe("pre-promotion review fixes", () => {
  const minutesAgo = (m: number) => 1_000_000 - m * 60_000;
  const finishedAt = (y: number, mo: number, d: number, h: number) => new Date(y, mo - 1, d, h, 30).toISOString();
  const withDay = (id: string, patch: Partial<(typeof days)[number]>) => days.map((d) => (d.id === id ? { ...d, ...patch } : d));
  const logInput = (occurrenceId: string | null) => ({
    topicId: "chemical-processes-buffers", occurrenceId, minutes: 30, questionsAttempted: 4, questionsCorrect: 3,
    confidenceBefore: null, confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0,
  });

  test("Mark done takes a timer that is on no day (Study now, then Mark done)", async () => {
    const running = { topicId: "t", elapsedMs: 0, isRunning: true, lastResumedAt: minutesAgo(50), startedAt: minutesAgo(50), occurrenceId: null };
    const { actions, timer } = setup({ timer: running });
    expect(await actions.markDone(buffersDay.id)).toEqual({ occurrenceId: buffersDay.id, topicId: "t", minutes: 50 });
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
    expect(await actions.startOccurrence(buffersDay.id)).toEqual({ occurrenceId: days[0].id, topicId: "t", minutes: 23 });
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0, isRunning: true, topicId: "chemical-processes-buffers" });
  });

  test("a finished day's timer gives way silently when that day was already logged elsewhere", async () => {
    const kept = { topicId: "t", elapsedMs: 23 * 60_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: days[0].id };
    const occurrences = withDay(days[0].id, { status: "completed", completed_at: finishedAt(2026, 6, 14, 20) });
    const sessions = [{ id: "s1", occurrenceId: days[0].id, date: "2026-06-14", topicId: "t", minutes: 23 } as McatSession];
    const { actions, timer } = setup({ timer: kept, occurrences, sessions });
    expect(await actions.startOccurrence(buffersDay.id)).toBeNull();
    expect(timer.current).toMatchObject({ occurrenceId: buffersDay.id, elapsedMs: 0 });
  });

  test("logging a plan day clears the timer kept on it", async () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: kept });
    await actions.logSession(logInput(buffersDay.id));
    expect(timer.current).toBeNull();
  });

  test("Nothing to log unlinks a timer from that day but keeps its minutes", async () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const { actions, timer } = setup({ timer: kept });
    await actions.dismissLogging(buffersDay.id);
    expect(repo.dismissMcatOccurrenceLogging).toHaveBeenCalledWith("user-1", buffersDay.id);
    expect(timer.current).toMatchObject({ occurrenceId: null, elapsedMs: 600_000 });
  });

  test("Stop & log for a day already logged elsewhere logs ad hoc instead of failing on the one-log-per-day index", () => {
    const kept = { topicId: "t", elapsedMs: 600_000, isRunning: false, lastResumedAt: null, startedAt: 1, occurrenceId: buffersDay.id };
    const sessions = [{ id: "s1", occurrenceId: buffersDay.id, date: "2026-06-15", topicId: "t", minutes: 10 } as McatSession];
    const { actions, timer } = setup({ timer: kept, sessions });
    expect(actions.stopTimer()).toEqual({ occurrenceId: null, topicId: "t", minutes: 10 });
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
