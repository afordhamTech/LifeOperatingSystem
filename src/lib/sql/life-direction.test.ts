import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  applyMigration,
  createMcatTestDb,
  listMigrationFiles,
  type McatTestDb,
} from "@/lib/mcat/sql/test-db";

const MIGRATION = "20261202100000_life_direction.sql";
const TABLES = [
  "life_ambitions",
  "capability_experiments",
  "capability_evidence",
] as const;

let t: McatTestDb;

beforeAll(async () => {
  t = await createMcatTestDb();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

async function insertAmbition(
  userId: string,
  fields: Record<string, unknown> = {}
): Promise<string> {
  const row = { domain: "health", statement: "Become stronger", ...fields };
  const columns = Object.keys(row);
  const { rows } = await t.db.query<{ id: string }>(
    `insert into public.life_ambitions (user_id, ${columns.join(", ")})
     values ($1, ${columns.map((_, i) => `$${i + 2}`).join(", ")})
     returning id`,
    [userId, ...Object.values(row)]
  );
  return rows[0].id;
}

async function insertExperiment(
  userId: string,
  fields: Record<string, unknown> = {}
): Promise<string> {
  const row = {
    capability: "communication",
    objective: "Tell one story well",
    ...fields,
  };
  const columns = Object.keys(row);
  const { rows } = await t.db.query<{ id: string }>(
    `insert into public.capability_experiments (user_id, ${columns.join(", ")})
     values ($1, ${columns.map((_, i) => `$${i + 2}`).join(", ")})
     returning id`,
    [userId, ...Object.values(row)]
  );
  return rows[0].id;
}

describe("life direction migration", () => {
  test("is in the migration folder and re-applies without error", async () => {
    expect(listMigrationFiles()).toContain(MIGRATION);
    await t.asAdmin();
    await applyMigration(t.db, MIGRATION);
  });

  test("sorts after every earlier migration", () => {
    const files = listMigrationFiles();
    expect(files[files.length - 1] >= MIGRATION).toBe(true);
    expect(files.indexOf(MIGRATION)).toBeGreaterThan(
      files.indexOf("20261201100000_mcat_plan_instances_rls_initplan.sql")
    );
  });

  test("creates the three tables with row-level security on", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relname = any($1)
       order by relname`,
      [[...TABLES]]
    );
    expect(rows).toEqual(
      [...TABLES].sort().map(relname => ({ relname, relrowsecurity: true }))
    );
  });

  test("new rows start active and unassessed, with no score columns", async () => {
    const user = await t.createUser();
    const ambitionId = await insertAmbition(user);
    const experimentId = await insertExperiment(user);
    const ambition = await t.db.query<{ status: string; goal_type: string | null }>(
      "select status, goal_type from public.life_ambitions where id = $1",
      [ambitionId]
    );
    expect(ambition.rows[0]).toEqual({ status: "active", goal_type: null });
    const experiment = await t.db.query<{ status: string; evidence_state: string }>(
      "select status, evidence_state from public.capability_experiments where id = $1",
      [experimentId]
    );
    expect(experiment.rows[0]).toEqual({
      status: "active",
      evidence_state: "unassessed",
    });
    const scoreColumns = await t.db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = any($1)
         and column_name ~ 'score'`,
      [[...TABLES]]
    );
    expect(scoreColumns.rows).toEqual([]);
  });
});

describe("life direction row-level security", () => {
  test("an owner sees and changes only their own rows", async () => {
    await t.asAdmin();
    const a = await t.createUser();
    const b = await t.createUser();
    await insertAmbition(a, { statement: "A's ambition" });
    const bAmbition = await insertAmbition(b, { statement: "B's ambition" });
    const aExperiment = await insertExperiment(a);
    await t.db.query(
      "insert into public.capability_evidence (user_id, experiment_id, note) values ($1, $2, 'Tried it')",
      [a, aExperiment]
    );

    await t.asUser(b);
    for (const table of TABLES) {
      const { rows } = await t.db.query<{ user_id: string }>(
        `select user_id from public.${table}`
      );
      expect(rows.every(row => row.user_id === b)).toBe(true);
    }
    const updated = await t.db.query(
      "update public.capability_experiments set objective = 'hijack' where id = $1 returning id",
      [aExperiment]
    );
    expect(updated.rows).toEqual([]);
    const own = await t.db.query<{ statement: string }>(
      "select statement from public.life_ambitions where id = $1",
      [bAmbition]
    );
    expect(own.rows).toEqual([{ statement: "B's ambition" }]);
    await t.asAdmin();
  });

  test("a user cannot insert a row for someone else", async () => {
    await t.asAdmin();
    const a = await t.createUser();
    const b = await t.createUser();
    await t.asUser(b);
    await expect(
      t.db.query(
        "insert into public.life_ambitions (user_id, domain, statement) values ($1, 'craft', 'x')",
        [a]
      )
    ).rejects.toThrow(/row-level security/);
    await expect(
      t.db.query(
        "insert into public.capability_experiments (user_id, capability, objective) values ($1, 'judgment', 'x')",
        [a]
      )
    ).rejects.toThrow(/row-level security/);
    await t.asAdmin();
  });

  test("a user cannot link their rows to another user's ambition or experiment", async () => {
    await t.asAdmin();
    const a = await t.createUser();
    const b = await t.createUser();
    const aAmbition = await insertAmbition(a);
    const aExperiment = await insertExperiment(a);

    await t.asUser(b);
    await expect(
      t.db.query(
        "insert into public.capability_experiments (user_id, capability, objective, ambition_id) values ($1, 'judgment', 'x', $2)",
        [b, aAmbition]
      )
    ).rejects.toThrow(/foreign key/);
    await expect(
      t.db.query(
        "insert into public.capability_evidence (user_id, experiment_id, note) values ($1, $2, 'x')",
        [b, aExperiment]
      )
    ).rejects.toThrow(/foreign key/);
    await expect(
      t.db.query(
        "insert into public.life_ambitions (user_id, domain, statement, revised_from_id) values ($1, 'craft', 'x', $2)",
        [b, aAmbition]
      )
    ).rejects.toThrow(/foreign key/);
    await t.asAdmin();
  });

  test("signed-out callers see nothing and cannot write", async () => {
    await t.asAdmin();
    const a = await t.createUser();
    await insertAmbition(a);
    await t.asAnon();
    for (const table of TABLES) {
      await expect(
        t.db.query(`select id from public.${table}`)
      ).rejects.toThrow(/permission denied/);
    }
    await t.asAdmin();
  });
});

describe("life direction constraints", () => {
  test("rejects values outside the vocabularies", async () => {
    await t.asAdmin();
    const user = await t.createUser();
    await expect(insertAmbition(user, { domain: "career" })).rejects.toThrow(
      /life_ambitions_domain_chk/
    );
    await expect(insertAmbition(user, { statement: "   " })).rejects.toThrow(
      /life_ambitions_statement_chk/
    );
    await expect(insertAmbition(user, { horizon: "monthly" })).rejects.toThrow(
      /life_ambitions_horizon_chk/
    );
    await expect(insertAmbition(user, { status: "failed" })).rejects.toThrow(
      /life_ambitions_status_chk/
    );
    await expect(insertExperiment(user, { capability: "charisma" })).rejects.toThrow(
      /capability_experiments_capability_chk/
    );
    await expect(
      insertExperiment(user, { evidence_state: "score_7" })
    ).rejects.toThrow(/capability_experiments_evidence_state_chk/);
  });

  test("a revision keeps its history and cannot point at itself", async () => {
    await t.asAdmin();
    const user = await t.createUser();
    const first = await insertAmbition(user, { statement: "Become a physician" });
    await t.db.query(
      "update public.life_ambitions set status = 'revised' where id = $1",
      [first]
    );
    const second = await insertAmbition(user, {
      statement: "Explore anesthesia careers, including CAA",
      goal_type: "exploration",
      revised_from_id: first,
    });
    const { rows } = await t.db.query<{ id: string; status: string }>(
      "select id, status from public.life_ambitions where user_id = $1 order by created_at, id",
      [user]
    );
    expect(rows.map(row => row.status).sort()).toEqual(["active", "revised"]);
    await expect(
      t.db.query(
        "update public.life_ambitions set revised_from_id = id where id = $1",
        [second]
      )
    ).rejects.toThrow(/life_ambitions_not_own_revision_chk/);
  });

  test("updated_at advances on update", async () => {
    await t.asAdmin();
    const user = await t.createUser();
    const id = await insertExperiment(user);
    await t.db.query(
      "update public.capability_experiments set updated_at = now() - interval '1 day' where id = $1",
      [id]
    );
    const before = await t.db.query<{ updated_at: Date }>(
      "select updated_at from public.capability_experiments where id = $1",
      [id]
    );
    await t.db.query(
      "update public.capability_experiments set status = 'paused' where id = $1",
      [id]
    );
    const after = await t.db.query<{ updated_at: Date }>(
      "select updated_at from public.capability_experiments where id = $1",
      [id]
    );
    expect(after.rows[0].updated_at.getTime()).toBeGreaterThan(
      before.rows[0].updated_at.getTime()
    );
  });

  test("deleting a user removes their direction rows", async () => {
    await t.asAdmin();
    const user = await t.createUser();
    const first = await insertAmbition(user);
    await insertAmbition(user, { revised_from_id: first });
    const experiment = await insertExperiment(user, { ambition_id: first });
    await t.db.query(
      "insert into public.capability_evidence (user_id, experiment_id, note) values ($1, $2, 'note')",
      [user, experiment]
    );
    await t.db.query("delete from auth.users where id = $1", [user]);
    for (const table of TABLES) {
      const { rows } = await t.db.query(
        `select id from public.${table} where user_id = $1`,
        [user]
      );
      expect(rows).toEqual([]);
    }
  });
});

describe("life direction advisor lints", () => {
  // Mirrors Supabase's auth_rls_initplan lint (see src/lib/mcat/sql/schema.test.ts).
  test("policies call auth.uid() once per statement", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ policy: string }>(
      `select tablename || '.' || policyname as policy
       from pg_policies
       where schemaname = 'public'
         and tablename = any($1)
         and (   (qual ~ 'auth\\.uid\\(\\)' and qual !~* 'select auth\\.uid\\(\\)')
              or (with_check ~ 'auth\\.uid\\(\\)' and with_check !~* 'select auth\\.uid\\(\\)'))
       order by 1`,
      [[...TABLES]]
    );
    expect(rows.map(row => row.policy)).toEqual([]);
  });

  test("every policy is scoped to signed-in users", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ policy: string; roles: string[] }>(
      `select tablename || '.' || policyname as policy, roles::text[] as roles
       from pg_policies
       where schemaname = 'public' and tablename = any($1)
       order by 1`,
      [[...TABLES]]
    );
    expect(rows).toHaveLength(TABLES.length * 4);
    expect(rows.every(row => row.roles.join(",") === "authenticated")).toBe(true);
  });

  // Mirrors Supabase's unindexed_foreign_keys lint.
  test("every foreign key has a covering index", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ fkey: string }>(
      `with fks as (
         select ct.conname, cl.relname as table_name, ct.conrelid, ct.conkey
         from pg_constraint ct
         join pg_class cl on cl.oid = ct.conrelid
         where ct.contype = 'f'
           and cl.relnamespace = 'public'::regnamespace
           and cl.relname = any($1)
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
      [[...TABLES]]
    );
    expect(rows.map(row => row.fkey)).toEqual([]);
  });
});
