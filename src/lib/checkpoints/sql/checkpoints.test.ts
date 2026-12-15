// The checkpoint table against real Postgres (PGlite) with Supabase's roles:
// who can read and change what.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMcatTestDb, type McatTestDb } from "@/lib/mcat/sql/test-db";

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

async function insertCheckpoint(userId: string, thread: string, body: string, savedAt: string) {
  await t.asUser(userId);
  await t.db.query(
    `insert into public.life_checkpoints (id, thread, body, saved_at, updated_at)
     values (gen_random_uuid(), $1, $2, $3, $3)`,
    [thread, body, savedAt],
  );
}

describe("life_checkpoints", () => {
  test("owners read and write only their own checkpoints", async () => {
    await insertCheckpoint(owner, "MCAT", "CARS passage 4 next", "2026-12-14T09:00:00Z");
    await insertCheckpoint(other, "Notes", "someone else's", "2026-12-14T09:00:00Z");

    await t.asUser(owner);
    const mine = await t.db.query<{ body: string; user_id: string }>("select body, user_id from public.life_checkpoints");
    expect(mine.rows).toEqual([{ body: "CARS passage 4 next", user_id: owner }]);

    await expect(
      t.db.query(
        `insert into public.life_checkpoints (id, user_id, thread, body) values (gen_random_uuid(), $1, 'x', 'y')`,
        [other],
      ),
    ).rejects.toThrow(/row-level security/);

    const changed = await t.db.query("update public.life_checkpoints set body = 'hijack' where user_id = $1", [other]);
    expect(changed.affectedRows ?? 0).toBe(0);
    const removed = await t.db.query("delete from public.life_checkpoints where user_id = $1", [other]);
    expect(removed.affectedRows ?? 0).toBe(0);

    await t.asUser(other);
    const theirs = await t.db.query<{ body: string }>("select body from public.life_checkpoints");
    expect(theirs.rows).toEqual([{ body: "someone else's" }]);
  });

  test("a save retried with the same id can't take over someone else's row", async () => {
    await t.asUser(other);
    const { rows } = await t.db.query<{ id: string }>("select id from public.life_checkpoints limit 1");
    await t.asUser(owner);
    await expect(
      t.db.query(
        `insert into public.life_checkpoints (id, thread, body) values ($1, 'x', 'mine now')
         on conflict (id) do update set body = excluded.body`,
        [rows[0].id],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  test("signed-out callers have no access at all", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<Record<string, boolean>>(
      `select has_table_privilege('anon', 'public.life_checkpoints', 'select') as sel,
              has_table_privilege('anon', 'public.life_checkpoints', 'insert') as ins,
              has_table_privilege('anon', 'public.life_checkpoints', 'update') as upd,
              has_table_privilege('anon', 'public.life_checkpoints', 'delete') as del,
              has_table_privilege('anon', 'public.life_checkpoints', 'truncate') as trn`,
    );
    expect(rows[0]).toEqual({ sel: false, ins: false, upd: false, del: false, trn: false });
    await t.asAnon();
    await expect(t.db.query("select * from public.life_checkpoints")).rejects.toThrow(/permission denied/);
  });

  test("adds no functions, so nothing runs with elevated rights", async () => {
    await t.asAdmin();
    const { rows } = await t.db.query<{ n: number }>(
      `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname like 'life_checkpoint%'`,
    );
    expect(rows[0].n).toBe(0);
  });

  test("rejects empty bodies and unknown sources", async () => {
    await t.asUser(owner);
    await expect(
      t.db.query("insert into public.life_checkpoints (id, thread, body) values (gen_random_uuid(), 'MCAT', '   ')"),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.db.query(
        "insert into public.life_checkpoints (id, thread, body, source) values (gen_random_uuid(), 'MCAT', 'x', 'email')",
      ),
    ).rejects.toThrow(/check constraint/);
  });

  test("deleting an account deletes its checkpoints", async () => {
    const leaving = await t.createUser();
    await insertCheckpoint(leaving, "General", "temporary", "2026-12-15T09:00:00Z");
    await t.asAdmin();
    await t.db.query("delete from auth.users where id = $1", [leaving]);
    const { rows } = await t.db.query<{ n: number }>(
      "select count(*)::int as n from public.life_checkpoints where user_id = $1",
      [leaving],
    );
    expect(rows[0].n).toBe(0);
  });
});
