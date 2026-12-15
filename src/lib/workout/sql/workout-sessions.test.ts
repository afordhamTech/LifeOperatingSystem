// The workout_sessions table after 20261215170000_workout_live_sessions, against
// real Postgres (PGlite) with Supabase's roles: who can read and change what,
// and how a save that is out of date is refused.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMcatTestDb, type McatTestDb } from "@/lib/mcat/sql/test-db";

const MIGRATION = readFileSync(
  new URL(
    "../../../../supabase/migrations/20261215170000_workout_live_sessions.sql",
    import.meta.url
  ),
  "utf8"
);

let t: McatTestDb;
let owner: string;
let other: string;

beforeAll(async () => {
  t = await createMcatTestDb();
  owner = await t.createUser();
  other = await t.createUser();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

async function save(userId: string, id: string, title: string, rev = 1) {
  await t.asUser(userId);
  return t.db.query<{ id: string }>(
    `insert into public.workout_sessions (id, user_id, date, title, status, plan_text, body, rev)
     values ($1, $2, '2026-12-15', $3, 'active', 'Bench 3x5', $4, $5)
     on conflict (id) do nothing
     returning id`,
    [id, userId, title, JSON.stringify({ v: 1, id, title }), rev]
  );
}

describe("workout_sessions", () => {
  test("owners read and write only their own sessions", async () => {
    const mine = crypto.randomUUID();
    const theirs = crypto.randomUUID();
    expect((await save(owner, mine, "Upper")).rows).toHaveLength(1);
    expect((await save(other, theirs, "Legs")).rows).toHaveLength(1);

    await t.asUser(owner);
    const seen = await t.db.query<{ title: string }>(
      "select title from public.workout_sessions"
    );
    expect(seen.rows).toEqual([{ title: "Upper" }]);

    await expect(
      t.db.query(
        `insert into public.workout_sessions (id, user_id, date) values (gen_random_uuid(), $1, '2026-12-15')`,
        [other]
      )
    ).rejects.toThrow(/row-level security/);

    await t.asUser(owner);
    const changed = await t.db.query(
      "update public.workout_sessions set title = 'hijack' where id = $1",
      [theirs]
    );
    expect(changed.affectedRows ?? 0).toBe(0);
    const removed = await t.db.query(
      "delete from public.workout_sessions where id = $1",
      [theirs]
    );
    expect(removed.affectedRows ?? 0).toBe(0);

    // Retrying an insert with someone else's id adds nothing and changes nothing.
    expect((await save(owner, theirs, "mine now")).rows).toHaveLength(0);
    await t.asUser(other);
    const still = await t.db.query<{ title: string }>(
      "select title from public.workout_sessions where id = $1",
      [theirs]
    );
    expect(still.rows).toEqual([{ title: "Legs" }]);
  });

  test("a save that read an old rev changes nothing", async () => {
    const id = crypto.randomUUID();
    await save(owner, id, "Push", 1);
    await t.asUser(owner);
    const first = await t.db.query(
      "update public.workout_sessions set title = 'Push A', rev = 2 where id = $1 and rev = 1",
      [id]
    );
    expect(first.affectedRows).toBe(1);
    const stale = await t.db.query(
      "update public.workout_sessions set title = 'stale', rev = 2 where id = $1 and rev = 1",
      [id]
    );
    expect(stale.affectedRows ?? 0).toBe(0);
    const row = await t.db.query<{ title: string; rev: number }>(
      "select title, rev from public.workout_sessions where id = $1",
      [id]
    );
    expect(row.rows).toEqual([{ title: "Push A", rev: 2 }]);
  });

  test("rows written the old way still work and get sensible defaults", async () => {
    await t.asUser(owner);
    const { rows } = await t.db.query<{
      status: string;
      body: unknown;
      rev: number;
      deleted_at: string | null;
    }>(
      `insert into public.workout_sessions (user_id, date, workout_type, duration_min, notes)
       values ($1, '2026-05-06', 'Upper', 60, 'old log')
       returning status, body, rev, deleted_at`,
      [owner]
    );
    expect(rows).toEqual([
      { status: "finished", body: {}, rev: 0, deleted_at: null },
    ]);
  });

  test("bad values are refused", async () => {
    await t.asUser(owner);
    await expect(
      t.db.query(
        `insert into public.workout_sessions (user_id, date, status) values ($1, '2026-12-15', 'bogus')`,
        [owner]
      )
    ).rejects.toThrow(/workout_sessions_status_check/);
    await expect(
      t.db.query(
        `insert into public.workout_sessions (user_id, date, plan_text) values ($1, '2026-12-15', repeat('x', 50001))`,
        [owner]
      )
    ).rejects.toThrow(/workout_sessions_size_check/);
  });

  test("signed-out callers have no access, and nobody but the owner role can truncate", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<Record<string, boolean>>(
      `select has_table_privilege('anon', 'public.workout_sessions', 'select') as sel,
              has_table_privilege('anon', 'public.workout_sessions', 'insert') as ins,
              has_table_privilege('anon', 'public.workout_sessions', 'update') as upd,
              has_table_privilege('anon', 'public.workout_sessions', 'delete') as del,
              has_table_privilege('anon', 'public.workout_sessions', 'truncate') as trn,
              has_table_privilege('authenticated', 'public.workout_sessions', 'truncate') as auth_trn`
    );
    expect(rows[0]).toEqual({
      sel: false,
      ins: false,
      upd: false,
      del: false,
      trn: false,
      auth_trn: false,
    });
    await t.asAnon();
    await expect(
      t.db.query("select * from public.workout_sessions")
    ).rejects.toThrow(/permission denied/);
  });

  test("the migration can run again without changing anything", async () => {
    await t.asAdmin();
    const before = await t.db.query(
      "select id, title, status, rev from public.workout_sessions order by id"
    );
    await t.db.transaction(async tx => {
      await tx.exec(MIGRATION);
    });
    const after = await t.db.query(
      "select id, title, status, rev from public.workout_sessions order by id"
    );
    expect(after.rows).toEqual(before.rows);
  });
});
