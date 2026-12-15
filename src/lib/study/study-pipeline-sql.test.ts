import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcatTestDb, type McatTestDb } from "@/lib/mcat/sql/test-db";

// The study pipeline migration runs with every other migration in PGlite.
// These checks cover what the browser relies on: RLS isolation, grants, and
// the constraints that keep the record honest.
let t: McatTestDb;
let alice: string;
let bob: string;
let courseId: string;

beforeAll(async () => {
  t = await createMcatTestDb();
  alice = await t.createUser();
  bob = await t.createUser();
  await t.asUser(alice);
  const { rows } = await t.db.query<{ id: string }>(
    "insert into public.study_courses (user_id, course_name, professor) values ($1, 'BIOC 301', 'Dr. Lee') returning id",
    [alice]
  );
  courseId = rows[0].id;
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

describe("study pipeline tables", () => {
  it("keeps each user's rows private", async () => {
    await t.asUser(bob);
    const { rows } = await t.db.query("select * from public.study_courses");
    expect(rows).toHaveLength(0);
    await expect(
      t.db.query(
        "insert into public.study_courses (user_id, course_name) values ($1, 'x')",
        [alice]
      )
    ).rejects.toThrow();
  });

  it("logs a session, a topic and a level change", async () => {
    await t.asUser(alice);
    const session = await t.db.query<{ id: string }>(
      `insert into public.study_sessions (user_id, course_id, mode, solved_independently, solved_with_hints, error_types, continuation_record)
       values ($1, $2, 'diagnostic', 3, 2, array['recall','method'], 'Next: inhibitors') returning id`,
      [alice, courseId]
    );
    const topic = await t.db.query<{ id: string }>(
      "insert into public.study_topics (user_id, course_id, name, mastery_level) values ($1, $2, 'Enzyme inhibition', 3) returning id",
      [alice, courseId]
    );
    await t.db.query(
      `insert into public.study_topic_events (user_id, topic_id, session_id, from_level, to_level, error_type)
       values ($1, $2, $3, 3, 4, 'recall')`,
      [alice, topic.rows[0].id, session.rows[0].id]
    );
    const { rows } = await t.db.query(
      "select * from public.study_topic_events"
    );
    expect(rows).toHaveLength(1);
  });

  it("rejects unknown error types, modes and mastery levels", async () => {
    await t.asUser(alice);
    await expect(
      t.db.query(
        "insert into public.study_sessions (user_id, course_id, mode, error_types) values ($1, $2, 'diagnostic', array['laziness'])",
        [alice, courseId]
      )
    ).rejects.toThrow();
    await expect(
      t.db.query(
        "insert into public.study_sessions (user_id, course_id, mode) values ($1, $2, 'cramming')",
        [alice, courseId]
      )
    ).rejects.toThrow();
    await expect(
      t.db.query(
        "insert into public.study_topics (user_id, course_id, name, mastery_level) values ($1, $2, 'x', 7)",
        [alice, courseId]
      )
    ).rejects.toThrow();
  });

  it("only accepts unassisted attempts confirmed as no-AI", async () => {
    await t.asUser(alice);
    await expect(
      t.db.query(
        `insert into public.study_unassisted_attempts (user_id, course_id, items_attempted, items_correct, no_ai_confirmed)
         values ($1, $2, 10, 6, false)`,
        [alice, courseId]
      )
    ).rejects.toThrow();
  });
});
