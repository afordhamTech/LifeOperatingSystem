> **Still applies (2026-11-29):** run after the rollout in `docs/superpowers/runbooks/mcat-control-center-rollout.md`. The legacy MCAT helpers it removes are now unused by the rebuilt page.

# MCAT Step 6 — Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close out the rebuild — verify the relational path in production, back up and drop the legacy `mcat_foundation_states.state` blob, remove dead legacy MCAT code, and run a final acceptance check against the expanded success condition.

**Architecture:** This step makes no behavior changes. It is gated: the `state` column is dropped only after a verification checklist confirms the relational tables are authoritative and the rebuilt feature works (spec §13 — "the column must not be dropped until the relational path is confirmed in production").

**Tech Stack:** PostgreSQL (Supabase), SQL migrations, TypeScript, Supabase MCP tools.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 6 (and §13).

**Depends on:** Steps 1–5 — the full rebuild is complete and has run in production.

---

## Conventions for this plan

- The `state` drop (Task 3) is **gated**: do not start it until Task 2's checklist fully passes.
- Dead-code removal is grep-verified: a symbol is removed only when it has zero non-test references.
- This step changes no MCAT behavior; the final task confirms that.

---

## Task 1: Preflight — verify the rebuild is complete

- [ ] **Step 1: Verify Steps 1–5 landed**

Run: `npm test` — expected: all MCAT suites pass (`src/lib/mcat/*.test.ts`).
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

Run: `ls src/lib/mcat/ src/components/mcat/ src/hooks/useMcatControlCenter.ts`
Expected: the data service, components, and hook all exist.

- [ ] **Step 2: Confirm the schema is in place**

`execute_sql`:
```sql
select
  (select count(*) from information_schema.tables
   where table_schema='public'
     and table_name in ('mcat_topics','mcat_sessions','mcat_errors','mcat_cars_entries')) as new_tables,
  (select count(*) from information_schema.columns
   where table_schema='public' and table_name='universal_tasks'
     and column_name='mcat_occurrence_id') as task_col;
```
Expected: `new_tables` = `4`, `task_col` = `1`.

This task writes no files.

---

## Task 2: Production verification checklist (the drop gate)

The `state` drop in Task 3 proceeds only if **every** check here passes. Spec §13.

- [ ] **Step 1: Relational tables are authoritative**

`execute_sql`:
```sql
select user_id,
  coalesce(jsonb_array_length(state->'sessions'),0) as blob_sessions,
  (select count(*) from public.mcat_sessions s where s.user_id = f.user_id) as table_sessions,
  coalesce(jsonb_array_length(state->'errors'),0) as blob_errors,
  (select count(*) from public.mcat_errors e where e.user_id = f.user_id) as table_errors,
  coalesce(jsonb_array_length(state->'carsEntries'),0) as blob_cars,
  (select count(*) from public.mcat_cars_entries c where c.user_id = f.user_id) as table_cars
from public.mcat_foundation_states f;
```
Expected: for every user, `table_sessions ≥ blob_sessions`, `table_errors ≥ blob_errors`, `table_cars ≥ blob_cars` (≥ because new activity since the decomposition only adds rows). If any table count is **below** its blob count, the decomposition is incomplete — **stop**, do not drop `state`; investigate.

- [ ] **Step 2: The app reads only the relational path**

Run: `grep -rn "->'state'\|\.state\b\|mcat_foundation_states" src/lib/mcat/ src/hooks/useMcatControlCenter.ts src/hooks/useCanonicalPromptContext.ts`
Expected: the only `mcat_foundation_states` references are `fetchMcatFoundationMeta` / `saveMcatActiveSession` reading/writing `active_session` and `stage` — **no** code reads the `state` column. If any code still reads `state`, fix it before proceeding.

- [ ] **Step 3: Manual browser check**

`npm run dev`, signed in, `/mcat`. Confirm the page loads, the plan state shows, today's command works, topics/CARS/review render, logging a session updates metrics. The feature is fully working off the relational tables.

- [ ] **Step 4: Advisors are clean**

`get_advisors` (`security`, then `performance`). No unresolved MCAT findings.

- [ ] **Step 5: Record the gate result**

No files change. Record pass/fail for Steps 1–4. **All four must pass** for Task 3 to proceed.

---

## Task 3: Back up and drop the `state` column

Gated on Task 2. A backup table preserves the blob as a rollback path even after the column is gone (spec §14.5).

**Files:**
- Create: `supabase/migrations/20260522120000_mcat_drop_state_blob.sql`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260522120000_mcat_drop_state_blob.sql`:

```sql
-- Step 6 cleanup: the Foundation OS blob is fully decomposed into the
-- relational tables and verified in production (spec §13). Back the blob up,
-- then drop the column.

-- Backup table: RLS on, no authenticated policies -> service_role only.
create table if not exists public.mcat_foundation_states_state_backup as
  select user_id, state, now() as backed_up_at
  from public.mcat_foundation_states;

alter table public.mcat_foundation_states_state_backup
  enable row level security;

grant all on public.mcat_foundation_states_state_backup to service_role;

-- Drop the live blob column.
alter table public.mcat_foundation_states
  drop column if exists state;
```

- [ ] **Step 2: Apply the migration**

Apply with the `apply_migration` MCP tool, `name`: `mcat_drop_state_blob`.

- [ ] **Step 3: Verify**

`execute_sql`:
```sql
select
  (select count(*) from information_schema.columns
   where table_schema='public' and table_name='mcat_foundation_states'
     and column_name='state') as state_col,
  (select count(*) from public.mcat_foundation_states_state_backup) as backup_rows;
```
Expected: `state_col` = `0` (column dropped), `backup_rows` = the number of `mcat_foundation_states` rows (the blob is preserved in the backup).

- [ ] **Step 4: Confirm the app still works**

Run: `npm run dev`, `/mcat` — the page still loads and functions (it never read `state`).
Run: `get_advisors` (`security`) — confirm the backup table shows no `rls_disabled_in_public` finding (RLS was enabled).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20260522120000_mcat_drop_state_blob.sql
git commit -m "feat(mcat): back up and drop the legacy foundation state blob"
```

---

## Task 4: Remove dead legacy MCAT code

The rebuilt feature uses `src/lib/mcat/`. Legacy MCAT helpers in `lifeee-persistence.ts` and superseded exports are now dead. Remove each only when grep confirms zero non-test references.

**Files:**
- Modify: `src/lib/lifeee-persistence.ts`
- Possibly modify: `src/lib/mcat/foundation.ts`, `src/lib/mcat/plan.ts`

- [ ] **Step 1: Identify dead legacy persistence helpers**

For each symbol below, run `grep -rn "<symbol>" src --include="*.ts" --include="*.tsx"` and note whether anything outside `lifeee-persistence.ts` itself (and outside test files) references it:

- `fetchActiveMcatPlanInstance`, `createMcatPlanInstance`, `fetchMcatPlanOccurrences`, `upsertMcatPlanOccurrences`, `updateMcatPlanOccurrence` (lifeee-persistence versions)
- `rowToMcatPlanOccurrence`, `occurrenceToRow`
- the `McatPlanInstance` and `McatPlanOccurrenceRow` types in `lifeee-persistence.ts`
- `fetchUniversalTasksByTemplate`

- [ ] **Step 2: Remove the confirmed-dead helpers**

Delete every symbol from Step 1 that has zero non-test references, along with its now-unused imports (e.g. the `@/lib/mcat/plan` import of `normalizeMcatPlanOccurrence` if nothing else in the file uses it). Keep `isUuid` if anything else in the file still uses it; remove it if not. Do **not** remove `taskToRow`, `rowToTask`, `fetchUniversalTasks`, or non-MCAT helpers.

- [ ] **Step 3: Remove superseded MCAT exports**

Check these and remove if unreferenced (non-test):
- `buildMcatTodayCommand` and the legacy `McatTodayCommand` type in `src/lib/mcat/plan.ts` — superseded by the snapshot's `today.command`.
- `getMcatDailyNextMove` in `src/lib/mcat/foundation.ts` — superseded by `buildMcatPromptBlock`.
- `MCAT_TUTOR_PROMPT`, `MCAT_WEEKLY_REVIEW_PROMPT` in `src/lib/mcat/foundation.ts` — superseded by the Step 5 prompt fillers.

If any still has a live reference, leave it and note why.

- [ ] **Step 4: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0 (no unused-symbol warnings for the removed code).
Run: `npm test` — expected: passes.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(mcat): remove dead legacy MCAT persistence and helpers"
```

---

## Task 5: Final acceptance check

Verify the rebuilt feature against the expanded success condition. No files change — this is the closing gate.

- [ ] **Step 1: Walk the success condition**

`npm run dev`, signed in, `/mcat`. Confirm each:

1. **The page explains the current plan state** — `PlanStateCard` shows the plain-English line (day X/70, week, behind count, week target).
2. **Supabase and website are 1:1** — the page renders only the snapshot, which derives only from Supabase; `grep -rn "localStorage" src/lib/mcat/ src/hooks/useMcatControlCenter.ts src/components/mcat/` matches only `active-session-mirror.ts`.
3. **Seeded MCAT tasks behave like normal Lifeee tasks** — start today's occurrence; confirm a `universal_tasks` row appears in the Daily OS / task views and completes normally.
4. **The user can see today's MCAT work** — `TodayCommandCard`.
5. **The user can see weekly progress** — `WeeklyProgressCard` (plan adherence + accuracy).
6. **The user can identify overdue MCAT work** — `OverduePanel` with its count.
7. **MCAT context exports into the AI planning flow** — the AI Prompt Drawer shows the structured MCAT block; the Review-tab prompts are data-filled.
8. **Completed MCAT tasks update progress metrics** — mark done → log results → metrics move.
9. **Missing/partial/duplicate states are handled** — unseeded shows the seed prompt; a completed-but-unlogged day shows under Needs logging; reseeding keeps 70 days.
10. **Future-ready** — `mcat_errors` + `mcat_topics.weakness` + the snapshot's `weakTopics`/`recentErrors` are in place for a later weak-topic view; nothing extra was built.

- [ ] **Step 2: Final static gate**

Run: `npm test`, `npm run typecheck`, `npm run lint` — all green.
Run: `get_advisors` (`security`, `performance`) — no unresolved MCAT findings.

- [ ] **Step 3: Note remaining flagged debt**

Record (no code change) that the pre-existing `supabase_migrations` ↔ `supabase/migrations/` history divergence (spec §2, §13) remains intentionally out of scope — it is a dev-workflow cleanup for a separate effort, not a website↔Supabase data issue.

- [ ] **Step 4: Done**

If Steps 1–2 pass, the MCAT Study Control Center rebuild is complete.

---

## Self-review — spec coverage for Step 6

- §12 step 6 / §13: verify the relational path in production, then drop `state` via a separate gated migration → Tasks 2–3.
- §14.5: `state` preserved until proven, then backed up before the drop → Task 3 backup table.
- Dead-code removal so the codebase reflects the rebuilt design → Task 4.
- The expanded success condition is verified end-to-end → Task 5.
- §2 / §13: the migration-history divergence is explicitly left as separate flagged debt → Task 5 Step 3.
