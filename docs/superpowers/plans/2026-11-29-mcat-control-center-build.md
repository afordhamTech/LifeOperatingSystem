# MCAT Study Control Center — Consolidated Build Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the MCAT Study Control Center (spec §1–§15) in code: schema and RPCs as migration files, the `src/lib/mcat/` data service, the rebuilt page, the completion flow, and the AI export, with the project's checks green.

**Architecture:** Migrations are files plus PGlite-backed SQL tests (the live Supabase project is unreachable, spec §15.10). Pure domain logic lives in `src/lib/mcat/` and is unit-tested; `repository.ts` is the only MCAT file that talks to Supabase. One React Query query feeds `getMcatControlCenterSnapshot`, which both the page and the AI export render. The page is a thin container around a presentational `McatControlCenterView`, so a dev-only preview route can render it from fixtures.

**Tech Stack:** TypeScript, React 19, Vite, TanStack Query, Radix/shadcn UI, Recharts, Supabase JS, vitest, `@electric-sql/pglite`.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` (read §15 first — it revises §4–§14).

**Supersedes:** `2026-05-22-mcat-step-1` through `step-5` plans. `step-6-cleanup` still applies after production verification.

## Global Constraints

- "Today" is always `toDateKey()` from `@/lib/date-helpers`; no `toISOString().slice(0, 10)` in MCAT code (spec §14.3).
- Only `src/lib/mcat/repository.ts` touches Supabase for MCAT (spec §5.1).
- Multi-table MCAT writes are RPCs: `security invoker`, `set search_path = ''`, schema-qualified names, `auth.uid()` guard (spec §14.2).
- No durable MCAT data in localStorage; only the running-timer mirror (spec §3.6).
- Every commit leaves `npm test`, `npm run typecheck`, and `npm run lint` passing (spec §14.8).
- UI copy: "70 plan days", never "70 tasks" (spec §7).

## Review Focus

1. **A plan that is weeks behind** (the user's real state): the page must say so plainly and offer a restart, and the overdue list must stay readable (first 7 rows, then "show all").
2. **Dates near midnight and in US time zones:** due dates written by RPCs must read back as the same local day.
3. **Double clicks and two tabs:** at most one task per occurrence, one session per occurrence, one active plan.
4. **Finishing the MCAT task from the Daily OS:** the plan day must follow on the next load.
5. **A failed query:** the page shows partial/stale/error status, and the export refuses to present failed data as current.

Each one has a test in the task that owns the code (B3, C6, D1, E1).

---

### Task A1: Lint to zero errors

**Files:** `eslint.config.js`, `src/components/AuthLayout.tsx`, `src/components/WeeklyExecutionStats.tsx`, `src/components/ui/sidebar.tsx`, `src/hooks/useCanonicalPromptContext.ts`, `api/lib/http.ts`, `db/seed.ts`, providers/components that mix component and non-component exports.

- [ ] Fix the 3 `set-state-in-effect` errors by deriving state instead of syncing it in effects; the `purity` error with a lazy `useState` initializer; the 2 `any`s with real types; the unused var.
- [ ] For `react-refresh/only-export-components`: turn the rule off for vendored `src/components/ui/**`; elsewhere move helpers/hooks into sibling files or allow the specific hook names.
- [ ] Verify `npm run lint` exits 0, then `npm test` and `npm run typecheck`. Commit.

### Task B1: PGlite SQL test harness

**Files:** Create `src/lib/mcat/sql/test-db.ts`.

**Interfaces — Produces:** `createMcatTestDb(): Promise<McatTestDb>` where `McatTestDb = { db: PGlite; asUser(userId: string | null): Promise<void>; asAdmin(): Promise<void>; createUser(): Promise<string> }`. Bootstraps roles (`anon`, `authenticated`, `service_role`), an `auth` schema (`auth.users`, `auth.uid()` reading `request.jwt.claim.sub`), loads the pgcrypto contrib, then applies, in order, every repo migration the MCAT tables depend on plus the two new ones.

- [ ] Test `harness boots and auth.uid() follows asUser` in `src/lib/mcat/sql/schema.test.ts`. Commit with B2.

### Task B2: Schema migration

**Files:** Create `supabase/migrations/20261129100000_mcat_control_center_schema.sql`; test `src/lib/mcat/sql/schema.test.ts`.

Contents (spec §4.1–§4.3, §15.2–§15.3): the four tables with RLS, own-row policies, grants, CHECKs, indexes, and the `mcat_sessions (occurrence_id)` partial unique index; `universal_tasks.mcat_occurrence_id` + `universal_tasks_user_mcat_occurrence_idx`; `mcat_foundation_states.stage`; `mcat_plan_occurrences.logging_dismissed_at`; narrow `universal_tasks_user_source_template_day_idx` to `source = 'mcat_phase_0_seed'`. All idempotent.

- [ ] Tests: `applies twice without error`; `RLS hides another user's rows`; `rejects questions_correct > questions_attempted`; `legacy template-day index only covers mcat_phase_0_seed`.
- [ ] Run `npx vitest run src/lib/mcat/sql`. Commit.

### Task B3: RPC migration

**Files:** Create `supabase/migrations/20261129100100_mcat_control_center_rpcs.sql`; test `src/lib/mcat/sql/rpc.test.ts`.

**Interfaces — Produces (SQL):**
- `mcat_seed_phase0(p_template_key text, p_phase_name text, p_seed_start_date date, p_seed_end_date date, p_total_planned_minutes int, p_occurrences jsonb) → jsonb {plan_instance_id, seed_start_date, occurrence_count}`
- `mcat_restart_plan(same args) → jsonb` (spec §15.1)
- `mcat_start_occurrence(p_occurrence_id uuid, p_task jsonb) → jsonb {occurrence_id, task_id}` — resolution: linked task → task by `mcat_occurrence_id` → adopt legacy `mcat_phase_0_seed` task for the same template day → insert (explicit columns, `on conflict (user_id, mcat_occurrence_id)`)
- `mcat_mark_done(p_occurrence_id uuid, p_completed_at timestamptz default null) → jsonb {occurrence_id, task_id}`
- `mcat_log_session(p_session jsonb, p_topic jsonb) → jsonb {session_id}`
- `mcat_log_error(p_error jsonb, p_topic jsonb) → jsonb {error_id}`
- `mcat_skip_occurrence(p_occurrence_id uuid, p_reason text) → void`
- `mcat_move_occurrence(p_occurrence_id uuid, p_new_date date, p_due_at timestamptz) → void` (in-progress → `planned`; a `today` task → `scheduled`)

- [ ] Tests (one `describe` per RPC): seed twice → one active instance, 70 rows; start twice → one task; starting another day demotes the first to `available`; start a skipped day raises; mark done with a stale `linked_task_id` completes the task found by `mcat_occurrence_id`; mark done twice keeps the first `completed_at`; log session twice for one day raises and writes nothing; log session against another user's day raises; log error bumps the topic; skip archives the task and a completed day can't be skipped; move sets `planned`, `moved_from_date`, and the task's `due_at`; restart archives the old plan and its open tasks, and day 1 of the new plan materializes even though old day 1 had a task; every RPC raises `Not authenticated` as anon.
- [ ] Run the SQL suite. Commit.

### Task C1: Move the legacy modules into `src/lib/mcat/`

**Files:** `git mv` `mcat-phase-0-template(.test).ts` → `src/lib/mcat/phase-0-template(.test).ts`, `mcat-foundation.ts` → `src/lib/mcat/foundation.ts`, `mcat-plan-occurrences(.test).ts` → `src/lib/mcat/plan(.test).ts`; repoint every importer (legacy page included — it keeps compiling until D4).

- [ ] In `plan.ts`: replace the four UTC "today" defaults with `toDateKey()`; `moveMcatPlanOccurrenceQueue` keeps the day `planned` (spec §14.1). Test: `moveMcatPlanOccurrenceQueue keeps the occurrence actionable on the new date`.
- [ ] In `foundation.ts`: `McatSession.confidenceBefore/After: number | null`, `occurrenceId?: string | null`; `McatErrorLog.createdAt?: string | null`. Keep the localStorage API until D4.
- [ ] Verify all three gates. Commit.

### Task C2: Types, topic map, progress rules

**Files:** Create `src/lib/mcat/types.ts`, `topic-map.ts`, `progress.ts` (+ tests).

**Interfaces — Produces:**
- `types.ts`: `McatPlanInstance`, `McatControlCenterStatus`, `McatPlanState` (adds `isStale: boolean`), `McatTodayCommandState` (spec §15.7), `McatTodayCommand`, `McatWeeklyProgress`, `McatTodaySlice`, `McatMetrics`, `McatControlCenterSnapshot` (incl. `topics/sessions/errors/carsEntries/occurrences`), `McatSnapshotInput`.
- `topic-map.ts`: `MCAT_TEMPLATE_TOPIC_MAP: Record<string, string | null>`; `topicIdForOccurrence(occurrence: Pick<McatPlanOccurrence, "topic">, topics: McatTopic[]): string | null`.
- `progress.ts`: `applySessionToTopic(topic, session: { questionsAttempted; questionsCorrect; flashcardsMade; confidenceAfter: number | null; nextStatus }, today): McatTopic`; `applyErrorToTopic(topic): McatTopic`; `nextStatusAfterSession(input): McatTopicStatus`; `topicToProgressRow(topic): McatTopicProgressRow` (the 14 mutable fields + `topic_id`).

- [ ] Tests: every template topic string is a key in the map; every mapped id exists in `getSeedMcatTopics()`; `buffers` → `chemical-processes-buffers`; unmapped topics return `null`; session/error rules match the legacy page formulas (weakness ±, urgency, flashcards, status).
- [ ] Commit.

### Task C3: Decomposition (pure + SQL generator + CLI)

**Files:** Create `src/lib/mcat/decompose.ts`, `decompose-sql.ts`, `scripts/mcat-decompose-foundation-state.ts` (+ tests; SQL test uses the B1 harness).

**Interfaces — Produces:** `decomposeFoundationState(state): DecomposedFoundationState`; `buildDecompositionSql(blobs: { user_id: string; state: unknown }[]): { sql: string; counts: DecompositionCounts[] }` — one `do $$` block per user guarded once on zero rows across all four tables, multi-row inserts, wrapped in `begin; … commit;`.

- [ ] Tests: default state → no rows; a topic differing only in `easeFactor` → one row; sessions/errors/CARS map with `occurrence_id = null`; **SQL run against PGlite inserts every row (2 sessions, 4 errors, N topics) and a second run inserts nothing**.
- [ ] Commit.

### Task C4: Repository and the Task model link

**Files:** Modify `src/lib/task-system.ts`, `src/lib/lifeee-persistence.ts` (add `mcat_occurrence_id`); create `src/lib/mcat/repository.ts` (+ test).

**Interfaces — Produces:** pure `mergeTopicRows`, `mapSessionRow`, `mapErrorRow`, `mapCarsRow`, `mapOccurrenceRow`; reads `fetchMcatTopics/Sessions/Errors/CarsEntries/FoundationMeta`, `fetchActiveMcatPlanInstance(userId, templateKey)`, `fetchMcatPlanOccurrences(userId, planInstanceId)`, `fetchMcatTasks(userId)`; RPC callers `rpcSeedPhase0`, `rpcRestartPlan`, `rpcStartOccurrence`, `rpcMarkDone(id, completedAt?)`, `rpcLogSession`, `rpcLogError`, `rpcSkipOccurrence`, `rpcMoveOccurrence(id, newDate, dueAt)`; single-table writes `setMcatErrorResolved`, `insertMcatCarsEntry`, `upsertMcatTopicProgress`, `dismissMcatOccurrenceLogging`, `saveMcatActiveSession`.

- [ ] Tests: merge overlays only mutable fields; unknown topic ids ignored; mappers keep `occurrence_id`, null confidence, `created_at`.
- [ ] Commit.

### Task C5: Seed payload and materialization payload

**Files:** Create `src/lib/mcat/seed.ts`, `materialize.ts` (+ tests).

**Interfaces — Produces:** `buildSeedPayload({ seedStartDate }): SeedPayload` (end date = last generated `planned_date`); `seedStartFor(planInstance | null, today): string` (resume keeps the instance's start); `buildOccurrenceTaskPayload(occurrence, today): Record<string, unknown>` (via `makeTask` + `taskToRow(userId, task, energy)`; `due_date` is local midnight of `max(planned_date, today)`); `localMidnightIso(dateKey): string`.

- [ ] Tests: 70 occurrences, end date = day 70's date across a DST boundary (seed 2026-10-01); resume uses the instance start; payload carries `mcat_occurrence_id`, template identity, `generated_from` mirror, and an overdue day's due date is today.
- [ ] Commit.

### Task C6: Snapshot and reconciliation

**Files:** Create `src/lib/mcat/snapshot.ts`, `reconcile.ts` (+ tests).

**Interfaces — Produces:** `getMcatControlCenterSnapshot(input: McatSnapshotInput): McatControlCenterSnapshot` (pure, total); `findOccurrencesToReconcile(occurrences, tasks): { occurrenceId: string; completedAt: string | null }[]`.

- [ ] Tests: unseeded; partial; 31 days behind → `daysBehind` 31 and `isStale`; completed-but-unlogged is in `needsLogging`, not overdue; dismissed days leave `needsLogging`; today's completed day → `completed_needs_logging`; all days done/skipped → `plan_complete`; rescheduled day not overdue; committed task matched by `mcat_occurrence_id`; local-week math; deterministic `weakTopics`/`recentErrors`; reconciliation picks open days whose task is `done` and ignores done/skipped days.
- [ ] Commit.

### Task C7: Status helper, timer mirror, prompt export

**Files:** Create `src/lib/mcat/control-center-status.ts`, `active-session-mirror.ts`, `prompt-export.ts` (+ tests).

**Interfaces — Produces:** `deriveMcatStatus(input): McatControlCenterStatus`; `readActiveSessionMirror(storage?: Storage | null)`, `writeActiveSessionMirror(session, storage?)` (storage injected so tests run in node); `buildMcatPromptBlock({ snapshot, status, failedQueries }): string | undefined`; `fillMcatWeeklyReviewPrompt(snapshot)`, `fillMcatTutorPrompt(snapshot)`.

- [ ] Tests: the six status cases; mirror round-trip with an in-memory storage and a corrupt value; export refuses on `error`, warns on `partial`/`stale`, includes plan day, behind count, needs-logging count.
- [ ] Commit.

### Task D1: Hooks

**Files:** Create `src/hooks/useMcatData.ts`, `src/hooks/useMcatControlCenter.ts`.

**Interfaces — Produces:** `useMcatData(options?: { refetchOnWindowFocus?: boolean; hasActiveSession?: boolean }): { status; snapshot; failedQueries; userId; queryKey; refetch }` — loader fetches critical data (instance, occurrences, topics) then non-critical (sessions, errors, CARS, tasks), runs reconciliation and re-reads occurrences when needed. `useMcatControlCenter()` adds the timer (mirror + Supabase) and the mutations: `seedPlan`, `restartPlan(startDate)`, `startOccurrence`, `markDone`, `skipOccurrence`, `moveOccurrence`, `logSession`, `addError`, `resolveError`, `addCarsEntry`, `reviewTopic`, `dismissLogging`, timer `start/pause/resume/stop/cancel`.

- [ ] Verify typecheck + lint. Commit.

### Task D2–D3: Components

**Files:** Create under `src/components/mcat/`: `primitives.tsx` (HeroStat, Metric, MiniMetric, NumberField, RangeField, status/priority styles), `PlanStateCard`, `TodayCommandCard`, `ActiveSessionCard`, `IdleStartCard`, `WeeklyProgressCard`, `OverduePanel`, `NeedsLoggingPanel`, `PlanScheduleCard`, `RoadmapCard`, `PracticeTab`, `TopicsTab`, `CarsTab`, `ReviewTab`, `LogSessionDialog`, `TopicDetailDialog`, `SkipOccurrenceDialog`, `MoveOccurrenceDialog`, `RestartPlanDialog`.

Port layout and fields from the legacy page (`git show pre:src/pages/McatFoundationPage.tsx`). Components take snapshot slices and callbacks only.

- [ ] Verify typecheck + lint after each group. Commit per group.

### Task D4: View, page, preview, legacy removal

**Files:** Create `src/components/mcat/McatControlCenterView.tsx`, `src/lib/mcat/fixtures.ts`, `src/pages/McatPreviewPage.tsx` (DEV only, route `/mcat/preview`); overwrite `src/pages/McatFoundationPage.tsx`; remove the foundation localStorage API and any now-dead imports.

- [ ] Verify all gates; `grep -rn localStorage src/lib/mcat src/hooks/useMcat* src/components/mcat` matches only the mirror. Commit.

### Task E1: AI export

**Files:** Modify `src/hooks/useCanonicalPromptContext.ts`, `src/components/mcat/ReviewTab.tsx`.

- [ ] The prompt hook calls `useMcatData({ refetchOnWindowFocus: false })` and `buildMcatPromptBlock`; ReviewTab copies the filled prompts. Verify gates. Commit.

### Task F1: Verification, runbook, docs

- [ ] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` all pass.
- [ ] Browser: `/mcat/preview` renders every state from fixtures (unseeded, stale, in progress, needs logging, complete) with no console errors; `/mcat` signed out shows the log-in message.
- [ ] Write `docs/superpowers/runbooks/mcat-control-center-rollout.md`: restore the project, apply the two migrations (rename files to the recorded versions), run `get_advisors`, run the decomposition, check counts, sign in and walk the success criteria, then step 6.
- [ ] Mark the step 1–5 plans superseded (one line at the top of each). Commit.
