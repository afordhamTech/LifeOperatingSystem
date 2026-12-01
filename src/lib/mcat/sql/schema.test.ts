import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { applyMigration, createMcatTestDb, listMigrationFiles, type McatTestDb } from "./test-db";

let t: McatTestDb;

beforeAll(async () => {
  t = await createMcatTestDb();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

describe("PGlite harness", () => {
  test("auth.uid() follows asUser and clears as admin", async () => {
    const userId = await t.createUser();
    await t.asUser(userId);
    const asUser = await t.db.query<{ uid: string | null }>("select auth.uid() as uid");
    expect(asUser.rows[0].uid).toBe(userId);
    await t.asAdmin();
    const asAdmin = await t.db.query<{ uid: string | null }>("select auth.uid() as uid");
    expect(asAdmin.rows[0].uid).toBeNull();
  });
});

const SCHEMA_MIGRATION = "20261129100000_mcat_control_center_schema.sql";

async function insertOccurrence(userId: string, dayIndex = 1): Promise<string> {
  await t.asAdmin();
  const instance = await t.db.query<{ id: string }>(
    `insert into public.mcat_plan_instances
       (user_id, template_key, phase_name, seed_start_date, seed_end_date, total_planned_minutes, status)
     values ($1, 'tmpl', 'Phase 0', '2026-06-01', '2026-08-09', 4200, 'archived')
     returning id`,
    [userId],
  );
  const occ = await t.db.query<{ id: string }>(
    `insert into public.mcat_plan_occurrences
       (user_id, plan_instance_id, template_key, template_day_index, template_week_index,
        planned_date, learning_type, title, estimated_minutes)
     values ($1, $2, 'tmpl', $3, 1, '2026-06-01', 'foundation study', 'Day', 60)
     returning id`,
    [userId, instance.rows[0].id, dayIndex],
  );
  return occ.rows[0].id;
}

describe("MCAT control center schema migration", () => {
  test("is in the migration folder and re-applies without error", async () => {
    expect(listMigrationFiles()).toContain(SCHEMA_MIGRATION);
    await t.asAdmin();
    await applyMigration(t.db, SCHEMA_MIGRATION);
  });

  test("the four Foundation OS tables exist with RLS enabled", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace
         and relname in ('mcat_topics','mcat_sessions','mcat_errors','mcat_cars_entries')
       order by relname`,
    );
    expect(rows).toEqual([
      { relname: "mcat_cars_entries", relrowsecurity: true },
      { relname: "mcat_errors", relrowsecurity: true },
      { relname: "mcat_sessions", relrowsecurity: true },
      { relname: "mcat_topics", relrowsecurity: true },
    ]);
  });

  test("RLS hides another user's rows and blocks writing as someone else", async () => {
    const a = await t.createUser();
    const b = await t.createUser();
    await t.asAdmin();
    await t.db.query(
      "insert into public.mcat_topics (user_id, topic_id) values ($1, 'x'), ($2, 'x')",
      [a, b],
    );
    await t.asUser(a);
    const visible = await t.db.query<{ user_id: string }>("select user_id from public.mcat_topics");
    expect(visible.rows.map((r) => r.user_id)).toEqual([a]);
    await expect(
      t.db.query("insert into public.mcat_errors (user_id, date, topic_id, type) values ($1, '2026-06-01', 'x', 'Concept gap')", [b]),
    ).rejects.toThrow(/row-level security/);
  });

  test("rejects questions_correct greater than questions_attempted", async () => {
    const a = await t.createUser();
    await t.asAdmin();
    await expect(
      t.db.query(
        `insert into public.mcat_sessions (user_id, date, topic_id, questions_attempted, questions_correct)
         values ($1, '2026-06-01', 'x', 3, 5)`,
        [a],
      ),
    ).rejects.toThrow(/mcat_sessions_questions_chk/);
  });

  test("allows at most one session per plan day, any number of ad-hoc sessions", async () => {
    const a = await t.createUser();
    const occurrenceId = await insertOccurrence(a);
    await t.asAdmin();
    const insert = (occ: string | null) =>
      t.db.query(
        "insert into public.mcat_sessions (user_id, occurrence_id, date, topic_id) values ($1, $2, '2026-06-01', 'x')",
        [a, occ],
      );
    await insert(null);
    await insert(null);
    await insert(occurrenceId);
    await expect(insert(occurrenceId)).rejects.toThrow(/mcat_sessions_occurrence_unique_idx/);
  });

  test("universal_tasks allows one task per user per plan day", async () => {
    const a = await t.createUser();
    const occurrenceId = await insertOccurrence(a);
    await t.asAdmin();
    const insert = () =>
      t.db.query(
        "insert into public.universal_tasks (user_id, title, mcat_occurrence_id) values ($1, 'Study', $2)",
        [a, occurrenceId],
      );
    await insert();
    await expect(insert()).rejects.toThrow(/universal_tasks_user_mcat_occurrence_idx/);
  });

  test("the legacy template-day index only constrains mcat_phase_0_seed tasks", async () => {
    const a = await t.createUser();
    await t.asAdmin();
    const insert = (source: string) =>
      t.db.query(
        `insert into public.universal_tasks (user_id, title, source, template_key, template_day_index)
         values ($1, 'Day 1', $2, 'tmpl', 1)`,
        [a, source],
      );
    await insert("mcat_active_study");
    await insert("mcat_active_study");
    await insert("mcat_phase_0_seed");
    await expect(insert("mcat_phase_0_seed")).rejects.toThrow(/universal_tasks_user_source_template_day_idx/);
  });

  test("adds stage to foundation states and logging_dismissed_at to occurrences", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ table_name: string; column_name: string; column_default: string | null }>(
      `select table_name, column_name, column_default from information_schema.columns
       where table_schema = 'public'
         and ((table_name = 'mcat_foundation_states' and column_name = 'stage')
           or (table_name = 'mcat_plan_occurrences' and column_name = 'logging_dismissed_at'))
       order by table_name`,
    );
    expect(rows.map((r) => `${r.table_name}.${r.column_name}`)).toEqual([
      "mcat_foundation_states.stage",
      "mcat_plan_occurrences.logging_dismissed_at",
    ]);
    expect(rows[0].column_default).toContain("Foundation Builder");
  });
});

const BACKFILL_MIGRATION = "20261130110000_mcat_backfill_occurrence_links.sql";

describe("MCAT occurrence link backfill", () => {
  test("fills mcat_occurrence_id from linked_task_id, keeps existing links, and re-applies", async () => {
    const a = await t.createUser();
    const legacyDay = await insertOccurrence(a, 1);
    const heldDay = await insertOccurrence(a, 2);
    await t.asAdmin();
    const task = async (title: string, occurrenceId: string | null) =>
      (
        await t.db.query<{ id: string }>(
          "insert into public.universal_tasks (user_id, title, mcat_occurrence_id) values ($1, $2, $3) returning id",
          [a, title, occurrenceId],
        )
      ).rows[0].id;
    const legacyTask = await task("Linked only from the plan day", null);
    const holder = await task("Already holds day 2", heldDay);
    const stale = await task("Stale link to day 2", null);
    await t.db.query("update public.mcat_plan_occurrences set linked_task_id = $1 where id = $2", [legacyTask, legacyDay]);
    await t.db.query("update public.mcat_plan_occurrences set linked_task_id = $1 where id = $2", [stale, heldDay]);

    await applyMigration(t.db, BACKFILL_MIGRATION);
    await applyMigration(t.db, BACKFILL_MIGRATION);

    const { rows } = await t.db.query<{ id: string; mcat_occurrence_id: string | null }>(
      "select id, mcat_occurrence_id from public.universal_tasks where user_id = $1",
      [a],
    );
    const linkOf = (id: string) => rows.find((r) => r.id === id)?.mcat_occurrence_id;
    expect(linkOf(legacyTask)).toBe(legacyDay);
    expect(linkOf(holder)).toBe(heldDay);
    expect(linkOf(stale)).toBeNull();
  });
});

const RLS_INITPLAN_MIGRATION = "20261201100000_mcat_plan_instances_rls_initplan.sql";

// Mirrors the Supabase performance advisor's auth_rls_initplan lint: a policy
// that calls auth.uid() outside a scalar subquery re-runs it for every row.
describe("MCAT RLS policies", () => {
  test("call auth.uid() once per statement on every MCAT table", async () => {
    await t.asAdmin();
    await applyMigration(t.db, RLS_INITPLAN_MIGRATION);
    const { rows } = await t.db.query<{ policy: string }>(
      `select tablename || '.' || policyname as policy
       from pg_policies
       where schemaname = 'public'
         and tablename like 'mcat\\_%'
         and (   (qual ~ 'auth\\.uid\\(\\)' and qual !~* 'select auth\\.uid\\(\\)')
              or (with_check ~ 'auth\\.uid\\(\\)' and with_check !~* 'select auth\\.uid\\(\\)'))
       order by 1`,
    );
    expect(rows.map((r) => r.policy)).toEqual([]);
  });

  test("plan instances stay private to their owner", async () => {
    const a = await t.createUser();
    const b = await t.createUser();
    await insertOccurrence(a);
    await t.asUser(b);
    const seen = await t.db.query("select id from public.mcat_plan_instances where user_id = $1", [a]);
    expect(seen.rows).toEqual([]);
    await expect(
      t.db.query(
        `insert into public.mcat_plan_instances
           (user_id, template_key, phase_name, seed_start_date, seed_end_date, total_planned_minutes, status)
         values ($1, 'tmpl', 'Phase 0', '2026-06-01', '2026-08-09', 60, 'archived')`,
        [a],
      ),
    ).rejects.toThrow(/row-level security/);
    await t.asAdmin();
  });
});

// Mirrors the Supabase performance advisor's unindexed_foreign_keys lint: a
// foreign key is covered when some valid index starts with its columns.
// Scoped to MCAT tables (and keys into them) so older Lifeee tables don't
// fail this suite.
describe("MCAT foreign key indexes", () => {
  test("every foreign key on or into an MCAT table has a covering index", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ fkey: string }>(
      `with fks as (
         select ct.conname, cl.relname as table_name, ct.conrelid, ct.conkey
         from pg_constraint ct
         join pg_class cl on cl.oid = ct.conrelid
         join pg_class ref on ref.oid = ct.confrelid
         where ct.contype = 'f'
           and cl.relnamespace = 'public'::regnamespace
           and (cl.relname like 'mcat\\_%' or ref.relname like 'mcat\\_%')
       )
       select fks.table_name || '.' || fks.conname as fkey
       from fks
       where not exists (
         select 1 from pg_index i
         where i.indrelid = fks.conrelid
           and i.indisvalid
           and (string_to_array(i.indkey::text, ' ')::smallint[])[1:array_length(fks.conkey, 1)] = fks.conkey
       )
       order by 1`,
    );
    expect(rows.map((r) => r.fkey)).toEqual([]);
  });
});
