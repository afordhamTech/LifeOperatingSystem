# MCAT Study Control Center — Rollout Runbook

Branch: `feat/mcat-control-center`. Spec: `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` (§15 is current). Plan: `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md`.

**Status, 2026-12-01:** steps 1–3 are done on the live project (`yursaohmdczkhvvpddat`). All five migrations are applied and recorded, the advisors are clean for MCAT, and the Foundation data has been moved. Steps 4–5 (deploy, signed-in check) remain. On 2026-11-29 the project had been unreachable (a paused free-tier project); it was restored before step 2.

**Order matters: database first, then the app.** The new page and the AI export read tables and call RPCs that only exist after step 2.

## 1. Bring the project back

1. Open the Supabase dashboard and check the project's status.
2. If it is paused, restore it. Free-tier projects can usually be restored from the dashboard for about 90 days after pausing. After that, the dashboard offers a backup download, and you restore it into a new project.
3. If you end up on a **new** project, update `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` and in the Cloudflare build settings. Then check `select count(*) from public.mcat_foundation_states` and the plan tables to see what data survived.
4. Confirm the MCP connection works: `execute_sql` → `select 1`.

## 2. Apply the migrations

Apply in this order:

| File | `name` |
|------|--------|
| `supabase/migrations/20261129100000_mcat_control_center_schema.sql` | `mcat_control_center_schema` |
| `supabase/migrations/20261129100100_mcat_control_center_rpcs.sql` | `mcat_control_center_rpcs` |
| `supabase/migrations/20261130100000_mcat_cover_foreign_keys.sql` | `mcat_cover_foreign_keys` |
| `supabase/migrations/20261130110000_mcat_backfill_occurrence_links.sql` | `mcat_backfill_occurrence_links` |
| `supabase/migrations/20261201100000_mcat_plan_instances_rls_initplan.sql` | `mcat_plan_instances_rls_initplan` |

All five are idempotent, so re-running them is safe.

**How they were applied (2026-12-01).** The Supabase MCP's `apply_migration` asks for a confirmation that never reached the person (four timeouts, nothing applied). So the first four went in as one paste in the Supabase SQL editor, and the fifth went in through `execute_sql`. Each run was wrapped in `begin … commit`, together with an insert into `supabase_migrations.schema_migrations` using the repo file's version and name. `list_migrations` therefore matches the folder, and no files need renaming. If `apply_migration` works for you, use it instead. After it runs, rename the local file to the version Supabase recorded, so the folder keeps matching the deployed history (spec §13).

Then run `get_advisors` (`security`, then `performance`). Results on 2026-12-01:

- **Performance.** No `unindexed_foreign_keys` on MCAT tables: the third migration indexes `universal_tasks.mcat_occurrence_id`, `mcat_plan_occurrences.linked_task_id` and `mcat_plan_occurrences.plan_instance_id`. `auth_rls_initplan` flagged the four older `mcat_plan_instances` policies; the fifth migration fixes them, and `schema.test.ts` now fails if any MCAT policy calls a bare `auth.uid()`. New indexes show up as `unused_index` until the page gets traffic; that is expected.
- **Security.** Nothing specific to MCAT. Every RPC sets `search_path = ''` and only `authenticated` and `service_role` can execute it. Like every other public table, the MCAT tables appear under `pg_graphql_anon_table_exposed` and `pg_graphql_authenticated_table_exposed`. That comes from Supabase's default grants to `anon`. RLS still returns no rows to signed-out callers, and signed-in users see only their own. Revoking `anon` is a project-wide change, so it is left for its own pass.

Known pre-existing issue: the repo's migration files cannot be replayed in filename order (`20260516040000_lifeee_grants_and_idempotency.sql` grants on a table created by `20260517000000_life_routines.sql`). The live database is unaffected. The test harness works around it (`src/lib/mcat/sql/test-db.ts`); fix it if you ever rebuild a database from the folder.

### Before applying: check the live schema matches

The migrations assume what the repo files say. Each query below should return **0 rows**:

```sql
-- universal_tasks columns the start RPC writes
select c from (values ('id'),('user_id'),('title'),('description'),('task_type'),('domain'),('due_date'),
  ('estimated_minutes'),('priority'),('priority_score'),('consequence_level'),('status'),('daily_role'),
  ('notes'),('source'),('template_key'),('template_day_index'),('template_week_index'),('template_phase'),
  ('generated_from'),('completed_at'),('archived_at'),('updated_at')) v(c)
where not exists (select 1 from information_schema.columns
  where table_schema='public' and table_name='universal_tasks' and column_name=v.c);

-- indexes the seed RPC's ON CONFLICT clauses depend on
select i from (values ('mcat_plan_instances_user_template_active_idx'),
  ('mcat_plan_occurrences_user_plan_day_idx'), ('mcat_plan_occurrences_one_in_progress_idx')) v(i)
where not exists (select 1 from pg_indexes where schemaname='public' and indexname=v.i);
```

If either returns rows, stop and reconcile the live schema with the repo first.

## 3. Move the Foundation OS data (one time)

This copies each user's `mcat_foundation_states.state` blob into `mcat_topics`, `mcat_sessions`, `mcat_errors` and `mcat_cars_entries`. It never changes or deletes `state`.

Do this as close to step 4 as you can, and don't use the old `/mcat` between the export and the new build going live. Anything logged there lands only in `state`, and the move can't be re-run for a user who already has rows. If `state->>'updatedAt'` changed after your export, delete that user's rows in the four tables and run the move again (safe until the new page has written anything).

`active_session` isn't moved. A timer the old page left there (the live check on 2026-11-30 found one paused timer from 2026-05-07) is cleared by the new page on first load: it drops a timer that is on no plan day and was started more than 24 hours ago, and says so.

1. `execute_sql`: `select user_id, state from public.mcat_foundation_states;` and save the JSON array to a file outside the repo (it contains your study notes).
2. Dry run, which prints per-user counts:
   ```bash
   npx tsx scripts/mcat-decompose-foundation-state.ts /path/to/blobs.json --dry-run
   ```
   Check the counts against the blob (`jsonb_array_length(state->'sessions')` and so on). Rows reported as "skipped invalid" had no date or topic.
3. Generate the SQL, then run it with `execute_sql` in one call. It is wrapped in `begin … commit`. **Don't** use `apply_migration`: that would store your notes in the migration history.
   ```bash
   npx tsx scripts/mcat-decompose-foundation-state.ts /path/to/blobs.json > /path/to/decompose.sql
   ```
4. Reconcile. Per user, the table counts must equal the dry-run counts:
   ```sql
   select f.user_id,
     (select count(*) from public.mcat_topics t where t.user_id = f.user_id) as topics,
     (select count(*) from public.mcat_sessions s where s.user_id = f.user_id) as sessions,
     (select count(*) from public.mcat_errors e where e.user_id = f.user_id) as errors,
     (select count(*) from public.mcat_cars_entries c where c.user_id = f.user_id) as cars
   from public.mcat_foundation_states f;
   ```
   Running the script again is a no-op: each user is guarded once, on having zero rows in all four tables.
5. Delete the blob and SQL files.

**Done on 2026-12-01.** One user moved 3 topics, 3 sessions, 4 errors and 0 CARS entries, matching the dry run. The other had nothing to move. The study notes contain characters that are easy to lose when the SQL is copied into a tool call: zero-width spaces, tabs, `−`, `→`. So the generated SQL was run as printable ASCII, with those characters in `U&'…'` escapes. A checksum check before `commit` compared the written rows with what the original file writes in a local database. At the move, `state->>'updatedAt'` was 2026-05-16T02:26:37Z and 2026-05-23T01:53:12Z. If either has changed by the time step 4 ships, someone used the old `/mcat` in between. Redo that user as described above.

## 4. Deploy the app

Merge `feat/mcat-control-center` the way you normally promote (`pre` → `main`). Only then let Cloudflare build. Ordinary task saves never send the new `mcat_occurrence_id` column, so the Daily OS keeps working even if the deploy lands first. The MCAT page itself needs steps 2–3.

Once the build is live, reload every open Lifeee tab (and the phone) so none keeps running the old `/mcat`.

## 5. Check it signed in

On `/mcat`:

1. The plan card explains where you are. With the May plan this reads "Day 4 of 70 … 67 days behind" with a **Restart plan** prompt.
2. **Restart plan** → pick a start date → a fresh 70-day plan; the May days show as skipped ("Plan restarted").
3. **Start** today's day → a task appears in the Daily OS (Tasks) and the timer runs. (If you pressed **Study now** earlier today, Start takes over that timer and keeps its minutes.)
4. **Mark done** with the timer running → the log dialog opens with your real minutes. **Log later** closes it: the day sits under **Needs logging**, and the timer card says the day is finished and waiting to be logged, with **Log results** and discard.
5. **Log results** (on the timer card or under Needs logging; on the Today card too until midnight) → the dialog opens with the timer's minutes, not the plan estimate, even the next day. Saving clears the timer, and topic accuracy, weekly minutes, and the Review tab update. The next day the Today card moves on to **Start** for the next plan day, so log the finished day from the timer card or Needs logging first: Start replaces the waiting timer (step 7).
6. Start a day, then finish its task from the Daily OS instead → within a few seconds the Dashboard's MCAT line moves on and `/mcat` shows that plan day as done, in this tab or another one on the same device. (An `/mcat` page open on another device catches up within a minute while the timer runs.) The timer card stops at the moment you finished, and **Log results** uses those minutes.
7. The next day, with a finished day's timer still waiting, press **Start** on the Today card → a toast gives the waiting timer's minutes, and the new day gets its own timer. **Log results** for the finished day then opens with the plan estimate, so enter the toast's minutes instead. A timer left from a skipped day, or from **Nothing to log**, is replaced the same way instead of counting toward the new day. (Until midnight the Today card stays on the day you finished, so this check needs the next day.)
8. Log a day the morning after you finished it → the dialog says which day it counts toward, and your streak and that week's minutes include it.
9. Reschedule a day → its task's due date in Tasks is the same calendar day (not the day before).
10. AI Prompts drawer → the MCAT block matches the page (day, behind count, needs-logging count). Its weak topics leave out "Delay Until Coursework" topics.
11. Days finished before this release with nothing to log → **Nothing to log** clears them.
12. Two devices: with `/mcat` open on the laptop, **Start** a day on the phone, then **Mark done** and **Log later** there. Back on the laptop (switch to its tab or wake it; a laptop page that stayed in view catches up within half a minute) → the timer card shows that day waiting to be logged, and **Log results** opens with the phone's minutes. Save it → the phone's timer card goes away when you wake the phone (or within half a minute if `/mcat` stays open there).

`/mcat/preview` (dev server only) shows the page's states with sample data if you want to compare. Its timer only runs as Study now, so it can't show a finished day's timer waiting to be logged.

## 6. Later: drop the legacy blob

After a week or two of normal use, follow `docs/superpowers/plans/2026-05-22-mcat-step-6-cleanup.md`. It backs up and drops `mcat_foundation_states.state` and removes the now-unused MCAT helpers in `src/lib/lifeee-persistence.ts` and `src/lib/mcat/plan.ts`.
