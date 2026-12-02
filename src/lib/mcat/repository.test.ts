import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, test, vi } from "vitest";

const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let rpcError: { message: string } | null = null;

// Table statements, recorded call by call ("from", then the builder's methods).
const tableCalls: unknown[][] = [];
let tableResult: { data: unknown[] | null; error: { message: string } | null } = { data: [], error: null };
const tableQuery = {
  update: (...args: unknown[]) => (tableCalls.push(["update", ...args]), tableQuery),
  eq: (...args: unknown[]) => (tableCalls.push(["eq", ...args]), tableQuery),
  is: (...args: unknown[]) => (tableCalls.push(["is", ...args]), tableQuery),
  select: async (...args: unknown[]) => (tableCalls.push(["select", ...args]), tableResult),
};

vi.mock("@/lib/supabase-client", () => ({
  hasSupabaseConfig: true,
  supabase: {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return { data: { ok: true }, error: rpcError };
    }),
    from: (table: string) => (tableCalls.push(["from", table]), tableQuery),
  },
}));

const repo = await import("./repository");
const { getSeedMcatTopics } = await import("./foundation");

const RPC_SQL = readFileSync(
  fileURLToPath(new URL("../../../supabase/migrations/20261129100100_mcat_control_center_rpcs.sql", import.meta.url)),
  "utf8",
);

/** Parameter names each SQL function declares, from the migration file. */
function sqlParams(fn: string): string[] {
  const match = new RegExp(`create or replace function public\\.${fn}\\(([\\s\\S]*?)\\)\\s*returns`).exec(RPC_SQL);
  if (!match) throw new Error(`function ${fn} not found in the RPC migration`);
  return match[1]
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean)
    .sort();
}

const topicRow = {
  topic_id: "chemical-processes-buffers", status: "Learning now" as const, weakness: 5, retest_urgency: 3,
  questions_attempted: 1, questions_correct: 1, explanation_confidence: 6, retest_success: 0, flashcards_due: 0,
  last_reviewed: "2026-06-02", last_retested: null, next_review_date: null, interval_days: 0, ease_factor: 2.5,
  last_reviewed_at: null,
};

const seedPayload = {
  templateKey: "t", phaseName: "p", seedStartDate: "2026-06-01", seedEndDate: "2026-08-09",
  totalPlannedMinutes: 1, occurrences: [],
};

beforeEach(() => {
  rpcCalls.length = 0;
  rpcError = null;
  tableCalls.length = 0;
  tableResult = { data: [], error: null };
});

describe("RPC wrappers match the SQL signatures", () => {
  const cases: [string, () => Promise<unknown>][] = [
    ["mcat_seed_phase0", () => repo.rpcSeedPhase0(seedPayload)],
    ["mcat_restart_plan", () => repo.rpcRestartPlan(seedPayload)],
    ["mcat_start_occurrence", () => repo.rpcStartOccurrence("occ", { title: "x" })],
    ["mcat_mark_done", () => repo.rpcMarkDone("occ")],
    ["mcat_log_session", () => repo.rpcLogSession({
      occurrence_id: null, date: "2026-06-02", topic_id: "t", minutes: 1, questions_attempted: 0,
      questions_correct: 0, confidence_before: null, confidence_after: null, mistake_types: [], notes: "",
      flashcards_made: 0,
    }, topicRow)],
    ["mcat_log_error", () => repo.rpcLogError({ date: "2026-06-02", topic_id: "t", type: "Concept gap", note: "" }, topicRow)],
    ["mcat_skip_occurrence", () => repo.rpcSkipOccurrence("occ", "Sick")],
    ["mcat_move_occurrence", () => repo.rpcMoveOccurrence("occ", "2026-06-20", "2026-06-20T04:00:00.000Z")],
  ];

  test.each(cases)("%s receives exactly the declared parameters", async (fn, call) => {
    await call();
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe(fn);
    expect(Object.keys(rpcCalls[0].args).sort()).toEqual(sqlParams(fn));
  });

  test("an RPC error is thrown, never swallowed", async () => {
    rpcError = { message: "MCAT occurrence x is completed, so it cannot be skipped" };
    await expect(repo.rpcSkipOccurrence("occ", "Sick")).rejects.toThrow(/cannot be skipped/);
  });
});

describe("mergeTopicRows (topic merge contract, spec §6)", () => {
  test("with no stored rows every topic is the code default", () => {
    expect(repo.mergeTopicRows([])).toEqual(getSeedMcatTopics());
  });

  test("a stored row overlays only the mutable fields", () => {
    const seed = getSeedMcatTopics()[0];
    const [merged] = repo.mergeTopicRows([{ ...topicRow, topic_id: seed.id, weakness: 9, questions_attempted: 12 }]);
    expect(merged).toMatchObject({ id: seed.id, title: seed.title, unit: seed.unit, yieldScore: seed.yieldScore, weakness: 9, questionsAttempted: 12, status: "Learning now" });
  });

  test("numeric columns that arrive as strings are coerced", () => {
    const seed = getSeedMcatTopics()[0];
    const [merged] = repo.mergeTopicRows([{ topic_id: seed.id, weakness: "6.5" as unknown as number }]);
    expect(merged.weakness).toBe(6.5);
  });

  test("an unknown stored topic id is ignored (the catalog is code-owned)", () => {
    expect(repo.mergeTopicRows([{ topic_id: "no-such-topic", weakness: 9 }]).some((t) => t.id === "no-such-topic")).toBe(false);
  });
});

describe("row mappers", () => {
  test("mapSessionRow keeps the plan-day link and a null confidence", () => {
    const session = repo.mapSessionRow({
      id: "s1", date: "2026-05-01", topic_id: "t1", minutes: 35, questions_attempted: 10, questions_correct: 7,
      confidence_before: null, confidence_after: 6, mistake_types: ["Concept gap"], notes: null, flashcards_made: 5,
      occurrence_id: "occ-9",
    });
    expect(session).toMatchObject({ occurrenceId: "occ-9", confidenceBefore: null, confidenceAfter: 6, notes: "" });
  });

  test("mapErrorRow keeps created_at", () => {
    expect(repo.mapErrorRow({ id: "e1", date: "2026-05-01", topic_id: "t", type: "Concept gap", note: null, resolved: true, created_at: "2026-05-01T08:00:00Z" }))
      .toMatchObject({ createdAt: "2026-05-01T08:00:00Z", resolved: true, note: "" });
  });

  test("mapCarsRow maps arrays and counts", () => {
    expect(repo.mapCarsRow({ id: "c1", date: "2026-05-01", passages: 2, questions_attempted: 12, questions_correct: 9, error_types: ["Tone miss"], minutes: 24 }))
      .toMatchObject({ passages: 2, errorTypes: ["Tone miss"], minutes: 24 });
  });

  test("mapOccurrenceRow keeps logging_dismissed_at and the task link", () => {
    const occurrence = repo.mapOccurrenceRow({
      id: "o1", user_id: "u", plan_instance_id: "p", template_key: "t", template_day_index: 3,
      template_week_index: 1, planned_date: "2026-06-03", learning_type: "foundation study", topic: "buffers",
      title: "Day 3", description: null, estimated_minutes: 60, status: "completed", completed_at: "2026-06-03T20:00:00Z",
      linked_task_id: "task-1", generated_from: {}, logging_dismissed_at: "2026-06-04T09:00:00Z",
    });
    expect(occurrence).toMatchObject({ id: "o1", status: "completed", linked_task_id: "task-1", logging_dismissed_at: "2026-06-04T09:00:00Z" });
  });
});

describe("the automatic pause at a day's finish (fourth review)", () => {
  const running = {
    topicId: "t", elapsedMs: 600_000, isRunning: true, lastResumedAt: 1_765_000_000_000, startedAt: 1_764_990_000_000,
    pausedAt: null, occurrenceId: "occ-1", detachedFrom: null,
  };
  const paused = { ...running, elapsedMs: 1_800_000, isRunning: false, lastResumedAt: null, pausedAt: 1_765_000_100_000 };

  test("updates the saved timer only while it is still this running stretch", async () => {
    tableResult = { data: [{ user_id: "u" }], error: null };
    await expect(repo.saveMcatActiveSessionIfStillRunning("u", running, paused)).resolves.toBe(true);
    expect(tableCalls).toEqual([
      ["from", "mcat_foundation_states"],
      ["update", { active_session: paused }],
      ["eq", "user_id", "u"],
      ["eq", "active_session->>isRunning", "true"],
      ["eq", "active_session->>startedAt", "1764990000000"],
      ["eq", "active_session->>lastResumedAt", "1765000000000"],
      ["eq", "active_session->>topicId", "t"],
      ["eq", "active_session->>occurrenceId", "occ-1"],
      ["select", "user_id"],
    ]);
  });

  test("a saved timer changed on another device matches no row, so nothing is overwritten", async () => {
    await expect(repo.saveMcatActiveSessionIfStillRunning("u", running, paused)).resolves.toBe(false);
  });

  test("a timer on no day must be on no day in Supabase too", async () => {
    await repo.saveMcatActiveSessionIfStillRunning("u", { ...running, occurrenceId: null }, paused);
    expect(tableCalls).toContainEqual(["is", "active_session->>occurrenceId", null]);
  });

  test("a timer that isn't running is never the one to replace", async () => {
    await expect(repo.saveMcatActiveSessionIfStillRunning("u", paused, paused)).resolves.toBe(false);
    expect(tableCalls).toEqual([]);
  });

  test("an error is thrown, never swallowed", async () => {
    tableResult = { data: null, error: { message: "offline" } };
    await expect(repo.saveMcatActiveSessionIfStillRunning("u", running, paused)).rejects.toThrow("offline");
  });
});
