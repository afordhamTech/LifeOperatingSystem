// The checkpoint tables and the private-link function against real Postgres
// (PGlite) with Supabase's roles: who can read what.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMcatTestDb, type McatTestDb } from "@/lib/mcat/sql/test-db";

let t: McatTestDb;
let ashton: string;
let other: string;
const TOKEN = "tok_" + "a".repeat(40);
const OTHER_TOKEN = "tok_" + "b".repeat(40);

beforeAll(async () => {
  t = await createMcatTestDb();
  ashton = await t.createUser();
  other = await t.createUser();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

async function insertCheckpoint(userId: string, thread: string, body: string, savedAt: string, archived = false) {
  await t.asUser(userId);
  await t.db.query(
    `insert into public.life_checkpoints (id, thread, body, saved_at, updated_at, archived_at)
     values (gen_random_uuid(), $1, $2, $3, $3, $4)`,
    [thread, body, savedAt, archived ? savedAt : null],
  );
}

async function readLink(token: string | null) {
  const { rows } = await t.db.query<{ result: { checkpoints: { thread: string; body: string }[] } | null }>(
    "select public.life_checkpoints_for_link($1) as result",
    [token],
  );
  return rows[0].result;
}

describe("life_checkpoints", () => {
  test("owners read and write only their own checkpoints", async () => {
    await insertCheckpoint(ashton, "MCAT", "CARS passage 4 next", "2026-12-14T09:00:00Z");
    await insertCheckpoint(other, "Notes", "someone else's", "2026-12-14T09:00:00Z");

    await t.asUser(ashton);
    const mine = await t.db.query<{ body: string; user_id: string }>("select body, user_id from public.life_checkpoints");
    expect(mine.rows).toEqual([{ body: "CARS passage 4 next", user_id: ashton }]);

    await expect(
      t.db.query(
        `insert into public.life_checkpoints (id, user_id, thread, body) values (gen_random_uuid(), $1, 'x', 'y')`,
        [other],
      ),
    ).rejects.toThrow(/row-level security/);

    const changed = await t.db.query("update public.life_checkpoints set body = 'hijack' where user_id = $1", [other]);
    expect(changed.affectedRows ?? 0).toBe(0);
  });

  test("signed-out callers can't touch the tables", async () => {
    await t.asAnon();
    await expect(t.db.query("select * from public.life_checkpoints")).rejects.toThrow(/permission denied/);
    await expect(t.db.query("select * from public.life_read_links")).rejects.toThrow(/permission denied/);
  });

  test("rejects empty bodies and unknown sources", async () => {
    await t.asUser(ashton);
    await expect(
      t.db.query("insert into public.life_checkpoints (id, thread, body) values (gen_random_uuid(), 'MCAT', '   ')"),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.db.query(
        "insert into public.life_checkpoints (id, thread, body, source) values (gen_random_uuid(), 'MCAT', 'x', 'email')",
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("life_read_links and life_checkpoints_for_link", () => {
  test("a link holder reads the newest visible checkpoint per thread, and nothing of anyone else's", async () => {
    await insertCheckpoint(ashton, "MCAT", "CARS passage 5 next", "2026-12-15T09:00:00Z");
    await insertCheckpoint(ashton, "PHY 141", "Torque 3 and 7", "2026-12-13T09:00:00Z");
    await insertCheckpoint(ashton, "Old course", "hidden", "2026-12-15T10:00:00Z", true);

    await t.asUser(ashton);
    await t.db.query("insert into public.life_read_links (token) values ($1)", [TOKEN]);
    await t.asUser(other);
    await t.db.query("insert into public.life_read_links (token) values ($1)", [OTHER_TOKEN]);

    await t.asAnon();
    const result = await readLink(TOKEN);
    expect(result?.checkpoints.map((c) => [c.thread, c.body])).toEqual([
      ["MCAT", "CARS passage 5 next"],
      ["PHY 141", "Torque 3 and 7"],
    ]);

    await t.asAdmin();
    const stamp = await t.db.query<{ last_read_at: string | null }>(
      "select last_read_at from public.life_read_links where user_id = $1",
      [ashton],
    );
    expect(stamp.rows[0].last_read_at).not.toBeNull();
  });

  test("unknown, malformed and missing tokens return null", async () => {
    await t.asAnon();
    expect(await readLink("x".repeat(43))).toBeNull();
    expect(await readLink("short")).toBeNull();
    expect(await readLink("has spaces and more than thirty two characters")).toBeNull();
    expect(await readLink(null)).toBeNull();
  });

  test("owners can't read or replace someone else's link, and can't edit their own in place", async () => {
    await t.asUser(other);
    const seen = await t.db.query("select token from public.life_read_links");
    expect(seen.rows).toEqual([{ token: OTHER_TOKEN }]);
    await expect(
      t.db.query("insert into public.life_read_links (user_id, token) values ($1, $2)", [ashton, "c".repeat(43)]),
    ).rejects.toThrow(/row-level security|duplicate key/);
    await expect(t.db.query("update public.life_read_links set token = $1", ["d".repeat(43)])).rejects.toThrow(
      /permission denied/,
    );
  });

  test("turning a link off stops it working", async () => {
    await t.asUser(ashton);
    await t.db.query("delete from public.life_read_links where user_id = $1", [ashton]);
    await t.asAnon();
    expect(await readLink(TOKEN)).toBeNull();
  });

  test("a working link with nothing saved returns an empty list, not null", async () => {
    const fresh = await t.createUser();
    await t.asUser(fresh);
    await t.db.query("insert into public.life_read_links (token) values ($1)", ["e".repeat(43)]);
    await t.asAnon();
    expect(await readLink("e".repeat(43))).toEqual({ checkpoints: [] });
  });
});
