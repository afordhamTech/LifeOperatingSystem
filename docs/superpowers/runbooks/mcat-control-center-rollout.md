# MCAT Study Control Center — Rollout Runbook

Branch: `feat/mcat-control-center`. Spec: `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` (§15 is current). Plan: `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md`.

The code is built and tested, but nothing has been applied to the live database. As of 2026-11-29 the Supabase project (`yursaohmdczkhvvpddat`) was unreachable: its hostname no longer resolved and the MCP reported "Database is possibly not accessible". That usually means a paused free-tier project.

**Order matters: database first, then the app.** The new page and the AI export read tables and call RPCs that only exist after step 2.

## 1. Bring the project back

1. Open the Supabase dashboard and check the project's status.
2. If it is paused, restore it. Free-tier projects can usually be restored from the dashboard for about 90 days after pausing. After that, the dashboard offers a backup download, and you restore it into a new project.
3. If you end up on a **new** project, update `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` and in the Cloudflare build settings. Then check `select count(*) from public.mcat_foundation_states` and the plan tables to see what data survived.
4. Confirm the MCP connection works: `execute_sql` → `select 1`.

## 2. Apply the three migrations

Apply with the Supabase MCP `apply_migration`, in this order:

| File | `name` |
|------|--------|
| `supabase/migrations/20261129100000_mcat_control_center_schema.sql` | `mcat_control_center_schema` |
| `supabase/migrations/20261129100100_mcat_control_center_rpcs.sql` | `mcat_control_center_rpcs` |
| `supabase/migrations/20261130100000_mcat_cover_foreign_keys.sql` | `mcat_cover_foreign_keys` |

All three are idempotent, so re-running them is safe. Then:

- `list_migrations` — note the version Supabase recorded for each, and rename the three local files to match, so the folder stops drifting from the deployed history (spec §13).
- `get_advisors` (`security`, then `performance`) — expect no new findings on `mcat_*` objects. Every RPC sets `search_path = ''` and is executable only by `authenticated` and `service_role`. The third migration indexes the three MCAT plan-day foreign keys (`universal_tasks.mcat_occurrence_id`, `mcat_plan_occurrences.linked_task_id`, `mcat_plan_occurrences.plan_instance_id`) that the performance advisor's `unindexed_foreign_keys` lint would otherwise flag. Brand-new indexes show up as `unused_index` until the page gets traffic; that is expected.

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
6. Start a day, then finish its task from the Daily OS instead → within a few seconds the Dashboard's MCAT line moves on and `/mcat` shows that plan day as done. The timer card stops at the moment you finished, and **Log results** uses those minutes.
7. The next day, with a finished day's timer still waiting, press **Start** on the Today card → a toast gives the waiting timer's minutes, and the new day gets its own timer. **Log results** for the finished day then opens with the plan estimate, so enter the toast's minutes instead. A timer left from a skipped day, or from **Nothing to log**, is replaced the same way instead of counting toward the new day. (Until midnight the Today card stays on the day you finished, so this check needs the next day.)
8. Log a day the morning after you finished it → the dialog says which day it counts toward, and your streak and that week's minutes include it.
9. Reschedule a day → its task's due date in Tasks is the same calendar day (not the day before).
10. AI Prompts drawer → the MCAT block matches the page (day, behind count, needs-logging count). Its weak topics leave out "Delay Until Coursework" topics.
11. Days finished before this release with nothing to log → **Nothing to log** clears them.

`/mcat/preview` (dev server only) shows the page's states with sample data if you want to compare. Its timer only runs as Study now, so it can't show a finished day's timer waiting to be logged.

## 6. Later: drop the legacy blob

After a week or two of normal use, follow `docs/superpowers/plans/2026-05-22-mcat-step-6-cleanup.md`. It backs up and drops `mcat_foundation_states.state` and removes the now-unused MCAT helpers in `src/lib/lifeee-persistence.ts` and `src/lib/mcat/plan.ts`.
