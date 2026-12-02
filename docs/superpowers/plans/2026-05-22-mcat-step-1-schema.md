> **Superseded (2026-11-29):** implemented by `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md` with the spec §15 revisions. Kept for history; do not execute.

# MCAT Step 1 — Schema & RPCs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create the normalized MCAT database schema — four Foundation OS tables, the `universal_tasks` materialization column, the `mcat_foundation_states.stage` column, and six atomic mutation RPCs — without moving any data.

**Architecture:** All schema is applied via the Supabase MCP `apply_migration` tool, with a matching `.sql` file committed to `supabase/migrations/`. Tables follow spec §4. RPCs are `security invoker` thin transactional wrappers (spec §14.2) — TypeScript generates payloads, the RPCs only commit multi-table writes atomically. The `mcat_foundation_states.state` blob is read-only here and not touched.

**Tech Stack:** PostgreSQL (Supabase), SQL migrations, plpgsql, Supabase MCP tools.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 1.

---

## Conventions for this plan

- This plan changes **no TypeScript**, so `npm run typecheck`, `npm run lint`, and `npm test` should already pass; the §14.8 gate for this step is verified in the final task.
- Each schema task: write the `.sql` file → apply it with the `apply_migration` MCP tool → run a read-only verification query → commit the file.
- `apply_migration` takes a `name` (snake_case) and the SQL `query`. Use the `name` given in each task; commit the same SQL as the file path given.
- All DDL is idempotent (`if not exists`, `drop policy if exists` before `create policy`) per spec §14.5.
- `public.set_updated_at()` already exists in the database (created by an earlier migration) — reuse it, do not redefine it.
- **RPC payload rule:** `mcat_start_occurrence` populates `universal_tasks` with `jsonb_populate_record`, which does **not** apply column defaults — so its task payload must be a *complete* row (the Step 2 materializer supplies every column, including `id`, `created_at`, `updated_at`). `mcat_log_session`, by contrast, uses **explicit column-list** inserts (Task 10), so `id` / `created_at` / `updated_at` fall back to their table defaults and the caller never has to supply them. Plan 1 only creates the functions.

---

## Task 1: Preflight — verify existing dependencies

The RPC migrations in this plan depend on objects, columns, and unique indexes that already exist. Verify them before creating anything, so a missing dependency fails loudly here instead of inside a later migration. (Spec §14.5: schema work must be safe and self-verifying.)

- [ ] **Step 1: Verify required objects and columns exist**

Use the `execute_sql` MCP tool. Each returned row names a **missing** dependency — the expected result is **zero rows**:

```sql
select 'missing function: ' || v.p as issue
from (values ('set_updated_at')) v(p)
where not exists (select 1 from pg_proc where proname = v.p)
union all
select 'missing table: ' || v.t
from (values ('mcat_plan_instances'), ('mcat_plan_occurrences'), ('universal_tasks')) v(t)
where not exists (
  select 1 from information_schema.tables
  where table_schema = 'public' and table_name = v.t
)
union all
select 'missing column: ' || v.t || '.' || v.c
from (values
  ('mcat_plan_occurrences','linked_task_id'),
  ('mcat_plan_occurrences','started_at'),
  ('mcat_plan_occurrences','completed_at'),
  ('mcat_plan_occurrences','skipped_at'),
  ('mcat_plan_occurrences','skipped_reason'),
  ('mcat_plan_occurrences','moved_from_date'),
  ('mcat_plan_occurrences','generated_from'),
  ('mcat_plan_occurrences','planned_date'),
  ('mcat_plan_occurrences','plan_instance_id'),
  ('mcat_plan_occurrences','status'),
  ('universal_tasks','id'),
  ('universal_tasks','user_id'),
  ('universal_tasks','status'),
  ('universal_tasks','source'),
  ('universal_tasks','daily_role'),
  ('universal_tasks','completed_at'),
  ('universal_tasks','archived_at'),
  ('universal_tasks','due_date'),
  ('universal_tasks','updated_at')
) v(t, c)
where not exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = v.t and column_name = v.c
)
union all
-- mcat_start_occurrence writes universal_tasks via jsonb_populate_record;
-- the Step 2 materializer omits these three columns, so they must be nullable.
select 'universal_tasks.' || v.c || ' is NOT NULL but the materializer omits it'
from (values ('next_physical_action'), ('friction_type'), ('privacy_layer')) v(c)
where exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'universal_tasks'
    and column_name = v.c and is_nullable = 'NO'
);
```

Expected: **0 rows**. If any row is returned, stop — the assumed baseline is wrong; investigate before continuing (the rest of this plan, and the entire rebuild, depend on these). A `is NOT NULL` row means `mcat_start_occurrence`'s `universal_tasks` insert would fail — the Step 2 materializer (`buildOccurrenceTaskRow`) must be changed to set that column before the rebuild proceeds.

- [ ] **Step 2: Verify the `on conflict` target indexes exist**

`mcat_seed_phase0` relies on two pre-existing unique indexes — one for the active-plan-instance guard, one for the occurrence-day guard (spec §14.4: duplicate prevention must be DB-enforced). Each returned row names a **missing** index — expected result is **zero rows**:

```sql
select 'missing index: ' || v.idx as issue
from (values
  ('mcat_plan_instances_user_template_active_idx'),
  ('mcat_plan_occurrences_user_plan_day_idx')
) v(idx)
where not exists (
  select 1 from pg_indexes
  where schemaname = 'public' and indexname = v.idx
);
```

Expected: **0 rows**.

- [ ] **Step 3: Apply the dependency-index remediation only if Step 2 returned rows**

If — and only if — Step 2 reported a missing index, create `supabase/migrations/20260522005000_mcat_plan_dependency_indexes.sql`:

```sql
-- Remediation: index guards mcat_seed_phase0 depends on (spec §14.4).
-- Idempotent — safe to apply even if one index already exists.
create unique index if not exists mcat_plan_instances_user_template_active_idx
  on public.mcat_plan_instances (user_id, template_key)
  where status = 'active';

create unique index if not exists mcat_plan_occurrences_user_plan_day_idx
  on public.mcat_plan_occurrences
  (user_id, plan_instance_id, template_key, template_day_index);
```

Apply it with `apply_migration` — `name`: `mcat_plan_dependency_indexes`. Then re-run the Step 2 query and confirm it returns 0 rows.

- [ ] **Step 4: Commit (only if Step 3 ran)**

If Step 3 applied the remediation migration:

```bash
git add supabase/migrations/20260522005000_mcat_plan_dependency_indexes.sql
git commit -m "fix(mcat): add missing plan dependency indexes"
```

If Steps 1–2 returned 0 rows (the expected case), this task created no file — proceed to Task 2 with nothing to commit.

---

## Task 2: Create `mcat_topics` table

**Files:**
- Create: `supabase/migrations/20260522010000_mcat_topics.sql`

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260522010000_mcat_topics.sql`:

```sql
-- mcat_topics: per-user topic progress (mutable fields only).
-- Static topic facts stay in code and merge on read (spec §6).
create table if not exists public.mcat_topics (
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id text not null,
  status text not null default 'Not learned yet',
  weakness numeric not null default 4,
  retest_urgency numeric not null default 2,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  explanation_confidence numeric not null default 3,
  retest_success numeric not null default 0,
  flashcards_due integer not null default 0,
  last_reviewed date,
  last_retested date,
  next_review_date date,
  interval_days integer not null default 0,
  ease_factor numeric not null default 2.5,
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id),
  constraint mcat_topics_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted),
  constraint mcat_topics_flashcards_chk check (flashcards_due >= 0)
);

create index if not exists mcat_topics_user_next_review_idx
  on public.mcat_topics (user_id, next_review_date);

alter table public.mcat_topics enable row level security;

drop policy if exists mcat_topics_select_own on public.mcat_topics;
create policy mcat_topics_select_own on public.mcat_topics
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_insert_own on public.mcat_topics;
create policy mcat_topics_insert_own on public.mcat_topics
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_update_own on public.mcat_topics;
create policy mcat_topics_update_own on public.mcat_topics
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_delete_own on public.mcat_topics;
create policy mcat_topics_delete_own on public.mcat_topics
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists set_mcat_topics_updated_at on public.mcat_topics;
create trigger set_mcat_topics_updated_at
  before update on public.mcat_topics
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on public.mcat_topics to authenticated;
grant all on public.mcat_topics to service_role;
```

- [ ] **Step 2: Apply the migration**

Use the `apply_migration` MCP tool with `name`: `mcat_topics`, and `query`: the full SQL above.

- [ ] **Step 3: Verify the table exists and is empty**

Use the `execute_sql` MCP tool:
```sql
select count(*) as rows from public.mcat_topics;
```
Expected: one row, `rows` = `0`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522010000_mcat_topics.sql
git commit -m "feat(mcat): add mcat_topics table"
```

---

## Task 3: Create `mcat_sessions` table

**Files:**
- Create: `supabase/migrations/20260522020000_mcat_sessions.sql`

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260522020000_mcat_sessions.sql`:

```sql
-- mcat_sessions: one row per logged study session.
-- occurrence_id links a session to the plan day it logs (spec §4.1, §14.1).
create table if not exists public.mcat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid references public.mcat_plan_occurrences(id) on delete set null,
  date date not null,
  topic_id text not null,
  minutes integer not null default 0,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  confidence_before integer,
  confidence_after integer,
  mistake_types text[] not null default '{}',
  notes text,
  flashcards_made integer not null default 0,
  created_at timestamptz not null default now(),
  constraint mcat_sessions_minutes_chk check (minutes >= 0),
  constraint mcat_sessions_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted),
  constraint mcat_sessions_flashcards_chk check (flashcards_made >= 0)
);

create index if not exists mcat_sessions_user_date_idx
  on public.mcat_sessions (user_id, date);
create index if not exists mcat_sessions_user_topic_idx
  on public.mcat_sessions (user_id, topic_id);
create index if not exists mcat_sessions_user_occurrence_idx
  on public.mcat_sessions (user_id, occurrence_id);

-- One plan-linked session per occurrence (spec §14.4). Ad-hoc sessions
-- (null occurrence_id) are unconstrained.
create unique index if not exists mcat_sessions_occurrence_unique_idx
  on public.mcat_sessions (occurrence_id)
  where occurrence_id is not null;

alter table public.mcat_sessions enable row level security;

drop policy if exists mcat_sessions_select_own on public.mcat_sessions;
create policy mcat_sessions_select_own on public.mcat_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_insert_own on public.mcat_sessions;
create policy mcat_sessions_insert_own on public.mcat_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_update_own on public.mcat_sessions;
create policy mcat_sessions_update_own on public.mcat_sessions
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_delete_own on public.mcat_sessions;
create policy mcat_sessions_delete_own on public.mcat_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_sessions to authenticated;
grant all on public.mcat_sessions to service_role;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `mcat_sessions`, `query`: the SQL above.

- [ ] **Step 3: Verify**

`execute_sql`:
```sql
select count(*) as rows from public.mcat_sessions;
```
Expected: `rows` = `0`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522020000_mcat_sessions.sql
git commit -m "feat(mcat): add mcat_sessions table"
```

---

## Task 4: Create `mcat_errors` table

**Files:**
- Create: `supabase/migrations/20260522030000_mcat_errors.sql`

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260522030000_mcat_errors.sql`:

```sql
-- mcat_errors: one row per logged error.
create table if not exists public.mcat_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  topic_id text not null,
  type text not null,
  note text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists mcat_errors_user_date_idx
  on public.mcat_errors (user_id, date);
create index if not exists mcat_errors_user_topic_idx
  on public.mcat_errors (user_id, topic_id);
create index if not exists mcat_errors_user_resolved_idx
  on public.mcat_errors (user_id, resolved);

alter table public.mcat_errors enable row level security;

drop policy if exists mcat_errors_select_own on public.mcat_errors;
create policy mcat_errors_select_own on public.mcat_errors
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_insert_own on public.mcat_errors;
create policy mcat_errors_insert_own on public.mcat_errors
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_update_own on public.mcat_errors;
create policy mcat_errors_update_own on public.mcat_errors
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_delete_own on public.mcat_errors;
create policy mcat_errors_delete_own on public.mcat_errors
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_errors to authenticated;
grant all on public.mcat_errors to service_role;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `mcat_errors`, `query`: the SQL above.

- [ ] **Step 3: Verify**

`execute_sql`:
```sql
select count(*) as rows from public.mcat_errors;
```
Expected: `rows` = `0`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522030000_mcat_errors.sql
git commit -m "feat(mcat): add mcat_errors table"
```

---

## Task 5: Create `mcat_cars_entries` table

**Files:**
- Create: `supabase/migrations/20260522040000_mcat_cars_entries.sql`

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260522040000_mcat_cars_entries.sql`:

```sql
-- mcat_cars_entries: one row per logged CARS practice block.
create table if not exists public.mcat_cars_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  passages integer not null default 0,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  error_types text[] not null default '{}',
  minutes integer not null default 0,
  created_at timestamptz not null default now(),
  constraint mcat_cars_passages_chk check (passages >= 0),
  constraint mcat_cars_minutes_chk check (minutes >= 0),
  constraint mcat_cars_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted)
);

create index if not exists mcat_cars_entries_user_date_idx
  on public.mcat_cars_entries (user_id, date);

alter table public.mcat_cars_entries enable row level security;

drop policy if exists mcat_cars_entries_select_own on public.mcat_cars_entries;
create policy mcat_cars_entries_select_own on public.mcat_cars_entries
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_insert_own on public.mcat_cars_entries;
create policy mcat_cars_entries_insert_own on public.mcat_cars_entries
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_update_own on public.mcat_cars_entries;
create policy mcat_cars_entries_update_own on public.mcat_cars_entries
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_delete_own on public.mcat_cars_entries;
create policy mcat_cars_entries_delete_own on public.mcat_cars_entries
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_cars_entries to authenticated;
grant all on public.mcat_cars_entries to service_role;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `mcat_cars_entries`, `query`: the SQL above.

- [ ] **Step 3: Verify**

`execute_sql`:
```sql
select count(*) as rows from public.mcat_cars_entries;
```
Expected: `rows` = `0`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522040000_mcat_cars_entries.sql
git commit -m "feat(mcat): add mcat_cars_entries table"
```

---

## Task 6: Add materialization columns

Adds `universal_tasks.mcat_occurrence_id` (spec §4.3) and `mcat_foundation_states.stage` (spec §4.2).

**Files:**
- Create: `supabase/migrations/20260522050000_mcat_materialization_columns.sql`

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260522050000_mcat_materialization_columns.sql`:

```sql
-- Durable, duplicate-safe link from a materialized task to its plan day.
alter table public.universal_tasks
  add column if not exists mcat_occurrence_id uuid
  references public.mcat_plan_occurrences(id) on delete set null;

-- At most one task per (user, occurrence) — the §7 materialization guard.
create unique index if not exists universal_tasks_user_mcat_occurrence_idx
  on public.universal_tasks (user_id, mcat_occurrence_id)
  where mcat_occurrence_id is not null;

-- Per-user MCAT meta. The state blob stays untouched and is decomposed later.
alter table public.mcat_foundation_states
  add column if not exists stage text not null default 'Foundation Builder';
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `mcat_materialization_columns`, `query`: the SQL above.

- [ ] **Step 3: Verify both columns and the index exist**

`execute_sql`:
```sql
select
  (select count(*) from information_schema.columns
     where table_schema='public' and table_name='universal_tasks'
       and column_name='mcat_occurrence_id') as task_col,
  (select count(*) from information_schema.columns
     where table_schema='public' and table_name='mcat_foundation_states'
       and column_name='stage') as stage_col,
  (select count(*) from pg_indexes
     where schemaname='public'
       and indexname='universal_tasks_user_mcat_occurrence_idx') as occ_index;
```
Expected: `task_col` = `1`, `stage_col` = `1`, `occ_index` = `1`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522050000_mcat_materialization_columns.sql
git commit -m "feat(mcat): add materialization columns to universal_tasks and foundation states"
```

---

## RPC tasks (7–12)

Spec §14.2. Each RPC is `security invoker` with `set search_path = ''` and fully schema-qualified names. TypeScript (built in Step 2 of the rebuild) generates the payloads; the RPC only commits the multi-table write atomically. Each RPC task verifies the function **exists** — behavioral testing is deferred to later plans (see "Deferred behavioral verification" after Task 13).

Each RPC migration uses `create or replace function`, so it is idempotent.

---

## Task 7: RPC `mcat_seed_phase0`

**Files:**
- Create: `supabase/migrations/20260522060000_rpc_mcat_seed_phase0.sql`

- [ ] **Step 1: Write the migration file**

The plan-instance insert uses `on conflict` against the partial unique index `mcat_plan_instances_user_template_active_idx`, so two concurrent seed calls cannot create two active instances (spec §14.4) — the loser does nothing, and both resolve the same instance.

Create `supabase/migrations/20260522060000_rpc_mcat_seed_phase0.sql`:

```sql
-- Atomically create the plan instance (if absent) + insert missing occurrences.
-- p_occurrences is a JSON array of occurrence payloads built in TypeScript.
create or replace function public.mcat_seed_phase0(
  p_template_key text,
  p_phase_name text,
  p_seed_start_date date,
  p_seed_end_date date,
  p_total_planned_minutes integer,
  p_occurrences jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_instance public.mcat_plan_instances%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Race-safe creation: on conflict against the partial unique index means a
  -- concurrent caller cannot create a second active instance (spec §14.4).
  insert into public.mcat_plan_instances
    (user_id, template_key, phase_name, seed_start_date, seed_end_date,
     total_planned_minutes, status)
  values
    (v_uid, p_template_key, p_phase_name, p_seed_start_date, p_seed_end_date,
     p_total_planned_minutes, 'active')
  on conflict (user_id, template_key) where status = 'active' do nothing;

  select * into v_instance
  from public.mcat_plan_instances
  where user_id = v_uid and template_key = p_template_key and status = 'active'
  limit 1;
  if not found then
    raise exception 'Failed to resolve an active MCAT plan instance';
  end if;

  -- Insert only missing days; the occurrence-day unique index dedupes the rest.
  insert into public.mcat_plan_occurrences (
    user_id, plan_instance_id, template_key, template_day_index,
    template_week_index, planned_date, learning_type, topic, title,
    description, estimated_minutes, status, generated_from
  )
  select
    v_uid, v_instance.id, p_template_key,
    (occ->>'template_day_index')::integer,
    (occ->>'template_week_index')::integer,
    (occ->>'planned_date')::date,
    occ->>'learning_type',
    occ->>'topic',
    occ->>'title',
    occ->>'description',
    (occ->>'estimated_minutes')::integer,
    'planned',
    coalesce(occ->'generated_from', '{}'::jsonb)
  from jsonb_array_elements(p_occurrences) as occ
  on conflict (user_id, plan_instance_id, template_key, template_day_index)
    do nothing;

  return jsonb_build_object(
    'plan_instance_id', v_instance.id,
    'seed_start_date', v_instance.seed_start_date,
    'occurrence_count',
      (select count(*) from public.mcat_plan_occurrences
        where plan_instance_id = v_instance.id)
  );
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_seed_phase0`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(
  select 1 from pg_proc where proname = 'mcat_seed_phase0'
) as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522060000_rpc_mcat_seed_phase0.sql
git commit -m "feat(mcat): add mcat_seed_phase0 RPC"
```

---

## Task 8: RPC `mcat_start_occurrence`

**Files:**
- Create: `supabase/migrations/20260522070000_rpc_mcat_start_occurrence.sql`

- [ ] **Step 1: Write the migration file**

`p_task` is a complete `universal_tasks` row built in TypeScript (Step 2 of the rebuild, via `makeTask` + the row mapper), so `jsonb_populate_record` fills every column. The RPC forces `user_id`, `mcat_occurrence_id`, `source`, and `status` to trusted values.

Create `supabase/migrations/20260522070000_rpc_mcat_start_occurrence.sql`:

```sql
-- Activate an occurrence and create-or-reuse exactly one linked task (spec §7).
create or replace function public.mcat_start_occurrence(
  p_occurrence_id uuid,
  p_task jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.mcat_plan_occurrences%rowtype;
  v_task_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_occ
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;

  -- Demote any other in-progress occurrence in the same plan.
  update public.mcat_plan_occurrences
    set status = 'available'
    where user_id = v_uid
      and coalesce(plan_instance_id, '00000000-0000-0000-0000-000000000000'::uuid)
        = coalesce(v_occ.plan_instance_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and status = 'in_progress'
      and id <> p_occurrence_id;

  -- Resolve the task: existing link -> existing task-by-occurrence -> insert.
  v_task_id := v_occ.linked_task_id;
  if v_task_id is not null and not exists (
    select 1 from public.universal_tasks where id = v_task_id and user_id = v_uid
  ) then
    v_task_id := null;
  end if;

  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id
    limit 1;
  end if;

  if v_task_id is null then
    insert into public.universal_tasks
    select (jsonb_populate_record(
      null::public.universal_tasks,
      p_task || jsonb_build_object(
        'user_id', v_uid,
        'mcat_occurrence_id', p_occurrence_id,
        'source', 'mcat_active_study',
        'status', 'today'
      )
    )).*
    on conflict (user_id, mcat_occurrence_id) where mcat_occurrence_id is not null
      do update set status = 'today', source = 'mcat_active_study', updated_at = v_now
    returning id into v_task_id;
  else
    update public.universal_tasks
      set status = 'today',
          source = 'mcat_active_study',
          daily_role = coalesce(daily_role, 'Must Do'),
          updated_at = v_now
    where id = v_task_id and user_id = v_uid;
  end if;

  update public.mcat_plan_occurrences
    set status = 'in_progress',
        started_at = coalesce(started_at, v_now),
        linked_task_id = v_task_id
  where id = p_occurrence_id and user_id = v_uid;

  return jsonb_build_object('occurrence_id', p_occurrence_id, 'task_id', v_task_id);
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_start_occurrence`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(
  select 1 from pg_proc where proname = 'mcat_start_occurrence'
) as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522070000_rpc_mcat_start_occurrence.sql
git commit -m "feat(mcat): add mcat_start_occurrence RPC"
```

---

## Task 9: RPC `mcat_mark_done`

**Files:**
- Create: `supabase/migrations/20260522080000_rpc_mcat_mark_done.sql`

- [ ] **Step 1: Write the migration file**

`linked_task_id` is the primary link, but the durable guard is `universal_tasks.mcat_occurrence_id`. If the link is null or stale, the RPC falls back to the occurrence-keyed lookup so a valid task is never missed (spec §7 — 1:1 repair safety).

Create `supabase/migrations/20260522080000_rpc_mcat_mark_done.sql`:

```sql
-- Mark an occurrence completed and complete its linked task together (spec §7).
-- No session is logged here — that is the separate "log later" path.
create or replace function public.mcat_mark_done(p_occurrence_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_task_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  update public.mcat_plan_occurrences
    set status = 'completed', completed_at = coalesce(completed_at, v_now)
  where id = p_occurrence_id and user_id = v_uid
  returning linked_task_id into v_task_id;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;

  -- Fallback: linked_task_id may be null or stale; mcat_occurrence_id is the
  -- durable guard, so a valid task is never ignored.
  if v_task_id is null or not exists (
    select 1 from public.universal_tasks where id = v_task_id and user_id = v_uid
  ) then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id
    limit 1;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set status = 'done',
          completed_at = coalesce(completed_at, v_now),
          daily_role = null,
          updated_at = v_now
    where id = v_task_id and user_id = v_uid;
  end if;

  return jsonb_build_object('occurrence_id', p_occurrence_id, 'task_id', v_task_id);
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_mark_done`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(select 1 from pg_proc where proname = 'mcat_mark_done') as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522080000_rpc_mcat_mark_done.sql
git commit -m "feat(mcat): add mcat_mark_done RPC"
```

---

## Task 10: RPC `mcat_log_session`

**Files:**
- Create: `supabase/migrations/20260522090000_rpc_mcat_log_session.sql`

- [ ] **Step 1: Write the migration file**

Both writes use **explicit column lists**, not `jsonb_populate_record` — so `id`, `created_at`, and `updated_at` fall back to their table defaults and can never be inserted as explicit `NULL`s (the topic payload from the Step 2 hook carries only `topic_id` + the 14 mutable fields, no timestamps). The RPC reads each field from `p_session` / `p_topic` with explicit casts. The session insert and the topic upsert commit together; if either fails, both roll back (spec §14.2). A second log for the same occurrence raises `unique_violation` from `mcat_sessions_occurrence_unique_idx` and the whole RPC rolls back (spec §14.4).

Before inserting, if the session links an occurrence, the RPC verifies that occurrence belongs to the caller — otherwise a known occurrence UUID could be used to insert against another user's occurrence and probe the global unique index.

Create `supabase/migrations/20260522090000_rpc_mcat_log_session.sql`:

```sql
-- Insert a session and upsert the topic's progress atomically (spec §14.2).
-- Explicit column lists: id / created_at / updated_at are omitted so their
-- table defaults apply and can never be written as explicit NULLs.
create or replace function public.mcat_log_session(
  p_session jsonb,
  p_topic jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session_id uuid;
  v_occurrence_id uuid := nullif(p_session->>'occurrence_id', '')::uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- If the session links a plan day, that occurrence must belong to the
  -- caller — guards the global mcat_sessions_occurrence_unique_idx.
  if v_occurrence_id is not null then
    if not exists (
      select 1 from public.mcat_plan_occurrences
      where id = v_occurrence_id and user_id = v_uid
    ) then
      raise exception 'MCAT occurrence % not found for current user', v_occurrence_id;
    end if;
  end if;

  insert into public.mcat_sessions (
    user_id, occurrence_id, date, topic_id, minutes, questions_attempted,
    questions_correct, confidence_before, confidence_after, mistake_types,
    notes, flashcards_made
  )
  values (
    v_uid,
    v_occurrence_id,
    (p_session->>'date')::date,
    p_session->>'topic_id',
    coalesce((p_session->>'minutes')::integer, 0),
    coalesce((p_session->>'questions_attempted')::integer, 0),
    coalesce((p_session->>'questions_correct')::integer, 0),
    nullif(p_session->>'confidence_before', '')::integer,
    nullif(p_session->>'confidence_after', '')::integer,
    array(select jsonb_array_elements_text(coalesce(p_session->'mistake_types', '[]'::jsonb))),
    p_session->>'notes',
    coalesce((p_session->>'flashcards_made')::integer, 0)
  )
  returning id into v_session_id;

  insert into public.mcat_topics (
    user_id, topic_id, status, weakness, retest_urgency, questions_attempted,
    questions_correct, explanation_confidence, retest_success, flashcards_due,
    last_reviewed, last_retested, next_review_date, interval_days, ease_factor,
    last_reviewed_at
  )
  values (
    v_uid,
    p_topic->>'topic_id',
    coalesce(p_topic->>'status', 'Not learned yet'),
    coalesce((p_topic->>'weakness')::numeric, 4),
    coalesce((p_topic->>'retest_urgency')::numeric, 2),
    coalesce((p_topic->>'questions_attempted')::integer, 0),
    coalesce((p_topic->>'questions_correct')::integer, 0),
    coalesce((p_topic->>'explanation_confidence')::numeric, 3),
    coalesce((p_topic->>'retest_success')::numeric, 0),
    coalesce((p_topic->>'flashcards_due')::integer, 0),
    nullif(p_topic->>'last_reviewed', '')::date,
    nullif(p_topic->>'last_retested', '')::date,
    nullif(p_topic->>'next_review_date', '')::date,
    coalesce((p_topic->>'interval_days')::integer, 0),
    coalesce((p_topic->>'ease_factor')::numeric, 2.5),
    nullif(p_topic->>'last_reviewed_at', '')::timestamptz
  )
  on conflict (user_id, topic_id) do update set
    status = excluded.status,
    weakness = excluded.weakness,
    retest_urgency = excluded.retest_urgency,
    questions_attempted = excluded.questions_attempted,
    questions_correct = excluded.questions_correct,
    explanation_confidence = excluded.explanation_confidence,
    retest_success = excluded.retest_success,
    flashcards_due = excluded.flashcards_due,
    last_reviewed = excluded.last_reviewed,
    last_retested = excluded.last_retested,
    next_review_date = excluded.next_review_date,
    interval_days = excluded.interval_days,
    ease_factor = excluded.ease_factor,
    last_reviewed_at = excluded.last_reviewed_at,
    updated_at = now();

  return jsonb_build_object('session_id', v_session_id);
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_log_session`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(select 1 from pg_proc where proname = 'mcat_log_session') as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522090000_rpc_mcat_log_session.sql
git commit -m "feat(mcat): add mcat_log_session RPC"
```

---

## Task 11: RPC `mcat_skip_occurrence`

**Files:**
- Create: `supabase/migrations/20260522100000_rpc_mcat_skip_occurrence.sql`

- [ ] **Step 1: Write the migration file**

Uses the same `linked_task_id` → `mcat_occurrence_id` fallback as `mcat_mark_done` so a valid linked task is archived even if the link drifted.

Create `supabase/migrations/20260522100000_rpc_mcat_skip_occurrence.sql`:

```sql
-- Skip an occurrence with a reason; archive its linked task (spec §14.1).
create or replace function public.mcat_skip_occurrence(
  p_occurrence_id uuid,
  p_reason text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_task_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Skip reason is required';
  end if;

  update public.mcat_plan_occurrences
    set status = 'skipped',
        skipped_at = coalesce(skipped_at, v_now),
        skipped_reason = p_reason
  where id = p_occurrence_id and user_id = v_uid
  returning linked_task_id into v_task_id;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;

  -- Fallback: linked_task_id may be null or stale; mcat_occurrence_id is the
  -- durable guard.
  if v_task_id is null or not exists (
    select 1 from public.universal_tasks where id = v_task_id and user_id = v_uid
  ) then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id
    limit 1;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set status = 'archived',
          archived_at = coalesce(archived_at, v_now),
          daily_role = null,
          updated_at = v_now
    where id = v_task_id and user_id = v_uid;
  end if;
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_skip_occurrence`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(select 1 from pg_proc where proname = 'mcat_skip_occurrence') as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522100000_rpc_mcat_skip_occurrence.sql
git commit -m "feat(mcat): add mcat_skip_occurrence RPC"
```

---

## Task 12: RPC `mcat_move_occurrence`

**Files:**
- Create: `supabase/migrations/20260522110000_rpc_mcat_move_occurrence.sql`

- [ ] **Step 1: Write the migration file**

A rescheduled occurrence must stay **actionable** — its status returns to `planned`, not a terminal `moved`, so the snapshot's overdue detection (which counts `planned`/`available`, spec §8) still applies to the new date. `moved_from_date` preserves the *original* planned date as the rescheduled-audit marker; a separate `moved_at` column is intentionally not added — `moved_from_date` (original) plus `updated_at` (last change) already cover audit needs. Uses the same `linked_task_id` → `mcat_occurrence_id` fallback as the other RPCs.

Create `supabase/migrations/20260522110000_rpc_mcat_move_occurrence.sql`:

```sql
-- Reschedule an occurrence; update the linked task's due_date (spec §14.1).
-- The occurrence stays actionable (status -> 'planned'), so overdue
-- detection still applies on the new date.
create or replace function public.mcat_move_occurrence(
  p_occurrence_id uuid,
  p_new_date date
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_task_id uuid;
  v_old_date date;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select planned_date, linked_task_id into v_old_date, v_task_id
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;

  update public.mcat_plan_occurrences
    set planned_date = p_new_date,
        moved_from_date = coalesce(moved_from_date, v_old_date),
        status = 'planned'
  where id = p_occurrence_id and user_id = v_uid;

  -- Fallback: linked_task_id may be null or stale; mcat_occurrence_id is the
  -- durable guard.
  if v_task_id is null or not exists (
    select 1 from public.universal_tasks where id = v_task_id and user_id = v_uid
  ) then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id
    limit 1;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set due_date = p_new_date::timestamptz, updated_at = v_now
    where id = v_task_id and user_id = v_uid;
  end if;
end;
$$;
```

- [ ] **Step 2: Apply the migration**

`apply_migration` — `name`: `rpc_mcat_move_occurrence`, `query`: the SQL above.

- [ ] **Step 3: Verify the function exists**

`execute_sql`:
```sql
select exists(select 1 from pg_proc where proname = 'mcat_move_occurrence') as fn_exists;
```
Expected: `fn_exists` = `true`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260522110000_rpc_mcat_move_occurrence.sql
git commit -m "feat(mcat): add mcat_move_occurrence RPC"
```

---

## Task 13: Advisors check & step gate

Verifies the §14.8 completion gate for Step 1.

- [ ] **Step 1: Run the security advisor**

Use the `get_advisors` MCP tool with `type`: `security`. Review every finding that names one of the objects this plan created (`mcat_topics`, `mcat_sessions`, `mcat_errors`, `mcat_cars_entries`, the 6 `mcat_*` functions).

Expected: no `rls_disabled_in_public` findings for the four new tables (RLS was enabled). If any new finding names a created object (for example `function_search_path_mutable`), fix it: every RPC already declares `set search_path = ''`, so a finding there means a typo — correct the function migration, re-apply, and re-run `get_advisors`.

- [ ] **Step 2: Run the performance advisor**

Use `get_advisors` with `type`: `performance`. New findings on the created tables are acceptable only if they concern empty-table heuristics; record any real index suggestion as a note for Step 3 of the rebuild but do not act on it here.

- [ ] **Step 3: Verify the TypeScript gate is still green**

This plan changed no TypeScript. Confirm the baseline is intact:

Run: `npm run typecheck`
Expected: exits 0, no errors.

Run: `npm run lint`
Expected: exits 0.

Run: `npm test`
Expected: the existing suite passes (no MCAT tests changed in this step).

- [ ] **Step 4: Confirm the `state` blob is untouched**

`execute_sql`:
```sql
select count(*) as still_has_state
from public.mcat_foundation_states
where state is not null;
```
Expected: `still_has_state` = `2` — both existing rows still carry their blob (no data was moved in this step).

- [ ] **Step 5: Commit the gate note**

No file changes — if Steps 1–4 all passed, Step 1 of the rebuild is complete and Step 2 (data service) may begin. If `get_advisors` required a fix, that fix was already committed in its task above; otherwise there is nothing to commit.

---

## Deferred behavioral verification

This plan verifies only that schema objects and functions **exist** — acceptable for Step 1. The RPCs are not behaviorally exercised here. Later plans **must** add behavioral tests / QA cases (spec §14.4 concurrency QA matrix) for:

- **Double seed** — calling `mcat_seed_phase0` twice yields exactly one active plan instance and 70 occurrences (verified in Plan 2, repository/seed tests).
- **Double start** — calling `mcat_start_occurrence` twice for one occurrence yields exactly one linked task; the second call reuses it (Plan 2 + Plan 4).
- **Wrong-user occurrence reference** — `mcat_log_session` with an `occurrence_id` owned by another user raises and writes nothing (Plan 4 QA).
- **Mark done with a stale `linked_task_id`** — `mcat_mark_done` still completes the task found via `mcat_occurrence_id` (Plan 4).
- **Log session twice** — a second `mcat_log_session` for the same occurrence is rejected by `mcat_sessions_occurrence_unique_idx` and rolls back (Plan 4).
- **Move occurrence** — after `mcat_move_occurrence`, the occurrence is still actionable (`status = 'planned'`, new `planned_date`) and the linked task's `due_date` matches the new date (Plan 4).

---

## Self-review — spec coverage for Step 1

- Preflight verification of pre-existing dependencies and `on conflict` index targets → Task 1.
- §4.1 four normalized tables → Tasks 2–5.
- §4.1 `mcat_sessions` one-session-per-occurrence unique index → Task 3.
- §4.3 `universal_tasks.mcat_occurrence_id` + partial unique index → Task 6.
- §4.2 `mcat_foundation_states.stage` → Task 6.
- §14.2 six `security invoker` RPCs → Tasks 7–12.
- §14.4 race-safety: `mcat_seed_phase0` `on conflict` against the active-instance index → Task 7; cross-user `occurrence_id` guard in `mcat_log_session` → Task 10.
- §7 durable link: `linked_task_id` → `mcat_occurrence_id` fallback in mark/skip/move → Tasks 9, 11, 12.
- §14.1 reschedule keeps the occurrence actionable (`status = 'planned'`) → Task 12.
- §4.6 apply via MCP, commit `.sql` files, run `get_advisors` → every task + Task 13.
- §14.5 idempotent DDL, `state` retained → all DDL uses `if not exists`; Task 13 Step 4 confirms retention.
- §14.8 step gate (typecheck/lint/test, migrations applied, no drift) → Task 13.
- §14.4 behavioral cases that this plan cannot cover are explicitly handed to later plans → "Deferred behavioral verification" above.

Data decomposition is intentionally **not** here — it runs in Step 2 once the `repository` write path exists (spec §4.5, §12 step 2).
