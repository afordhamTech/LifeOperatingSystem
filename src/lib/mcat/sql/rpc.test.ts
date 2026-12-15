import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { localMidnightIso } from "../materialize";
import { planMcatPickUp } from "../pick-up";
import type { McatPlanOccurrence } from "../plan";
import { createMcatTestDb, type McatTestDb } from "./test-db";

// Behavioral tests for the MCAT RPCs against embedded Postgres with
// Supabase's auth stubbed (spec §14.2, §14.4, §15.1, §15.3).

let t: McatTestDb;

beforeAll(async () => {
  t = await createMcatTestDb();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

const TEMPLATE = "mcat_phase_0_foundation_v1";

// Calendar-date arithmetic with both ends at UTC midnight (spec §14.3).
function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function occurrencesPayload(start: string, count = 70) {
  return Array.from({ length: count }, (_, i) => ({
    template_day_index: i + 1,
    template_week_index: Math.floor(i / 7) + 1,
    planned_date: addDays(start, i),
    learning_type: "foundation study",
    topic: "buffers",
    title: `Day ${i + 1}`,
    description: null,
    estimated_minutes: 60,
    generated_from: { topic_focus: "buffers" },
  }));
}

function taskPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: "Phase 0 study block",
    description: "Linked from the MCAT plan.",
    task_type: "MCAT",
    due_date: "2026-06-01T04:00:00.000Z",
    estimated_minutes: 60,
    priority: "high",
    priority_score: 7.5,
    consequence_level: "medium",
    daily_role: "Must Do",
    notes: "Linked from MCAT plan occurrence.",
    template_phase: "Phase 0 Foundation Builder",
    generated_from: { source: "mcat_active_study" },
    ...overrides,
  };
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const names = Object.keys(args);
  const params = names.map((name, i) => `${name} => $${i + 1}`).join(", ");
  const values = names.map((name) => {
    const value = args[name];
    return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
  });
  const { rows } = await t.db.query<{ result: T }>(`select public.${fn}(${params}) as result`, values);
  return rows[0].result;
}

async function adminQuery<R>(sql: string, params: unknown[] = []): Promise<R[]> {
  await t.asAdmin();
  const { rows } = await t.db.query<R>(sql, params);
  return rows;
}

function seedArgs(start: string) {
  return {
    p_template_key: TEMPLATE,
    p_phase_name: "Phase 0 Foundation Builder",
    p_seed_start_date: start,
    p_seed_end_date: addDays(start, 69),
    p_total_planned_minutes: 4200,
    p_occurrences: occurrencesPayload(start),
  };
}

type OccurrenceRow = {
  id: string;
  template_day_index: number;
  status: string;
  planned_date: string;
  linked_task_id: string | null;
  completed_at: string | null;
  moved_from_date: string | null;
  skipped_reason: string | null;
};

async function activeOccurrences(userId: string): Promise<OccurrenceRow[]> {
  return adminQuery<OccurrenceRow>(
    `select o.id, o.template_day_index, o.status, o.planned_date::text as planned_date,
            o.linked_task_id, o.completed_at::text as completed_at,
            o.moved_from_date::text as moved_from_date, o.skipped_reason
       from public.mcat_plan_occurrences o
       join public.mcat_plan_instances i on i.id = o.plan_instance_id
      where o.user_id = $1 and i.status = 'active'
      order by o.template_day_index`,
    [userId],
  );
}

/** A signed-in user with a seeded 70-day plan starting 2026-06-01. */
async function seededUser(start = "2026-06-01") {
  const userId = await t.createUser();
  await t.asUser(userId);
  await rpc("mcat_seed_phase0", seedArgs(start));
  const occurrences = await activeOccurrences(userId);
  await t.asUser(userId);
  return { userId, occurrences };
}

type TaskRow = {
  id: string;
  status: string;
  source: string | null;
  mcat_occurrence_id: string | null;
  completed_at: string | null;
  archived_at: string | null;
  due_date: string | null;
};

async function tasksFor(userId: string): Promise<TaskRow[]> {
  return adminQuery<TaskRow>(
    `select id, status, source, mcat_occurrence_id, completed_at::text as completed_at,
            archived_at::text as archived_at, due_date::text as due_date
       from public.universal_tasks where user_id = $1 order by created_at`,
    [userId],
  );
}

describe("mcat_seed_phase0", () => {
  test("seeding twice keeps one active plan with 70 days", async () => {
    const userId = await t.createUser();
    await t.asUser(userId);
    const first = await rpc<{ occurrence_count: number }>("mcat_seed_phase0", seedArgs("2026-06-01"));
    await t.asUser(userId);
    const second = await rpc<{ occurrence_count: number; plan_instance_id: string }>(
      "mcat_seed_phase0",
      seedArgs("2026-07-15"),
    );
    expect(first.occurrence_count).toBe(70);
    expect(second.occurrence_count).toBe(70);
    const instances = await adminQuery<{ n: number }>(
      "select count(*)::int as n from public.mcat_plan_instances where user_id = $1 and status = 'active'",
      [userId],
    );
    expect(instances[0].n).toBe(1);
    const days = await activeOccurrences(userId);
    expect(days).toHaveLength(70);
    expect(days[0].planned_date).toBe("2026-06-01"); // the existing plan keeps its dates
  });

  test("a signed-out caller is refused", async () => {
    await t.asAnon();
    await expect(rpc("mcat_seed_phase0", seedArgs("2026-06-01"))).rejects.toThrow(/permission denied/);
  });
});

describe("mcat_start_occurrence", () => {
  test("starting twice creates one task and links it both ways", async () => {
    const { userId, occurrences } = await seededUser();
    const day1 = occurrences[0];
    const first = await rpc<{ task_id: string }>("mcat_start_occurrence", {
      p_occurrence_id: day1.id,
      p_task: taskPayload(),
    });
    await t.asUser(userId);
    const second = await rpc<{ task_id: string }>("mcat_start_occurrence", {
      p_occurrence_id: day1.id,
      p_task: taskPayload(),
    });
    expect(second.task_id).toBe(first.task_id);
    const tasks = await tasksFor(userId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ status: "today", source: "mcat_active_study", mcat_occurrence_id: day1.id });
    const [after] = await activeOccurrences(userId);
    expect(after.status).toBe("in_progress");
    expect(after.linked_task_id).toBe(first.task_id);
  });

  test("starting another day demotes the first to available", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[0].id, p_task: taskPayload() });
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[1].id, p_task: taskPayload() });
    const days = await activeOccurrences(userId);
    expect(days[0].status).toBe("available");
    expect(days[1].status).toBe("in_progress");
  });

  test("a skipped day cannot be started", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_skip_occurrence", { p_occurrence_id: occurrences[0].id, p_reason: "Sick" });
    await t.asUser(userId);
    await expect(
      rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[0].id, p_task: taskPayload() }),
    ).rejects.toThrow(/is skipped, so it cannot be started/);
  });

  test("adopts a legacy seed task for the same template day instead of inserting", async () => {
    const { userId, occurrences } = await seededUser();
    const legacy = await adminQuery<{ id: string }>(
      `insert into public.universal_tasks (user_id, title, source, template_key, template_day_index, status)
       values ($1, 'Legacy day 1', 'mcat_phase_0_seed', $2, 1, 'scheduled') returning id`,
      [userId, TEMPLATE],
    );
    await t.asUser(userId);
    const result = await rpc<{ task_id: string }>("mcat_start_occurrence", {
      p_occurrence_id: occurrences[0].id,
      p_task: taskPayload(),
    });
    expect(result.task_id).toBe(legacy[0].id);
    const tasks = await tasksFor(userId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ source: "mcat_active_study", mcat_occurrence_id: occurrences[0].id });
  });

  test("starting again revives a linked task that was trashed in the Daily OS", async () => {
    const { userId, occurrences } = await seededUser();
    const day1 = occurrences[0];
    const first = await rpc<{ task_id: string }>("mcat_start_occurrence", {
      p_occurrence_id: day1.id,
      p_task: taskPayload(),
    });
    await adminQuery("update public.universal_tasks set status = 'trashed', deleted_at = now() where id = $1", [
      first.task_id,
    ]);
    await t.asUser(userId);
    const second = await rpc<{ task_id: string }>("mcat_start_occurrence", {
      p_occurrence_id: day1.id,
      p_task: taskPayload(),
    });
    expect(second.task_id).toBe(first.task_id);
    const rows = await adminQuery<{ status: string; deleted_at: string | null }>(
      "select status, deleted_at::text as deleted_at from public.universal_tasks where id = $1",
      [first.task_id],
    );
    expect(rows).toEqual([{ status: "today", deleted_at: null }]);
  });

  test("an adopted seed task and a re-started day take the due date the client sends", async () => {
    const { userId, occurrences } = await seededUser();
    const legacy = await adminQuery<{ id: string }>(
      `insert into public.universal_tasks (user_id, title, source, template_key, template_day_index, status, due_date)
       values ($1, 'Legacy day 1', 'mcat_phase_0_seed', $2, 1, 'scheduled', '2026-05-18T04:00:00Z') returning id`,
      [userId, TEMPLATE],
    );
    const dueOf = async () =>
      (
        await adminQuery<{ due: string }>(
          "select to_char(due_date at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI') as due from public.universal_tasks where id = $1",
          [legacy[0].id],
        )
      )[0].due;
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", {
      p_occurrence_id: occurrences[0].id,
      p_task: taskPayload({ due_date: "2026-12-01T05:00:00.000Z" }),
    });
    expect(await dueOf()).toBe("2026-12-01T05:00");
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", {
      p_occurrence_id: occurrences[0].id,
      p_task: taskPayload({ due_date: "2026-12-02T05:00:00.000Z" }),
    });
    expect(await dueOf()).toBe("2026-12-02T05:00");
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", {
      p_occurrence_id: occurrences[0].id,
      p_task: taskPayload({ due_date: null }),
    });
    expect(await dueOf()).toBe("2026-12-02T05:00");
  });

  test("another user's day is not found and nothing is written", async () => {
    const owner = await seededUser();
    const intruder = await t.createUser();
    await t.asUser(intruder);
    await expect(
      rpc("mcat_start_occurrence", { p_occurrence_id: owner.occurrences[0].id, p_task: taskPayload() }),
    ).rejects.toThrow(/not found/);
    expect(await tasksFor(intruder)).toEqual([]);
    expect((await activeOccurrences(owner.userId))[0].status).toBe("planned");
  });
});

describe("mcat_mark_done", () => {
  test("completes the day and its task; a second call keeps the first completed_at", async () => {
    const { userId, occurrences } = await seededUser();
    const day1 = occurrences[0];
    await rpc("mcat_start_occurrence", { p_occurrence_id: day1.id, p_task: taskPayload() });
    await t.asUser(userId);
    await rpc("mcat_mark_done", { p_occurrence_id: day1.id });
    const [firstDone] = await activeOccurrences(userId);
    await t.asUser(userId);
    await rpc("mcat_mark_done", { p_occurrence_id: day1.id });
    const [secondDone] = await activeOccurrences(userId);
    expect(firstDone.status).toBe("completed");
    expect(secondDone.completed_at).toBe(firstDone.completed_at);
    const [task] = await tasksFor(userId);
    expect(task.status).toBe("done");
    expect(task.completed_at).not.toBeNull();
  });

  test("a stale linked_task_id falls back to the task found by mcat_occurrence_id", async () => {
    const { userId, occurrences } = await seededUser();
    const day1 = occurrences[0];
    await rpc("mcat_start_occurrence", { p_occurrence_id: day1.id, p_task: taskPayload() });
    await adminQuery("update public.mcat_plan_occurrences set linked_task_id = null where id = $1", [day1.id]);
    await t.asUser(userId);
    const result = await rpc<{ task_id: string | null }>("mcat_mark_done", { p_occurrence_id: day1.id });
    const [task] = await tasksFor(userId);
    expect(result.task_id).toBe(task.id);
    expect(task.status).toBe("done");
  });

  test("uses p_completed_at when reconciling a task finished in the Daily OS", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_mark_done", {
      p_occurrence_id: occurrences[0].id,
      p_completed_at: "2026-06-01T18:30:00Z",
    });
    const [day1] = await activeOccurrences(userId);
    expect(new Date(day1.completed_at as string).toISOString()).toBe("2026-06-01T18:30:00.000Z");
  });

  test("a skipped day cannot be marked done", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_skip_occurrence", { p_occurrence_id: occurrences[0].id, p_reason: "Travel" });
    await t.asUser(userId);
    await expect(rpc("mcat_mark_done", { p_occurrence_id: occurrences[0].id })).rejects.toThrow(
      /was skipped, so it cannot be marked done/,
    );
  });
});

function sessionPayload(occurrenceId: string | null, overrides: Record<string, unknown> = {}) {
  return {
    occurrence_id: occurrenceId,
    date: "2026-06-02",
    topic_id: "chemical-processes-buffers",
    minutes: 45,
    questions_attempted: 10,
    questions_correct: 7,
    confidence_before: null,
    confidence_after: 6,
    mistake_types: ["Concept gap"],
    notes: "Henderson-Hasselbalch",
    flashcards_made: 4,
    ...overrides,
  };
}

function topicPayload(overrides: Record<string, unknown> = {}) {
  return {
    topic_id: "chemical-processes-buffers",
    status: "Learning now",
    weakness: 5.5,
    retest_urgency: 3,
    questions_attempted: 10,
    questions_correct: 7,
    explanation_confidence: 6,
    retest_success: 0,
    flashcards_due: 4,
    last_reviewed: "2026-06-02",
    last_retested: null,
    next_review_date: null,
    interval_days: 0,
    ease_factor: 2.5,
    last_reviewed_at: null,
    ...overrides,
  };
}

describe("mcat_log_session", () => {
  test("inserts the session and upserts topic progress together", async () => {
    const { userId, occurrences } = await seededUser();
    const result = await rpc<{ session_id: string }>("mcat_log_session", {
      p_session: sessionPayload(occurrences[0].id),
      p_topic: topicPayload(),
    });
    const sessions = await adminQuery<{ id: string; occurrence_id: string; mistake_types: string[]; created_at: string }>(
      "select id, occurrence_id, mistake_types, created_at::text as created_at from public.mcat_sessions where user_id = $1",
      [userId],
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: result.session_id, occurrence_id: occurrences[0].id, mistake_types: ["Concept gap"] });
    expect(sessions[0].created_at).not.toBeNull();
    const topics = await adminQuery<{ status: string; weakness: string }>(
      "select status, weakness::text as weakness from public.mcat_topics where user_id = $1",
      [userId],
    );
    expect(topics).toEqual([{ status: "Learning now", weakness: "5.5" }]);
  });

  test("logging twice for one day is rejected and writes nothing", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_log_session", { p_session: sessionPayload(occurrences[0].id), p_topic: topicPayload() });
    await t.asUser(userId);
    await expect(
      rpc("mcat_log_session", {
        p_session: sessionPayload(occurrences[0].id),
        p_topic: topicPayload({ weakness: 9 }),
      }),
    ).rejects.toThrow(/mcat_sessions_occurrence_unique_idx/);
    const counts = await adminQuery<{ sessions: number; weakness: string }>(
      `select (select count(*)::int from public.mcat_sessions where user_id = $1) as sessions,
              (select weakness::text from public.mcat_topics where user_id = $1) as weakness`,
      [userId],
    );
    expect(counts[0]).toEqual({ sessions: 1, weakness: "5.5" });
  });

  test("a session against another user's day is rejected and writes nothing", async () => {
    const owner = await seededUser();
    const intruder = await t.createUser();
    await t.asUser(intruder);
    await expect(
      rpc("mcat_log_session", { p_session: sessionPayload(owner.occurrences[0].id), p_topic: topicPayload() }),
    ).rejects.toThrow(/not found for current user/);
    const counts = await adminQuery<{ n: number }>(
      "select (select count(*) from public.mcat_sessions where user_id = $1) + (select count(*) from public.mcat_topics where user_id = $1) as n",
      [intruder],
    );
    expect(Number(counts[0].n)).toBe(0);
  });

  test("an ad-hoc session needs no plan day", async () => {
    const userId = await t.createUser();
    await t.asUser(userId);
    await rpc("mcat_log_session", { p_session: sessionPayload(null), p_topic: topicPayload() });
    const sessions = await adminQuery<{ occurrence_id: string | null }>(
      "select occurrence_id from public.mcat_sessions where user_id = $1",
      [userId],
    );
    expect(sessions).toEqual([{ occurrence_id: null }]);
  });
});

describe("mcat_log_error", () => {
  test("inserts the error and applies the topic bump in one transaction", async () => {
    const userId = await t.createUser();
    await t.asUser(userId);
    const result = await rpc<{ error_id: string }>("mcat_log_error", {
      p_error: { date: "2026-06-02", topic_id: "chemical-processes-buffers", type: "Concept gap", note: "pKa mix-up" },
      p_topic: topicPayload({ status: "Learning now", weakness: 7, retest_urgency: 3 }),
    });
    const rows = await adminQuery<{ id: string; resolved: boolean; weakness: string }>(
      `select e.id, e.resolved, t.weakness::text as weakness
         from public.mcat_errors e
         join public.mcat_topics t on t.user_id = e.user_id and t.topic_id = e.topic_id
        where e.user_id = $1`,
      [userId],
    );
    expect(rows).toEqual([{ id: result.error_id, resolved: false, weakness: "7" }]);
  });
});

describe("mcat_skip_occurrence", () => {
  test("skips the day and archives its task", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[0].id, p_task: taskPayload() });
    await t.asUser(userId);
    await rpc("mcat_skip_occurrence", { p_occurrence_id: occurrences[0].id, p_reason: "  Exam week  " });
    const [day1] = await activeOccurrences(userId);
    expect(day1).toMatchObject({ status: "skipped", skipped_reason: "Exam week" });
    const [task] = await tasksFor(userId);
    expect(task.status).toBe("archived");
    expect(task.archived_at).not.toBeNull();
  });

  test("requires a reason", async () => {
    const { occurrences } = await seededUser();
    await expect(rpc("mcat_skip_occurrence", { p_occurrence_id: occurrences[0].id, p_reason: "   " })).rejects.toThrow(
      /Skip reason is required/,
    );
  });

  test("a completed day cannot be skipped", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_mark_done", { p_occurrence_id: occurrences[0].id });
    await t.asUser(userId);
    await expect(rpc("mcat_skip_occurrence", { p_occurrence_id: occurrences[0].id, p_reason: "x" })).rejects.toThrow(
      /is completed, so it cannot be skipped/,
    );
  });
});

describe("mcat_move_occurrence", () => {
  test("keeps the day planned, records the original date, and sets the task due time from p_due_at", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[0].id, p_task: taskPayload() });
    await t.asUser(userId);
    await rpc("mcat_move_occurrence", {
      p_occurrence_id: occurrences[0].id,
      p_new_date: "2026-06-20",
      p_due_at: "2026-06-20T04:00:00Z", // local midnight in UTC-4
    });
    const [day1] = await activeOccurrences(userId);
    expect(day1).toMatchObject({ status: "planned", planned_date: "2026-06-20", moved_from_date: "2026-06-01" });
    const [task] = await tasksFor(userId);
    expect(new Date(task.due_date as string).toISOString()).toBe("2026-06-20T04:00:00.000Z");
    expect(task.status).toBe("scheduled");
  });

  test("moving twice keeps the very first planned date as moved_from_date", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_move_occurrence", { p_occurrence_id: occurrences[0].id, p_new_date: "2026-06-10", p_due_at: null });
    await t.asUser(userId);
    await rpc("mcat_move_occurrence", { p_occurrence_id: occurrences[0].id, p_new_date: "2026-06-12", p_due_at: null });
    const [day1] = await activeOccurrences(userId);
    expect(day1).toMatchObject({ planned_date: "2026-06-12", moved_from_date: "2026-06-01" });
  });

  test("a completed day cannot be moved", async () => {
    const { userId, occurrences } = await seededUser();
    await rpc("mcat_mark_done", { p_occurrence_id: occurrences[0].id });
    await t.asUser(userId);
    await expect(
      rpc("mcat_move_occurrence", { p_occurrence_id: occurrences[0].id, p_new_date: "2026-06-20", p_due_at: null }),
    ).rejects.toThrow(/is completed, so it cannot be rescheduled/);
  });
});

describe("pick up from today (planMcatPickUp through mcat_move_occurrence)", () => {
  type PickUpRow = OccurrenceRow & { started_at: string | null };

  async function planDays(userId: string): Promise<PickUpRow[]> {
    return adminQuery<PickUpRow>(
      `select o.id, o.template_day_index, o.status, o.planned_date::text as planned_date, o.linked_task_id,
              o.completed_at::text as completed_at, o.started_at::text as started_at,
              o.moved_from_date::text as moved_from_date, o.skipped_reason
         from public.mcat_plan_occurrences o where o.user_id = $1 order by o.template_day_index`,
      [userId],
    );
  }

  async function pickUp(userId: string, today: string) {
    const plan = planMcatPickUp((await planDays(userId)) as unknown as McatPlanOccurrence[], today);
    await t.asUser(userId);
    for (const m of plan?.moves ?? []) {
      await rpc("mcat_move_occurrence", { p_occurrence_id: m.occurrenceId, p_new_date: m.to, p_due_at: localMidnightIso(m.to) });
    }
    return plan;
  }

  test("a plan left since May: days left go one a day from today, the day started earlier starts over, finished days stay", async () => {
    const { userId, occurrences } = await seededUser("2026-05-04");
    await rpc("mcat_mark_done", { p_occurrence_id: occurrences[0].id });
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[1].id, p_task: taskPayload() });
    // As if day 1 was finished in May and day 2 opened on Dec 2 (the RPCs stamp now()).
    await adminQuery("update public.mcat_plan_occurrences set completed_at = '2026-05-23T01:53:00Z' where id = $1", [occurrences[0].id]);
    await adminQuery("update public.mcat_plan_occurrences set started_at = '2026-12-02T17:11:00Z' where id = $1", [occurrences[1].id]);

    const plan = await pickUp(userId, "2026-12-15");
    expect(plan).toMatchObject({ daysBehind: 68, dayCount: 69, startsOn: "2026-12-15", endsOn: "2027-02-21" });

    const after = await planDays(userId);
    expect(after[0]).toMatchObject({ status: "completed", planned_date: "2026-05-04", moved_from_date: null });
    expect(after[1]).toMatchObject({ status: "planned", planned_date: "2026-12-15", moved_from_date: "2026-05-05" });
    expect(after.slice(1).map((o) => o.planned_date)).toEqual(
      Array.from({ length: 69 }, (_, i) => addDays("2026-12-15", i)),
    );
    // The started day's Daily OS task follows it to today.
    const [task] = await tasksFor(userId);
    expect(task).toMatchObject({ mcat_occurrence_id: occurrences[1].id, status: "scheduled" });
    expect(new Date(task.due_date as string).toISOString()).toBe(localMidnightIso("2026-12-15"));
    // Nothing is behind any more, so nothing is offered.
    expect(planMcatPickUp((await planDays(userId)) as unknown as McatPlanOccurrence[], "2026-12-15")).toBeNull();
  });
});

describe("mcat_restart_plan", () => {
  test("archives the old plan, skips its open days, archives their open tasks, and seeds a new plan", async () => {
    const { userId, occurrences } = await seededUser("2026-05-19");
    await rpc("mcat_mark_done", { p_occurrence_id: occurrences[0].id });
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[1].id, p_task: taskPayload() });
    await t.asUser(userId);
    const result = await rpc<{ occurrence_count: number; seed_start_date: string }>(
      "mcat_restart_plan",
      seedArgs("2026-12-01"),
    );
    expect(result.occurrence_count).toBe(70);
    expect(result.seed_start_date).toBe("2026-12-01");

    const old = await adminQuery<{ status: string; n: number }>(
      `select o.status, count(*)::int as n
         from public.mcat_plan_occurrences o
         join public.mcat_plan_instances i on i.id = o.plan_instance_id
        where o.user_id = $1 and i.status = 'archived'
        group by o.status order by o.status`,
      [userId],
    );
    expect(old).toEqual([
      { status: "completed", n: 1 },
      { status: "skipped", n: 69 },
    ]);
    const [task] = await tasksFor(userId);
    expect(task.status).toBe("archived");
    const fresh = await activeOccurrences(userId);
    expect(fresh).toHaveLength(70);
    expect(fresh[0]).toMatchObject({ status: "planned", planned_date: "2026-12-01" });
  });

  test("day 1 of the new plan materializes even though old day 1 had a task", async () => {
    const { userId, occurrences } = await seededUser("2026-05-19");
    await rpc("mcat_start_occurrence", { p_occurrence_id: occurrences[0].id, p_task: taskPayload() });
    await t.asUser(userId);
    await rpc("mcat_restart_plan", seedArgs("2026-12-01"));
    const fresh = await activeOccurrences(userId);
    await t.asUser(userId);
    await rpc("mcat_start_occurrence", { p_occurrence_id: fresh[0].id, p_task: taskPayload() });
    const tasks = await tasksFor(userId);
    expect(tasks.map((task) => task.status)).toEqual(["archived", "today"]);
  });
});
