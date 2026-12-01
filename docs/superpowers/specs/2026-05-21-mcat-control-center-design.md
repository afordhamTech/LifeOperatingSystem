# MCAT Study Control Center — Design Spec

Date: 2026-05-21
Status: Approved for implementation planning
Branch context: `pre`

## 1. Context & problem

The MCAT feature today is two disconnected subsystems:

- **Foundation OS** — [`src/lib/mcat-foundation.ts`](../../../src/lib/mcat-foundation.ts), table `mcat_foundation_states`. A localStorage-first topic / session / error / CARS tracker (SRS, accuracy, streaks), debounce-synced to Supabase as one JSON blob.
- **Phase 0 Plan** — [`src/lib/mcat-phase-0-template.ts`](../../../src/lib/mcat-phase-0-template.ts) + [`src/lib/mcat-plan-occurrences.ts`](../../../src/lib/mcat-plan-occurrences.ts), tables `mcat_plan_instances` + `mcat_plan_occurrences`. The 70-day study queue. Seeding writes 70 occurrence rows; starting/completing one is intended to create a `universal_tasks` row.

The page [`src/pages/McatFoundationPage.tsx`](../../../src/pages/McatFoundationPage.tsx) is a single 3233-line file doing ad-hoc Supabase I/O inline. The AI export ([`src/hooks/useCanonicalPromptContext.ts`](../../../src/hooks/useCanonicalPromptContext.ts)) reads only localStorage. The two subsystems barely communicate, which is the root of most gaps below.

### Gap analysis vs. the success condition

| # | Criterion | Current state |
|---|-----------|---------------|
| 1 | Page explains current plan state | Partial — a one-line status label, no "day X / behind / target" framing |
| 2 | Supabase ↔ website 1:1 | Broken — localStorage-first blob; migration history drifted from local files |
| 3 | Seeded tasks behave like normal Lifeee tasks | Conflict — occurrences are not tasks; 0 occurrences have a linked task |
| 4 | See today's MCAT work | Mostly done — `McatTodayCommandCard` |
| 5 | See weekly progress | Partial — accuracy exists, plan adherence does not |
| 6 | Identify overdue MCAT work | Gap — overdue occurrences are picked silently, never surfaced |
| 7 | Export MCAT context into AI flow | Gap — one stale localStorage line; weekly prompt is a blank template |
| 8 | Completed tasks update progress metrics | Gap — completion logs a near-empty session only if a timer ran |
| 9 | Missing / partial / duplicate states safe | Mostly done — summaries exist; needs an explicit needs-logging state |
| 10 | Future-ready for weak-topic / error-log tracking | Done — already modeled; must not overbuild |

### Live Supabase verification (2026-05-21)

- MCAT tables exist; `mcat_foundation_states` carries an undocumented `srs_version` column. The `supabase_migrations` history (8 entries) does not match the local `supabase/migrations/` folder (16 files) — the folder is not a reliable record of deployed state.
- Real Foundation data is small: the active account has 78 code-seeded topics, **2 sessions, 4 errors, 0 CARS**.
- The plan is seeded: 70 occurrences (3 completed, 67 planned), **0 with a linked task**, and **no MCAT rows in `universal_tasks`** — live confirmation of gaps #3 and #8.

## 2. Goals & non-goals

### Goals

Deliver all 10 success criteria as one coherent "MCAT Study Control Center": the page explains plan state; Supabase and the website show the same data; the active plan day behaves as a normal Lifeee task; today / weekly / overdue work are visible; completing work updates metrics; the AI planning export carries real MCAT context; missing / partial / duplicate states are handled safely; the data model is ready for future weak-topic / error-log views.

### Non-goals

- Offline editing — Supabase is the source of truth (see §5).
- Multi-template or admin-editable curriculum — the topic catalog stays code-owned.
- A weak-topic analytics dashboard — the data model makes it cheap later; it is not built now.
- Retroactively reconciling the pre-existing `supabase_migrations` ↔ `supabase/migrations/` divergence — flagged as separate dev-workflow debt in §12.

## 3. Decisions locked during brainstorming

1. **One consolidated spec**, one rebuild, six implementation steps.
2. **Occurrences are a private 70-day queue; the active day materializes a real task.** Future days stay occurrences.
3. **Normalize the Foundation OS** out of the JSON blob into relational tables, with a one-time data migration.
4. **Completion is "mark done now, log results later"** — decoupled, with a distinct "Needs logging" surface.
5. **Full rebuild** of the page on a unified data service; split the 3233-line file into modules.
6. **Supabase is the source of truth**; the localStorage-first / offline model is dropped. The running session timer's durable store is `mcat_foundation_states.active_session`; localStorage keeps only an instant-resume mirror of it (written on pause/resume/stop/cancel, reconciled to the Supabase value on load).

## 4. Data model

### 4.1 New tables (normalized Foundation OS)

`mcat_foundation_states.state` is decomposed into four tables. All four: RLS enabled, own-row policies using `(select auth.uid())`, grants to `authenticated` and `service_role`.

**`mcat_topics`** — per-user topic *progress* only. Composite primary key `(user_id, topic_id)`.

| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid not null | FK `auth.users(id)` on delete cascade |
| topic_id | text not null | stable code slug, e.g. `chemical-processes-buffers` |
| status | text not null default `'Not learned yet'` | |
| weakness | numeric not null default 4 | mutable; may be fractional |
| retest_urgency | numeric not null default 2 | mutable |
| questions_attempted | integer not null default 0 | |
| questions_correct | integer not null default 0 | |
| explanation_confidence | numeric not null default 3 | |
| retest_success | numeric not null default 0 | |
| flashcards_due | integer not null default 0 | |
| last_reviewed | date | |
| last_retested | date | |
| next_review_date | date | |
| interval_days | integer not null default 0 | |
| ease_factor | numeric not null default 2.5 | |
| last_reviewed_at | timestamptz | |
| created_at / updated_at | timestamptz not null default now() | `set_updated_at` trigger |

- Primary key `(user_id, topic_id)` — satisfies `unique(user_id, topic_id)`.
- `check (questions_attempted >= 0 and questions_correct >= 0 and questions_correct <= questions_attempted)`
- `check (flashcards_due >= 0)`
- Index `mcat_topics_user_next_review_idx (user_id, next_review_date)` for SRS-due reads.
- Static topic facts (unit, title, priority_label, foundation_fit, yield_score, coursework_alignment, coursework_delay_penalty) are **not** stored — they live in code and merge on read (see §6).

**`mcat_sessions`** — one row per logged study session. `id uuid primary key default gen_random_uuid()`.

| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid not null | FK `auth.users(id)` on delete cascade |
| occurrence_id | uuid | nullable FK `mcat_plan_occurrences(id)` **on delete set null** |
| date | date not null | |
| topic_id | text not null | |
| minutes | integer not null default 0 | |
| questions_attempted | integer not null default 0 | |
| questions_correct | integer not null default 0 | |
| confidence_before | integer | |
| confidence_after | integer | |
| mistake_types | text[] not null default `'{}'` | |
| notes | text | |
| flashcards_made | integer not null default 0 | |
| created_at | timestamptz not null default now() | |

- `check (minutes >= 0)`
- `check (questions_attempted >= 0 and questions_correct >= 0 and questions_correct <= questions_attempted)`
- `check (flashcards_made >= 0)`
- Indexes: `(user_id, date)`, `(user_id, topic_id)`, `(user_id, occurrence_id)`.
- `unique (occurrence_id) where occurrence_id is not null` — at most one plan-linked session per occurrence (hardening pass, §14.4). Ad-hoc sessions with a null `occurrence_id` are unconstrained.
- `occurrence_id` is the link that makes "mark done, log later" work: it records which completed plan day a session belongs to, and therefore which completed days still need logging. `on delete set null` so a removed/changed occurrence never destroys the session.

**`mcat_errors`** — one row per logged error. `id uuid primary key default gen_random_uuid()`.

| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid not null | FK `auth.users(id)` on delete cascade |
| date | date not null | |
| topic_id | text not null | |
| type | text not null | |
| note | text | |
| resolved | boolean not null default false | |
| created_at | timestamptz not null default now() | |

- Indexes: `(user_id, date)`, `(user_id, topic_id)`, `(user_id, resolved)`.

**`mcat_cars_entries`** — one row per CARS log. `id uuid primary key default gen_random_uuid()`.

| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid not null | FK `auth.users(id)` on delete cascade |
| date | date not null | |
| passages | integer not null default 0 | |
| questions_attempted | integer not null default 0 | |
| questions_correct | integer not null default 0 | |
| error_types | text[] not null default `'{}'` | |
| minutes | integer not null default 0 | |
| created_at | timestamptz not null default now() | |

- `check (passages >= 0)`, `check (minutes >= 0)`
- `check (questions_attempted >= 0 and questions_correct >= 0 and questions_correct <= questions_attempted)`
- Index: `(user_id, date)`.

### 4.2 `mcat_foundation_states` — repurposed

Kept as the per-user MCAT meta singleton. Columns retained: `user_id` (PK), `active_session` (jsonb — the running timer), `srs_version` (text), `stage` (text not null default `'Foundation Builder'` — added if absent), `created_at`, `updated_at`.

The `state` blob column is **left untouched** by the normalization migration (read-only). It stays for at least one release as the rollback path. A separate later migration (step 6) drops it, gated on the relational path being verified in production.

### 4.3 `universal_tasks` — one new column (amendment to §4, required by the materialization contract §7)

```
alter table public.universal_tasks
  add column if not exists mcat_occurrence_id uuid
  references public.mcat_plan_occurrences(id) on delete set null;

create unique index if not exists universal_tasks_user_mcat_occurrence_idx
  on public.universal_tasks (user_id, mcat_occurrence_id)
  where mcat_occurrence_id is not null;
```

This partial unique index is the DB-enforced guard: at most one task per `(user_id, occurrence)`. It is consistent with the table's existing feature-specific columns (`routine_instance_id`, `routine_occurrence_index`).

### 4.4 Unchanged

`mcat_plan_instances` and `mcat_plan_occurrences` are already relational and correct (occurrence status constraint verified as `planned | available | in_progress | completed | skipped | moved`; one-in-progress partial unique index present). No schema change.

### 4.5 Data migration

A one-time, **idempotent**, **per-user-guarded** step decomposes each existing `mcat_foundation_states.state` blob into the four new tables.

- Decomposition logic is a pure TypeScript function, `decomposeFoundationState(state) → { topics, sessions, errors, carsEntries }`, unit-tested (see §10).
- For `mcat_topics`, only topics with non-default progress produce a row (status ≠ `'Not learned yet'`, or any of questions_attempted > 0 / flashcards_due > 0 / last_reviewed / last_retested set).
- Guard: a user is migrated only if they currently have zero rows across `mcat_topics` / `mcat_sessions` / `mcat_errors` / `mcat_cars_entries`. Re-running is therefore safe.
- Historical sessions migrate with `occurrence_id = null` (they predate the link).
- Executed via a one-time script (implementation step 2, §12) that reuses the new `repository` write path, so the row mapping is never duplicated in hand-written SQL. The `state` column is read, never written or dropped.

### 4.6 Migration application

New schema (§4.1–4.3) is applied via Supabase MCP `apply_migration` so `supabase_migrations` records it truthfully, with matching `.sql` files committed to `supabase/migrations/`. Run `get_advisors` (security + performance) after the DDL lands and resolve any new findings.

## 5. Module architecture

### 5.1 New `src/lib/mcat/` — the unified data service

| File | Responsibility | Purity |
|------|----------------|--------|
| `types.ts` | All MCAT domain types, incl. `McatControlCenterSnapshot` | — |
| `foundation.ts` | Scoring, SRS, summaries, daily/weekly series, the `COURSE_UNITS` topic seed | Pure (today's `mcat-foundation.ts` minus localStorage) |
| `phase-0-template.ts` | The 70-day Phase 0 template | Pure (moved from `mcat-phase-0-template.ts`) |
| `plan.ts` | Occurrence generation + queue state machine (start/complete/skip/move) | Pure (moved from `mcat-plan-occurrences.ts`) |
| `repository.ts` | **The only file that touches Supabase for MCAT.** Fetch/upsert for topics, sessions, errors, CARS, foundation meta, plan instance, occurrences, MCAT tasks; row↔domain mappers | I/O |
| `snapshot.ts` | `getMcatControlCenterSnapshot(raw) → McatControlCenterSnapshot` — pure assembly of the read model | Pure |
| `materialize.ts` | The occurrence→task materialization contract (§7) | Logic + repository calls |

The localStorage functions (`loadMcatFoundationState`, `saveMcatFoundationState`, `loadActiveSession`, `saveActiveSession`) are removed; only the active-session timer keeps a localStorage mirror for instant resume on reload.

### 5.2 Page split

The 3233-line `McatFoundationPage.tsx` becomes:

- `src/pages/McatFoundationPage.tsx` — thin shell: header, sync badge, tab routing (`today | topics | cars | review`).
- `src/components/mcat/` — `PlanStateCard`, `TodayCommandCard`, `WeeklyProgressCard`, `OverduePanel`, `NeedsLoggingPanel`, `TopicsTab`, `CarsTab`, `ReviewTab`, the dialogs (`LogSessionDialog`, `TopicDetailDialog`, `SkipOccurrenceDialog`, `MoveOccurrenceDialog`), and shared primitives (`HeroStat`, `Metric`, `MiniMetric`).
- `src/hooks/useMcatControlCenter.ts` — loads raw data through `repository`, runs `getMcatControlCenterSnapshot`, and exposes the snapshot plus typed mutations (`seedPlan`, `startOccurrence`, `completeOccurrence`, `skipOccurrence`, `moveOccurrence`, `logSession`, `addError`, `addCarsEntry`, `applySrsReview`, session-timer controls).

### 5.3 Data fetching

React Query (`@tanstack/react-query`, already a dependency) replaces the current `useEffect` + `useState` + manual debounced upsert. One query per table; mutations use optimistic updates with rollback and invalidate the affected queries. There is no manual debounce sync.

### 5.4 AI export integration

[`useCanonicalPromptContext.ts`](../../../src/hooks/useCanonicalPromptContext.ts) imports `repository` + `snapshot` from `src/lib/mcat/` and builds its MCAT block from the **same `McatControlCenterSnapshot`** the page renders. The page and the export cannot diverge — this is the literal "1:1."

## 6. Topic merge contract

`mcat_topics` stores only mutable per-user progress; the static topic catalog is code-owned. The read layer defines one contract:

> `repository.fetchTopics(userId)` returns a merged `McatTopic[]`. For every topic in the code catalog `getSeedMcatTopics()`, it overlays the user's `mcat_topics` row (the 14 mutable fields) when present, or uses code defaults when absent. The page and the snapshot consume only merged `McatTopic` objects. Writes upsert **only** the mutable fields back to `mcat_topics`.

Rendered MCAT topic state = code static catalog + Supabase user progress. Storing code constants in Supabase is explicitly rejected — it would create a new drift surface. This contract holds until/unless a multi-template or admin curriculum system is built (a non-goal).

## 7. Materialization contract

The MCAT plan and actionable tasks are distinct truths:

- `mcat_plan_instances` + `mcat_plan_occurrences` = **MCAT plan / schedule truth.**
- `universal_tasks` = **actionable Lifeee task truth.**
- `mcat_sessions` / `mcat_errors` / `mcat_topics` / `mcat_cars_entries` = **study analytics truth.**

Future MCAT days remain plan occurrences. Only the current / active / overdue actionable occurrence creates or links to a `universal_tasks` row.

### Contract

1. **Seeding** creates the plan instance and 70 plan occurrences. It creates **zero** `universal_tasks` rows.
2. **Activating** today's occurrence creates **or reuses exactly one** linked `universal_tasks` row. Resolution order: reuse `occurrence.linked_task_id` if the task exists → else reuse an existing task with matching `mcat_occurrence_id` → else insert a new task. Insert uses `on conflict (user_id, mcat_occurrence_id) do nothing` then re-selects, so a concurrent double-activation cannot create duplicates.
3. The linked task carries **durable MCAT identity metadata**: `source` (`mcat_active_study`), `template_key`, `template_day_index`, `template_week_index`, `template_phase`, `mcat_occurrence_id` (column), and `generated_from` jsonb holding `plan_instance_id`, `planned_date`, `topic_id`, `learning_type`. `task_type` is `'MCAT'`.
4. The partial unique index `universal_tasks (user_id, mcat_occurrence_id)` (§4.3) guarantees **at most one task per user per occurrence**. Activating the same occurrence twice never produces a duplicate task.
5. The snapshot derives **plan progress from occurrences**, **task actionability from linked `universal_tasks`**, and **study analytics from `mcat_sessions` / `mcat_errors` / `mcat_topics` / `mcat_cars_entries`**.

### Derived rules

- **Mark done** updates the occurrence (`status = 'completed'`, `completed_at`) **and** completes its linked task if one exists.
- The occurrence↔task link is two-way and durable: `occurrence.linked_task_id` ↔ `task.mcat_occurrence_id`, both FKs `on delete set null`.
- **UI language:** seeding shows "70 plan days generated" / "Phase 0 plan seeded" — never "70 tasks generated." A task count is shown only for materialized `universal_tasks` rows.
- **Completed-but-unlogged is not unfinished work.** It appears only under "Needs logging," never under "Overdue."
- **Legacy data:** any pre-existing `universal_tasks` rows with `source = 'mcat_phase_0_seed'` are non-authoritative. On activation, a legacy task matching the occurrence by `template_key` + `template_day_index` may be adopted (linked, `mcat_occurrence_id` set, `source` updated); otherwise it is ignored. Occurrences are the schedule truth.

## 8. The snapshot — `McatControlCenterSnapshot`

`getMcatControlCenterSnapshot(raw)` is a pure, total function. `raw` is everything `repository` fetched: merged topics, sessions, errors, CARS entries, plan instance, occurrences, MCAT tasks, active session, and `today`.

| Field | Shape | Derived from |
|-------|-------|--------------|
| `planState` | `seeded`, `status` (`not_started \| partial \| active \| complete`), `dayIndex`/70, `weekIndex`/10, `daysCompleted`, `daysSkipped`, `daysRemaining`, `daysBehind`, `currentWeekTargetMinutes`, `seedStartDate`, `seedEndDate`, `statusLabel`, `explanation` | occurrences |
| `today` | `occurrence`, `command`, `committedTask`, `hasActiveSession`, `hasLoggedToday` | occurrences + linked task |
| `weeklyProgress` | `weekIndex`, `daysScheduled`, `daysCompleted`, `daysSkipped`, `minutesDone`, `minutesTarget`, `adherencePct`, `accuracyThisWeek`, `sessionsThisWeek`, `questionsThisWeek` | occurrences + sessions/CARS |
| `overdue` | `McatPlanOccurrence[]` — `planned_date < today` and status `planned`/`available` | occurrences |
| `needsLogging` | occurrences with status `completed` and no `mcat_sessions` row carrying their `occurrence_id` | occurrences + sessions |
| `metrics` | `foundationProgressPct`, `overallAccuracy`, `streak`, `flashcardsDue`, `totalMinutes` | sessions/errors/topics/CARS |
| `weakTopics` | top 5 merged topics, ordered per §14.6 | topics |
| `recentErrors` | 10 most recent unresolved `mcat_errors`, ordered per §14.6 | errors |

`planState.explanation` is the plain-English line satisfying success #1, e.g.:

> Day 6 of 70 · Week 1 · 3 done · 2 days behind · this week targets 360 min.

The function is total: missing or partial input yields `not_started` / `partial` planState — it never throws. The hook wrapping `getMcatControlCenterSnapshot` also exposes a data-status flag (`unauthenticated` / `loading` / `ready` / `partial` / `stale` / `error`) so a failed query is never rendered as a clean snapshot — see §14.7.

## 9. Behaviors → success conditions

- **#1 Plan state** — `PlanStateCard` renders `planState.explanation` + `statusLabel`. `not_started` → explanation + a "Start Phase 0 plan" button. `partial` → a "Resume seeding" affordance.
- **#2 Supabase 1:1** — normalized tables (§4) + one shared snapshot (§5.4) feeding both page and export.
- **#3 Active day = real task** — the materialization contract (§7). The active occurrence becomes a first-class `universal_tasks` row visible in the Daily OS, counted in planning, completed normally.
- **#4 Today** — `TodayCommandCard` from `today.command`; Start / Mark done / Skip / Reschedule actions.
- **#5 Weekly** — `WeeklyProgressCard` from `weeklyProgress`: plan adherence (days done vs scheduled, minutes vs week target) and performance (accuracy, sessions, questions).
- **#6 Overdue** — `OverduePanel` lists `overdue` with a count badge; each row offers do-now / reschedule / skip-with-reason.
- **#7 AI export** — `useCanonicalPromptContext` emits a structured MCAT block from the snapshot: plan day + behind count, weekly minutes vs target, today's command, overdue + needs-logging counts, weak topics, recent error patterns. The "Copy weekly review prompt" and "Copy tutor prompt" buttons inject real snapshot data into the templates instead of leaving blank lines.
- **#8 Completion (mark done / log later)** — "Mark done" sets the occurrence `completed` and completes the linked task, **with no session required**. That produces a `needsLogging` item. `NeedsLoggingPanel` surfaces it; "Log results" opens `LogSessionDialog` prefilled from the occurrence's topic; submitting inserts a `mcat_sessions` row with `occurrence_id` set, which updates `mcat_topics` progress and the metrics. Once logged, the item leaves the list.
- **#9 Edge cases** — *Missing*: not seeded / no foundation rows → code defaults + a clear explanation. *Partial*: partial seed → "Resume seeding" inserts only the missing days; completed-but-unlogged → `NeedsLoggingPanel`. *Duplicate*: DB unique indexes (occurrence key, topics PK, `universal_tasks` occurrence index) + idempotent seed and migration.
- **#10 Future-ready** — `mcat_errors`, `mcat_topics.weakness`, and the snapshot's `weakTopics` / `recentErrors` already expose the data a future weak-topic view needs. No additional scaffolding is built now.

## 10. Error handling

- React Query queries each expose an error state; the relevant card shows a clear inline error rather than a blank panel. Mutations use optimistic update + rollback on failure + an inline error.
- `getMcatControlCenterSnapshot` is pure and total — missing/partial input yields `not_started` / `partial`, never a throw.
- Logged out → the page explains "Log in to sync your MCAT plan" (the MCAT queue already requires login today).
- Seed / queue concurrency → the DB unique indexes are the backstop: the occurrence key index, the one-in-progress partial index, and the `universal_tasks` occurrence index. App logic inserts-missing-only and resolves materialization per §7.

## 11. Testing

vitest is already configured. New and migrated tests:

- `snapshot.test.ts` — plan-state math (`dayIndex`, `daysBehind`), overdue detection, weekly adherence, needs-logging detection, and the `not_started` / `partial` edge cases. Pure, high value.
- `materialize.test.ts` — create-or-reuse resolution, no-duplicate guarantee, mark-done updates both occurrence and task.
- `repository` row↔domain mappers — tested as pure functions.
- `decomposeFoundationState` — the blob → 4-table transform, including the "has progress" topic filter.
- Topic merge contract — `fetchTopics` merge logic (the pure overlay part).
- The existing `mcat-phase-0-template.test.ts` and `mcat-plan-occurrences.test.ts` move with their modules into `src/lib/mcat/` and continue to pass.

## 12. Rollout — 6 implementation steps

One rebuild, sequenced into six steps (not future phases):

1. **Schema** — create the 4 tables with RLS, indexes, and CHECK constraints; add `universal_tasks.mcat_occurrence_id` + its partial unique index; add `mcat_foundation_states.stage`; create the MCAT RPC functions (§14.2). Apply via MCP `apply_migration`; commit matching `.sql` files; run `get_advisors`. The `state` column is left intact — no data is moved yet.
2. **`src/lib/mcat/` data service** — `types`, the `foundation` / `phase-0-template` / `plan` moves, `repository`, `snapshot`, `materialize`, with unit tests. Ends by running the one-time, per-user-guarded data-decomposition script (`decomposeFoundationState` + `repository`), which now has the write path it depends on.
3. **Hook + page rebuild** — `useMcatControlCenter`, the component split, React Query wiring; behavior parity plus the new `PlanStateCard` / `WeeklyProgressCard`.
4. **Completion flow** — mark-done / log-later, `NeedsLoggingPanel`, `OverduePanel`, and the materialization contract wired into start / complete / skip / move.
5. **AI export** — snapshot into `useCanonicalPromptContext`; real data injected into the tutor and weekly-review prompt templates.
6. **Verify & clean up** — confirm the relational path in production, then a separate migration drops the `mcat_foundation_states.state` column.

## 13. Open risks & flags

- **Migration-history divergence** — the deployed `supabase_migrations` history does not match the local `supabase/migrations/` folder. This spec does not fix it (non-goal); it is real dev-workflow debt and should be reconciled separately.
- **Two `mcat_foundation_states` rows** — there are two user rows (one appears to be a test account). The data migration is per-user and idempotent, so both are handled safely; no special-casing needed.
- **Advisors after DDL** — `get_advisors` must be run after step 1; pre-existing MCAT tables already mix RLS policy styles, and new findings should be resolved.
- **`state` column drop** — step 6 is intentionally gated. The column must not be dropped until the relational path is confirmed in production.

## 14. Hardening addendum

Added after spec approval to constrain the implementation plan. The plan must not optimize for speed in a way that weakens the central contract: **Supabase is durable truth, occurrences are schedule truth, `universal_tasks` is actionable truth, `mcat_sessions` / `mcat_errors` / `mcat_topics` / `mcat_cars_entries` are analytics truth, and `McatControlCenterSnapshot` is the only read model both the MCAT page and the AI export consume.**

### 14.1 State-transition table

Every MCAT action and exactly what it writes. `—` = no change.

| Action | instances | occurrences | universal_tasks | sessions | topics | errors | cars | meta¹ |
|--------|-----------|-------------|-----------------|----------|--------|--------|------|-------|
| Seed Phase 0 plan | insert 1 (if no active plan) | insert ≤70 missing days (`planned`) | — | — | — | — | — | — |
| Start today's occurrence | — | target → `in_progress` (+`started_at`, `linked_task_id`); any other `in_progress` → `available` | create **or reuse** exactly 1 (`source=mcat_active_study`, `status=today`, identity metadata) | — | — | — | — | `active_session` set |
| Mark done | — | target → `completed` (+`completed_at`) | linked task → done (+`completed_at`), if one exists | — | — | — | — | `active_session` cleared if running |
| Log results later | — | — | — | insert 1 (`occurrence_id` set) | upsert 1 (mutable progress) | — | — | — |
| Reschedule overdue occurrence | — | `planned_date` → new, `moved_from_date` set, status reset to `planned` (stays actionable) | linked task `due_date` → new, if one exists | — | — | — | — | — |
| Skip with reason | — | target → `skipped` (+`skipped_at`, `skipped_reason`) | linked task archived (`archived_at` set), if one exists | — | — | — | — | — |
| Resolve an error | — | — | — | — | — | target row `resolved` → true | — | — |
| Update topic progress | — | — | — | — | upsert 1 (mutable progress / SRS fields) | — | — | — |
| Complete linked universal task² | — | reconciled: linked occurrence → `completed` (+`completed_at` from task) | task → done (+`completed_at`) | — | — | — | — | — |

¹ `meta` = `mcat_foundation_states` (per-user singleton). ² Completing the task from the Daily OS, not the MCAT page.

Notes:
- **Reconciliation:** the generic task system is not coupled to MCAT. When a linked task is completed from the Daily OS, the `repository` fetch path reconciles on next load — an occurrence whose `linked_task_id` task is done, but whose own status is not `completed`/`skipped`, is advanced to `completed`. This is the reverse of Mark done.
- **One session per occurrence:** Log results inserts exactly one `mcat_sessions` row per occurrence (DB-enforced, §14.4); logging again for the same occurrence is rejected.
- **Mark done never logs a session** — that is the entire point of "log later." A completed occurrence with no `mcat_sessions` row referencing it is the `needsLogging` state.
- Logging a **CARS entry** (not among the nine actions above) inserts into `mcat_cars_entries` only; no other table changes.
- **Reschedule keeps the occurrence actionable:** its status returns to `planned` (not a terminal `moved`), so a rescheduled day that later passes is still caught by overdue detection (§8 counts `planned`/`available`). `moved_from_date` records the original planned date as the rescheduled-audit marker.

### 14.2 Transaction & atomicity rules

Critical mutations touch more than one table and must not partially succeed. A browser Supabase client cannot wrap multiple `.from()` calls in a transaction, so every multi-table mutation is a **Postgres RPC function** called via `supabase.rpc()`:

| RPC | Tables touched | Atomic guarantee |
|-----|----------------|------------------|
| `mcat_seed_phase0` | `mcat_plan_instances`, `mcat_plan_occurrences` | plan instance + 70 occurrences commit together or not at all |
| `mcat_start_occurrence` | `mcat_plan_occurrences`, `universal_tasks` | occurrence activation + create-or-reuse of exactly one task (implements §7) |
| `mcat_mark_done` | `mcat_plan_occurrences`, `universal_tasks` | occurrence + linked task complete together |
| `mcat_log_session` | `mcat_sessions`, `mcat_topics` | session insert + topic-progress upsert commit together |
| `mcat_skip_occurrence` | `mcat_plan_occurrences`, `universal_tasks` | occurrence skip + linked-task archive together |
| `mcat_move_occurrence` | `mcat_plan_occurrences`, `universal_tasks` | occurrence reschedule + linked-task `due_date` together |

Single-table mutations — resolve error, update topic progress, add CARS entry — are plain upserts; one statement is already atomic and needs no RPC.

Rules:
- If `mcat_log_session` fails the topic-progress upsert, the whole RPC rolls back — the session row is **not** inserted either, and the hook surfaces an error. The UI never reports analytics updated when they were not.
- **Duplicate prevention is DB-enforced**, not a frontend concern: the occurrence key index, the `universal_tasks (user_id, mcat_occurrence_id)` partial unique index, the `mcat_sessions (occurrence_id)` partial unique index, and the `mcat_topics` primary key. RPCs use `on conflict` against these. Disabled buttons are UX only.
- **RPC security:** all MCAT RPCs are declared `security invoker`, with `set search_path = ''` and fully schema-qualified table names. `invoker` is correct because every RPC only ever touches the caller's own rows, which RLS already enforces — `security definer` would bypass RLS and force every policy check to be re-implemented inside the function, a privilege-escalation risk for no benefit. Each RPC additionally filters by `user_id = (select auth.uid())` defensively.
- The RPC functions are created as DB objects in implementation step 1.

### 14.3 Timezone rules

"Today" is the **user's local calendar date**, never a UTC instant.

- `planned_date`, `seed_start_date`, `seed_end_date`, and every session/error/CARS `date` are `date` columns — calendar dates, not timestamps.
- A single helper from `src/lib/date-helpers` (`toDateKey`) produces "today" as a local-calendar `YYYY-MM-DD` string. MCAT modules **must not** call `new Date().toISOString().slice(0, 10)` — that is UTC and rolls the date early or late for the user.
- The existing code is inconsistent: `mcat-phase-0-template.ts` uses a local `localTodayKey()`, while `mcat-plan-occurrences.ts` uses `toISOString().slice(0, 10)` (UTC). The rebuild removes this split — all "today" derivation goes through `date-helpers`.
- Snapshot `dayIndex` / `weekIndex` math: the difference between two `YYYY-MM-DD` calendar-date strings. Date arithmetic may parse both ends at UTC midnight (the difference is invariant), but both inputs must be local-calendar date strings — never mix a local string with a UTC-derived one.
- Overdue detection compares calendar dates as strings: `occurrence.planned_date < toDateKey(today)`. No `Date`-instant comparison.

### 14.4 Concurrency QA matrix

| Case | Expected outcome | Enforced by |
|------|------------------|-------------|
| Double-click "Start today" | One task created; the second call reuses it | `universal_tasks (user_id, mcat_occurrence_id)` partial unique index + `mcat_start_occurrence` `on conflict` |
| Two tabs start the same occurrence | One task; the slower tab reuses the row | same as above |
| Mark done while a linked-task mutation is still pending | `mcat_mark_done` operates on committed state and is idempotent if already `completed`; result is consistent | RPC atomicity + React Query mutation serialization |
| Log results twice for the same occurrence | The second insert is rejected | `mcat_sessions (occurrence_id) where occurrence_id is not null` partial unique index |
| Reseed while plan rows already exist | Still exactly 70 occurrences; only missing days inserted | occurrence key unique index + `mcat_seed_phase0` insert-missing-only |
| Wrong-user rows | Never read or written across users | RLS own-row policies; every query filtered by `user_id` |
| Existing linked task present | Reused, never duplicated | create-or-reuse resolution (§7 step 2) |

The create-or-reuse resolution and the insert-missing-only seed logic are unit-tested as pure functions (§11). The constraint-backed cases (unique indexes, RLS) are verified as integration/QA cases against a real Supabase instance.

### 14.5 Migration safety checks

The normalization migration must be reversible-by-retention and self-verifying:

- All DDL is idempotent — `create table if not exists`, `create index if not exists`, `add column if not exists`.
- The `mcat_foundation_states.state` blob is **retained** through this release; the decomposition reads it and never writes or deletes it.
- The decomposition script (step 2) reports, per user, **before counts** (topics-with-progress, sessions, errors, CARS entries found in the blob) and **after counts** (rows inserted into each table), and asserts they match.
- It prints a reconciliation report. For the known live data, the active account must show **2 sessions and 4 errors** migrated; the script aborts with no silent partial state if counts do not reconcile.
- The decomposition is per-user guarded — it skips a user who already has normalized rows — so it is safe to re-run.
- `mcat_foundation_states.state` is dropped only in implementation step 6, by a separate migration, gated on a manual production verification checklist — never in the same release as the decomposition.

### 14.6 Deterministic ranking rules

`weakTopics` and `recentErrors` use total, deterministic orderings — a final unique key guarantees a total order so results never reshuffle between loads:

- **`weakTopics`** — top **5** merged topics, leaving out topics labeled "Delay Until Coursework" (the catalog seeds them with the highest weakness, so they would otherwise fill the list). Sort: `weakness desc`, then `retest_urgency desc`, then `next_review_date asc nulls last`, then `topic_id asc`.
- **`recentErrors`** — the **10** most recent unresolved errors. Sort: `date desc`, then `created_at desc`, then `id asc`.

### 14.7 Snapshot data-status flags

A failed query must never be presented as a clean snapshot. The hook returns `{ snapshot, status, failedQueries }`, where `status` is one of:

- `unauthenticated` — no signed-in user; the page shows the log-in explanation.
- `loading` — the initial fetch is in flight.
- `ready` — all queries succeeded.
- `partial` — non-critical queries failed (sessions / errors / CARS); the snapshot is built from what loaded, and the affected cards show an inline error.
- `stale` — a background refetch failed; cached data is shown, flagged stale.
- `error` — a **critical** query failed (plan instance, occurrences, or topics); no trustworthy snapshot can be built.

Critical = plan instance + occurrences (schedule truth) + topics (the merge base). Analytics queries are non-critical.

AI export behavior: if `status` is `error`, `useCanonicalPromptContext` **does not emit a normal MCAT block** — it emits a single explicit line, `"MCAT context unavailable — plan data failed to load; do not assume MCAT status."` If `status` is `partial` or `stale`, the MCAT block is emitted with a trailing `"(partial: <what> unavailable)"` warning. The export never presents failed or stale data as current truth.

### 14.8 Implementation-step completion gates

The six steps (§12) are one rebuild, but each step has a gate that must pass before the next begins:

- `npm test` (vitest) passes, including the step's new tests.
- `npm run typecheck` (`tsc -b`) passes.
- `npm run lint` (`eslint .`) passes.
- Any migration for the step is written, committed as a `.sql` file, and applied via MCP `apply_migration`; `get_advisors` shows no new findings for objects the step created.
- No website ↔ Supabase drift is introduced — the data the page renders derives only from the snapshot, which derives only from Supabase.
- No durable MCAT writes to localStorage are reintroduced — only the running session-timer mirror is permitted.
- The central contract (intro of §14) remains intact.

A step that cannot pass its gate is not done; the plan does not trade gate compliance for speed.

## 15. Revisions after re-review (2026-11-29)

The step plans were re-reviewed against the code six months after they were written. These revisions supersede the matching parts of §4–§14. Everything not listed here stands.

### 15.1 Restarting a stale plan
The seeded plan's 70 days are in the past. Seeding stays insert-missing-only, so a new RPC, `mcat_restart_plan`, archives the active instance (`status = 'archived'`), skips its unfinished occurrences (`skipped_reason = 'Plan restarted'`), archives their open linked tasks, and seeds a fresh instance from a chosen start date — atomically. `PlanStateCard` shows a restart prompt when the plan is 7 or more days behind; the Today card offers it when the plan is complete.

### 15.2 Legacy task index
`universal_tasks_user_source_template_day_idx` (unique on user, source, template_key, template_day_index) was built for the abandoned "seed 70 tasks" approach. It would block materializing day N of any second plan instance, so it is narrowed to `source = 'mcat_phase_0_seed'`.

### 15.3 RPC contract changes
- Task inserts in `mcat_start_occurrence` use an explicit column list (like `mcat_log_session`), so table defaults apply and schema drift cannot null a NOT NULL column.
- Every occurrence RPC checks the current status: start needs `planned | available | in_progress`; mark done rejects `skipped` and is a no-op on `completed`; skip rejects `completed`; move needs `planned | available | in_progress`.
- `mcat_move_occurrence` takes `p_due_at timestamptz`, computed in the browser as local midnight, because `date::timestamptz` in the database is UTC midnight and shows a day early in US time zones.
- `mcat_mark_done` takes an optional `p_completed_at`, used when reconciling a task completed in the Daily OS.
- New `mcat_log_error` inserts an error and applies the legacy topic bump (weakness +1, retest urgency +1, "Not learned yet" → "Learning now") in one transaction. Adding an error is a two-table write, so it was missing from §14.1–§14.2.
- `mcat_plan_occurrences.logging_dismissed_at` lets the user clear a completed day with nothing to log (for example days completed before session links existed). Dismissed days leave Needs logging.

### 15.4 Daily OS reconciliation
§14.1 row 9 is implemented in the loader: an occurrence that is still open while its linked task is `done` is marked completed (with the task's `completed_at`), then occurrences are re-read.

### 15.5 Topic attribution
Plan-day topics ("buffers", "amino acids") are free text and never equal catalog titles. An explicit template-topic → catalog-id map drives the topic used by Start and Log results. Unmapped plan days get no default topic, so the user chooses instead of silently logging against the wrong topic.

### 15.6 Timer and Mark done
The running-timer card (start, pause, resume, stop → log with actual minutes, cancel) is kept. Mark done with a running timer stops it and opens the log dialog prefilled with the actual minutes; closing the dialog is "log later".

Revised in the pre-promotion review (2026-11-30, with second through fifth passes on 2026-12-01):
- Mark done pauses the timer and keeps it on the day instead of clearing it, so "log later" (the button, Escape, a reload) keeps the minutes until the day is logged, however late, unless a Start replaces the timer first (below). **Log results** for a day whose timer is still on it, including a day finished in the Daily OS, opens with the timer's minutes. Logging the day clears the timer. A log opened from a timer (Stop & log, Mark done, **Log results**) clears that timer only, so a dialog left open never clears a newer timer that arrived from another device meanwhile.
- A timer still on a finished day only waits to be logged: the timer card says so and offers **Log results** and discard, not resume or a topic change. If the day already has its log (logged on another device, or from Needs logging on a page that didn't have this timer), that log most likely counts these minutes, so the card leads with **Discard** and offers **Log separately** only for extra study. If the day was finished elsewhere (the Daily OS, another device) while the timer ran, its clock stops at the day's `completed_at`, so idle time after the finish never counts. Once `/mcat` sees that finish, it pauses the timer there and saves the pause, unless the saved timer has changed meanwhile, even only its topic (then the newer saved timer stands), so the stop holds even after the day leaves the loaded plan.
- Skip, Reschedule, **Nothing to log** and Restart take the timer off its day and stop it, keeping its minutes as a leftover (`detachedFrom`). Stop & log logs a leftover ad hoc.
- Start takes over a Study now session started today (on no day, not a leftover), keeping its minutes and topic and resuming it if paused. Any other timer gives way to the new day's timer: one kept for a finished, unlogged day, a leftover, a Study now session from an earlier day, or one on another day (Start moves that day back to available). A toast gives the replaced timer's minutes, and for a finished day says to enter them when logging it, or, if that day already has its log, to add them only if they were extra study.
- Mark done takes the day's own timer or a Study now session from today, never a leftover. Neither Start nor Mark done takes a timer for a day that already has a session.
- Topic details "Start session" points a timer in progress at the topic. A timer waiting on a finished day gives way instead, with the same toast.
- A timer on no plan day that nobody has started, resumed or paused for more than 24 hours is dropped on load, with a toast that gives the minutes it held, so a leftover from the retired page can't linger. A Study now session resumed the next day counts from that resume. A timer on a plan day is never dropped this way.
- A plan-day session is dated the local day the day was finished (never later than today), so logging the next morning doesn't break the streak or move the minutes into the wrong week.
- Stop & log links the session to the timer's day only while that day is in progress or finished and not yet logged. Otherwise (logged, skipped, moved, or moved back to available by another Start) it logs ad hoc instead of failing on the one-session-per-day index.
- `/mcat` reads the saved timer when it opens, whenever it comes back into view (a tab switch, window focus, the phone waking) or back online, and every 30 seconds while it stays in view, so a page left open shows a timer started, finished, logged or discarded on another device or in another tab. A change made on that page that Supabase hasn't confirmed yet (a save still on its way, or one that failed) stays instead. A saved timer the page doesn't have shows once the plan days have reloaded (after a few seconds at most), so its day shows as it is now: a day marked done on the phone shows as waiting to be logged, not as a paused session to resume. The page's own timer changed elsewhere (paused, marked done, given another topic), or cleared, shows at once while the plan days reload. Until they land, about a second, the page judges that timer against the plan days from before the change. Stop & log on a Study now session the other device just moved onto a day logs it ad hoc and takes it off that day. A timer whose day was just marked done there still acts as a paused session: Topic details points it at another topic instead of starting a new timer, and Start's toast says to add its minutes with Log session rather than in that day's log. Until a read brings in another device's change, a click acts on the page's old copy and the last save wins: a timer logged or discarded elsewhere can come back, and changes made elsewhere to the same timer are overwritten. That lasts until the next read, so up to 30 seconds for a page that stays in view. A click that lands while a read is under way and replaces a saved timer the page never showed gets a toast giving that timer's minutes as for Start, and Start's own toast judges the timer it replaced against the newest plan days loaded.
- Saving a Daily OS task linked to a plan day refetches the MCAT query, so its loader reconciles the day right away (§15.4) and the Dashboard, the AI export and `/mcat` move on without a reload, in the app's other tabs and windows on the same device too. While a plan day's timer runs, `/mcat` also refetches every minute, so a day finished on another device stops the clock within a minute.

### 15.7 Today command states
`unseeded | ready | overdue | in_progress | completed_needs_logging | plan_complete`. Today's own occurrence, once completed and not yet logged or dismissed, stays current so "Log results" is offered right away. `plan_complete` replaces the old fall-through that told a finished user to seed again.

### 15.8 AI export
The export reads the same React Query snapshot through a read-only hook with no timer state and no refetch on window focus, because the prompt hook is mounted on every route.

### 15.9 Data decomposition
One guard per user (zero rows across all four tables, checked once), multi-row inserts, topics reconciled along with sessions, errors and CARS. The generated SQL runs through `execute_sql` in a single transaction rather than `apply_migration`, so personal study notes never land in migration history.

### 15.10 Migrations and verification
The schema ships as two idempotent migration files (schema, then RPCs). The §14.4 concurrency matrix and every RPC behavior run in the vitest suite against embedded Postgres (PGlite) with Supabase's `auth.uid()` and roles stubbed. Applying to production waits until the Supabase project is reachable again; the runbook is `docs/superpowers/runbooks/mcat-control-center-rollout.md`.

### 15.11 Page parity
The original split dropped the Practice tab, the Phase 0 schedule view, the roadmap, and the idle-start card. They are kept. Commits stay green without a placeholder page: the localStorage API is removed in the same change that replaces the legacy page.
