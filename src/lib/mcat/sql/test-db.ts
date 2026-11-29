// Embedded Postgres (PGlite) with Supabase's auth surface stubbed, so the MCAT
// migrations and RPCs can be tested without a live project (spec §15.10).
// Test-only: imported by *.test.ts files, never by app code.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));

// Mirrors what a Supabase project provides before any repo migration runs:
// the three API roles, auth.users, auth.uid() from the JWT `sub` claim, and
// default grants on new public tables (RLS still decides row access).
const SUPABASE_BOOTSTRAP_SQL = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public
    grant select, insert, update, delete on tables to anon, authenticated, service_role;
`;

export type McatTestDb = {
  db: PGlite;
  /** Act as a signed-in user (role `authenticated`, JWT sub = userId). */
  asUser(userId: string): Promise<void>;
  /** Act as a signed-out API caller (role `anon`, no JWT sub). */
  asAnon(): Promise<void>;
  /** Act as the database owner (bypasses RLS) for setup and assertions. */
  asAdmin(): Promise<void>;
  /** Insert an auth.users row and return its id. */
  createUser(): Promise<string>;
};

export function listMigrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

export async function applyMigration(db: PGlite, name: string): Promise<void> {
  const sql = readFileSync(`${MIGRATIONS_DIR}${name}`, "utf8");
  try {
    // One transaction per file, so a failed file leaves nothing behind.
    await db.transaction(async (tx) => {
      await tx.exec(sql);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`migration ${name} failed: ${message}`);
  }
}

// The repo's migration files are not replayable in filename order (for
// example 20260516040000 grants on a table created by 20260517000000; the
// deployed history was applied in a different order, spec §13). Apply in
// filename order, defer any file that fails on a missing relation, and retry
// deferred files until a full pass makes no progress.
export async function applyAllMigrations(db: PGlite, names = listMigrationFiles()): Promise<string[]> {
  const applied: string[] = [];
  let pending = [...names];
  while (pending.length > 0) {
    const deferred: string[] = [];
    let lastError: Error | null = null;
    for (const name of pending) {
      try {
        await applyMigration(db, name);
        applied.push(name);
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        if (!/does not exist/.test(err.message)) throw err;
        deferred.push(name);
        lastError = err;
      }
    }
    if (deferred.length === pending.length) throw lastError ?? new Error("migrations made no progress");
    pending = deferred;
  }
  return applied;
}

export async function createMcatTestDb(): Promise<McatTestDb> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_BOOTSTRAP_SQL);
  await applyAllMigrations(db);

  const asAdmin = async () => {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  };
  return {
    db,
    asAdmin,
    async asUser(userId) {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
      await db.exec("set role authenticated;");
    },
    async asAnon() {
      await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;");
    },
    async createUser() {
      await asAdmin();
      const { rows } = await db.query<{ id: string }>(
        "insert into auth.users default values returning id",
      );
      return rows[0].id;
    },
  };
}
