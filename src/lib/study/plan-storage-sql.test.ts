import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createMcatTestDb, type McatTestDb } from "@/lib/mcat/sql/test-db";

import type { StudyPlan } from "@/lib/study/plan";
import { loadPlans, savePlan, deletePlan } from "./plan-storage";

// Verify the real PostgREST query builder without live credentials or any network traffic.
const http = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/lib/supabase-client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("https://example.invalid", "test-only", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: http },
    }),
  };
});

let t: McatTestDb;
let alice: string;
let bob: string;
let course: string;
const plan: StudyPlan = {
  schema: "life-os-study-plan/1",
  id: "fall-01",
  course: "BIO 171",
  title: "First unit",
  steps: [
    {
      id: "a",
      date: "2027-01-10",
      title: "Recall",
      minutes: 20,
      action: "Recall the first lecture.",
      mode: "retrieval",
    },
  ],
};

beforeAll(async () => {
  t = await createMcatTestDb();
  alice = await t.createUser();
  bob = await t.createUser();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

async function newCourse() {
  const { rows } = await t.db.query<{ id: string }>(
    "insert into public.study_courses (user_id, course_name) values ($1, $2) returning id",
    [alice, plan.course]
  );
  return rows[0].id;
}

beforeEach(async () => {
  await t.asUser(alice);
  course = await newCourse();
});

async function insertPlan(
  userId = alice,
  courseId = course,
  id = plan.id,
  payload: unknown = plan
) {
  const { rows } = await t.db.query<{ revision: number }>(
    "insert into public.study_plans (user_id, course_id, plan_id, payload) values ($1,$2,$3,$4) returning revision",
    [userId, courseId, id, JSON.stringify(payload)]
  );
  return rows[0].revision;
}

async function writeIfCurrent(revision: number, remove = false) {
  const statement = remove
    ? "delete from public.study_plans"
    : 'update public.study_plans set payload = payload || \'{"title":"Second pass"}\'::jsonb';
  const { rows } = await t.db.query<{ revision: number }>(
    `${statement} where user_id = $1 and course_id = $2 and plan_id = $3 and revision = $4 returning revision`,
    [alice, course, plan.id, revision]
  );
  return rows[0]?.revision;
}

describe("study plan storage", () => {
  it("prevents reading, forging, editing and deleting another user's plans", async () => {
    const version = await insertPlan();
    await t.asUser(bob);
    expect((await t.db.query("select * from public.study_plans")).rows).toEqual(
      []
    );
    await expect(insertPlan(alice)).rejects.toMatchObject({ code: "42501" });
    await expect(insertPlan(bob)).rejects.toMatchObject({ code: "23503" });
    expect(await writeIfCurrent(version)).toBeUndefined();
    expect(await writeIfCurrent(version, true)).toBeUndefined();
    await t.asAnon();
    await expect(
      t.db.query("select * from public.study_plans")
    ).rejects.toMatchObject({ code: "42501" });
    await t.asUser(alice);
    expect(await writeIfCurrent(version, true)).toBe(version);
  });

  it("supports several plans per course and reusing the same ID across courses", async () => {
    const other = await newCourse();
    await insertPlan();
    await insertPlan(alice, other);
    await insertPlan(alice, course, "spring", { ...plan, id: "spring" });
    await expect(insertPlan()).rejects.toMatchObject({ code: "23505" });
    await t.db.query("delete from public.study_courses where id = $1", [
      course,
    ]);
    const { rows } = await t.db.query(
      "select course_id from public.study_plans where course_id in ($1,$2)",
      [course, other]
    );
    expect(rows).toEqual([{ course_id: other }]);
  });

  it("guards updates and deletes even after the same plan is imported again", async () => {
    const v1 = await insertPlan();
    const v2 = await writeIfCurrent(v1);
    expect(v2).toBeGreaterThan(v1);
    expect(await writeIfCurrent(v1)).toBeUndefined();
    expect(await writeIfCurrent(v1, true)).toBeUndefined();
    expect(await writeIfCurrent(v2, true)).toBe(v2);
    const v3 = await insertPlan();
    expect(v3).toBeGreaterThan(v2);
    expect(await writeIfCurrent(v1, true)).toBeUndefined();
    expect(await writeIfCurrent(v2)).toBeUndefined();
    await expect(
      t.db.query("update public.study_plans set revision = 1")
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      t.db.query("update public.study_plans set course_id = $1", [course])
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("rejects malformed or mismatched plan envelopes", async () => {
    for (const bad of [
      {},
      { ...plan, id: "other" },
      { ...plan, schema: "bad" },
      { ...plan, steps: [] },
      { ...plan, title: " " },
      { ...plan, questions: [] },
      { ...plan, steps: undefined },
    ]) {
      await expect(
        insertPlan(alice, course, plan.id, bad)
      ).rejects.toMatchObject({ code: "23514" });
    }
  });
});

describe("study plan requests", () => {
  it("uses the full key and checks the revision before editing or deleting", async () => {
    http.mockClear();
    const row = { course_id: course, payload: plan, revision: 45 };
    http
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json([row]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]));
    const saved = await savePlan(alice, course, plan, null);
    expect(saved).toEqual({ courseId: course, plan, revision: 45 });
    expect(await loadPlans(alice)).toEqual([saved]);
    await expect(savePlan(alice, course, plan, saved.revision)).rejects.toThrow(
      /Reload/
    );
    await expect(deletePlan(alice, saved)).rejects.toThrow(/Reload/);
    expect(http.mock.calls.map(([, init]) => init?.method)).toEqual([
      "POST",
      "GET",
      "PATCH",
      "DELETE",
    ]);
    for (const [url] of http.mock.calls.slice(2)) {
      const params = new URL(String(url)).searchParams;
      expect(Object.fromEntries(params)).toMatchObject({
        user_id: "eq." + alice,
        course_id: "eq." + course,
        plan_id: "eq." + plan.id,
        revision: "eq.45",
      });
    }
  });
});
