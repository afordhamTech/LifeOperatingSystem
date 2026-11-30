> **Superseded (2026-11-29):** implemented by `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md` with the spec §15 revisions. Kept for history; do not execute.

# MCAT Step 2 — Data Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `src/lib/mcat/` — the unified MCAT data service: pure domain logic, the Supabase repository, the `getMcatControlCenterSnapshot` read model, the materialization payload builder, and the one-time Foundation OS decomposition — then run the decomposition.

**Architecture:** Pure logic (`foundation`, `phase-0-template`, `plan`, `snapshot`, `materialize`, `decompose`) is unit-tested with vitest. `repository.ts` is the only file that touches Supabase for MCAT — table reads plus the six RPCs from Step 1. The repository owns Supabase I/O, the snapshot owns read derivation, the materializer owns task-payload shape; no later UI or prompt layer invents its own MCAT truth. The existing `mcat-foundation.ts`, `mcat-phase-0-template.ts`, `mcat-plan-occurrences.ts` and their tests move into `src/lib/mcat/`; the Foundation OS localStorage API is removed (spec §5).

**Tech Stack:** TypeScript, vitest, `@supabase/supabase-js`, `tsx` (for the decomposition script).

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 2 (and §4.5, §5, §6, §7, §8, §14).

**Depends on:** Step 1 (`docs/superpowers/plans/2026-05-22-mcat-step-1-schema.md`) — the four tables, the `universal_tasks.mcat_occurrence_id` column, and the six RPCs must already exist.

---

## Conventions for this plan

- Standard TDD per task: write the failing test → run it (expect fail) → implement → run it (expect pass) → commit. "Move" tasks (relocating an existing file) verify with `npm run typecheck` instead.
- Test files sit next to their module: `src/lib/mcat/snapshot.test.ts` etc. Run one file with `npx vitest run <path>`.
- Imports use the `@/` alias.
- The repository never imports React. The hook/components (Step 3) consume it.
- **"today" is always `toDateKey()` from `@/lib/date-helpers`** — never `new Date().toISOString().slice(0,10)`. No MCAT date math may pass through UTC midnight (spec §14.3).
- **Task ordering is build-safe:** the three legacy modules move (Tasks 4–6) before `types.ts` is created (Task 8), because `types.ts` imports from them. Every task leaves `npm run typecheck` green.
- **Why the legacy page is replaced first (Task 2):** the 3233-line `McatFoundationPage.tsx` depends on the Foundation OS localStorage API (`loadMcatFoundationState` etc.). Task 5 removes that API, which would break the page's typecheck. Task 2 swaps the page for a compiling placeholder so the refactor stays green; Step 3 of the rebuild builds the real page. Between Step 2 and Step 3 the `/mcat` route shows the placeholder — expected for an in-progress rebuild.

---

## Task 1: Preflight — verify Step 1 schema is deployed

- [ ] **Step 1: Verify the Step 1 tables, columns, and RPCs exist**

Use the `execute_sql` MCP tool. Each returned row is a **missing** dependency — expected result is **zero rows**:

```sql
select 'missing table: ' || v.t as issue
from (values ('mcat_topics'),('mcat_sessions'),('mcat_errors'),('mcat_cars_entries')) v(t)
where not exists (
  select 1 from information_schema.tables
  where table_schema='public' and table_name=v.t
)
union all
select 'missing column: universal_tasks.mcat_occurrence_id'
where not exists (
  select 1 from information_schema.columns
  where table_schema='public' and table_name='universal_tasks'
    and column_name='mcat_occurrence_id'
)
union all
select 'missing function: ' || v.f
from (values ('mcat_seed_phase0'),('mcat_start_occurrence'),('mcat_mark_done'),
             ('mcat_log_session'),('mcat_skip_occurrence'),('mcat_move_occurrence')) v(f)
where not exists (select 1 from pg_proc where proname = v.f)
union all
-- Every field buildOccurrenceTaskRow writes must be a real universal_tasks column.
select 'missing universal_tasks column: ' || v.c
from (values
  ('mcat_occurrence_id'),('template_key'),('template_day_index'),
  ('template_week_index'),('template_phase'),('generated_from'),('task_type'),
  ('estimated_minutes'),('priority'),('consequence_level'),('daily_role'),
  ('source'),('status'),('due_date'),('created_at'),('updated_at')
) v(c)
where not exists (
  select 1 from information_schema.columns
  where table_schema='public' and table_name='universal_tasks' and column_name=v.c
);
```

Expected: **0 rows**. Every field the materializer (Task 12) writes is a real column — if any row returns, Step 1 is incomplete; stop and finish it. (No materializer field is metadata-only, so `buildOccurrenceTaskRow` never produces a row shape Supabase cannot store; the JSON-only data lives inside the real `generated_from` column.)

- [ ] **Step 2: Confirm the TypeScript baseline is green**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm test` — expected: the existing suite passes.

This task writes no files and produces no commit.

---

## Task 2: Replace the legacy MCAT page with a placeholder

The legacy page is fully replaced in Step 3. Swap it now so the Task 3–14 refactor does not break the build (see Conventions).

**Files:**
- Overwrite: `src/pages/McatFoundationPage.tsx`

- [ ] **Step 1: Replace the file contents**

Overwrite `src/pages/McatFoundationPage.tsx` entirely with:

```tsx
// Placeholder during the MCAT Study Control Center rebuild (spec §12).
// The full page is built in Step 3 of the rebuild.
export default function McatFoundationPage() {
  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <h1 className="text-lg font-semibold text-foreground">MCAT</h1>
      <p className="text-sm text-muted-foreground">
        The MCAT control center is being rebuilt. Full functionality returns
        shortly.
      </p>
    </div>
  );
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0 — the placeholder imports nothing from the modules about to move.

Run: `npm run lint`
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/pages/McatFoundationPage.tsx
git commit -m "refactor(mcat): replace legacy page with rebuild placeholder"
```

---

## Task 3: Add `mcat_occurrence_id` to the Task model

The durable occurrence→task link is the DB column `universal_tasks.mcat_occurrence_id` (spec §7). The `Task` model must preserve it as a first-class field so the snapshot can match a task to its occurrence without depending on `generated_from` (spec §8 derivation; amendment).

**Files:**
- Modify: `src/lib/task-system.ts`
- Modify: `src/lib/lifeee-persistence.ts`

- [ ] **Step 1: Add the field to the `Task` type**

In `src/lib/task-system.ts`, in the `Task` type, add after `routine_occurrence_index?: number | null;`:

```typescript
  mcat_occurrence_id?: string | null;
```

- [ ] **Step 2: Normalize it**

In `src/lib/task-system.ts`, in `normalizeTask`, add after the `routine_occurrence_index:` line in the constructed `task` object:

```typescript
    mcat_occurrence_id: raw.mcat_occurrence_id ?? null,
```

- [ ] **Step 3: Add it to the row type and both mappers**

In `src/lib/lifeee-persistence.ts`:

In `UniversalTaskRow`, add after `routine_occurrence_index?: number | null;`:
```typescript
  mcat_occurrence_id?: string | null;
```

In `taskToRow`, add after the `routine_occurrence_index:` line:
```typescript
    mcat_occurrence_id: task.mcat_occurrence_id ?? null,
```

In `rowToTask`, add inside the `normalizeTask({ ... })` call after `routine_occurrence_index:`:
```typescript
    mcat_occurrence_id: row.mcat_occurrence_id ?? null,
```

- [ ] **Step 4: Verify**

Run: `npm run typecheck`
Expected: exits 0.

Run: `npm test`
Expected: existing suite passes (additive field, no behavior change).

- [ ] **Step 5: Commit**

```bash
git add src/lib/task-system.ts src/lib/lifeee-persistence.ts
git commit -m "feat(mcat): preserve mcat_occurrence_id on the Task model"
```

---

## Task 4: Move the Phase 0 template into `src/lib/mcat/`

`src/lib/mcat-phase-0-template.ts` is pure and unchanged. Relocate it.

**Files:**
- Move: `src/lib/mcat-phase-0-template.ts` → `src/lib/mcat/phase-0-template.ts`
- Move: `src/lib/mcat-phase-0-template.test.ts` → `src/lib/mcat/phase-0-template.test.ts`

- [ ] **Step 1: Move both files with git**

```bash
git mv src/lib/mcat-phase-0-template.ts src/lib/mcat/phase-0-template.ts
git mv src/lib/mcat-phase-0-template.test.ts src/lib/mcat/phase-0-template.test.ts
```

- [ ] **Step 2: Update import paths**

In `src/lib/mcat/phase-0-template.test.ts`, change the relative import `from "./mcat-phase-0-template"` to `from "./phase-0-template"`.

Find every other importer and update it:
Run: `grep -rln "mcat-phase-0-template" src --include="*.ts" --include="*.tsx"`
For each result, replace `@/lib/mcat-phase-0-template` with `@/lib/mcat/phase-0-template`.

- [ ] **Step 3: Verify**

Run: `npx vitest run src/lib/mcat/phase-0-template.test.ts`
Expected: PASS.
Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move phase-0 template into lib/mcat"
```

---

## Task 5: Move Foundation logic into `src/lib/mcat/foundation.ts`

Moves `mcat-foundation.ts`, removes the localStorage API (spec §5), and applies three domain-type extensions the data service needs (amendments 4, 8, 11).

**Files:**
- Move: `src/lib/mcat-foundation.ts` → `src/lib/mcat/foundation.ts`
- Modify: `src/lib/mcat/foundation.ts`
- Modify: `src/hooks/useCanonicalPromptContext.ts`

- [ ] **Step 1: Move the file**

```bash
git mv src/lib/mcat-foundation.ts src/lib/mcat/foundation.ts
```

- [ ] **Step 2: Remove the localStorage persistence functions**

In `src/lib/mcat/foundation.ts`, delete entirely: `STORAGE_KEY`, `ACTIVE_SESSION_KEY`, `loadActiveSession`, `saveActiveSession`, `loadMcatFoundationState`, `saveMcatFoundationState`. Keep everything else — constants, all types, and all pure functions (`getSeedMcatTopics`, `createDefaultMcatFoundationState`, `normalizeMcatFoundationState`, `normalizeActiveMcatSession`, `activeSessionElapsedMs`, `applyMcatSrsReview`, `getMcatSummary`, `scoreMcatTopic`, `getFoundationProgress`, `getStudyStreak`, the series functions, etc.).

- [ ] **Step 3: Extend `McatSession` — nullable confidence + occurrence link**

In `src/lib/mcat/foundation.ts`, in the `McatSession` type:
- change `confidenceBefore: number;` to `confidenceBefore: number | null;`
- change `confidenceAfter: number;` to `confidenceAfter: number | null;`
- add `occurrenceId?: string | null;`

(Amendment 8: a null DB confidence must not be coerced to `0` — `0` is not a valid 1–10 confidence. Amendment 4: the snapshot needs the session→occurrence link for `needsLogging`.)

- [ ] **Step 4: Extend `McatErrorLog` — created_at**

In the `McatErrorLog` type, add `createdAt?: string | null;` (amendment 11 — `recentErrors` ranks by `created_at`, spec §14.6).

- [ ] **Step 5: Repoint importers and stub the prompt hook**

Run: `grep -rln "lib/mcat-foundation" src --include="*.ts" --include="*.tsx"`
For each result, replace `@/lib/mcat-foundation` with `@/lib/mcat/foundation`.

`src/hooks/useCanonicalPromptContext.ts` imports `getMcatDailyNextMove` and `loadMcatFoundationState`. `loadMcatFoundationState` no longer exists. Step 5 of the rebuild rewrites this hook properly; to keep this task's gate green, edit `useCanonicalPromptContext.ts` now: remove the `getMcatDailyNextMove` / `loadMcatFoundationState` imports, and replace the entire `// ── MCAT ──` block (the `try { ... } catch { ... }` that assigns `mcatSummary`) with:
```typescript
      // MCAT export is rebuilt in Step 5 of the MCAT rebuild.
      const mcatSummary: string | undefined = undefined;
```

- [ ] **Step 6: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm test` — expected: existing suite passes.

If the confidence type change surfaces a type error, it will be inside `foundation.ts` itself or its tests (the legacy page is already a placeholder). Fix it at the exact site: a value read as a plain `number` becomes `number | null` — guard with `?? null` for storage or a `!= null` check before arithmetic. `getMcatSummary` and the series functions do not read `confidenceBefore`/`confidenceAfter`, so no change is expected there.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move foundation into lib/mcat, drop localStorage, extend session/error types"
```

---

## Task 6: Move the plan queue into `src/lib/mcat/plan.ts`

Moves `mcat-plan-occurrences.ts`; the reschedule function keeps the occurrence actionable (`status: "planned"`, spec §14.1).

**Files:**
- Move: `src/lib/mcat-plan-occurrences.ts` → `src/lib/mcat/plan.ts`
- Modify: `src/lib/mcat/plan.ts`

- [ ] **Step 1: Move the file**

```bash
git mv src/lib/mcat-plan-occurrences.ts src/lib/mcat/plan.ts
```

- [ ] **Step 2: Update the internal import**

In `src/lib/mcat/plan.ts`, change `from "@/lib/mcat-phase-0-template"` to `from "@/lib/mcat/phase-0-template"`.

- [ ] **Step 3: Change `moveMcatPlanOccurrenceQueue` to keep the occurrence actionable**

In `moveMcatPlanOccurrenceQueue`, replace the `movedOccurrence` constant so the status returns to `"planned"`:

```typescript
  const movedOccurrence: McatPlanOccurrence = {
    ...normalizeMcatPlanOccurrence(occurrence),
    status: "planned",
    moved_from_date: occurrence.moved_from_date ?? occurrence.planned_date,
    planned_date: input.plannedDate,
  };
```

- [ ] **Step 4: Repoint importers**

Run: `grep -rln "mcat-plan-occurrences" src --include="*.ts" --include="*.tsx"`
For each result, replace `@/lib/mcat-plan-occurrences` with `@/lib/mcat/plan`. Known importer: `src/lib/lifeee-persistence.ts`.

- [ ] **Step 5: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move plan queue into lib/mcat, keep rescheduled occurrences actionable"
```

---

## Task 7: Move and fix the existing MCAT tests

**Files:**
- Move: `src/lib/mcat-plan-occurrences.test.ts` → `src/lib/mcat/plan.test.ts`
- Move (if present): a `src/lib/mcat-foundation*.test.ts` → `src/lib/mcat/foundation.test.ts`

- [ ] **Step 1: Find and move the test files**

Run: `ls src/lib/mcat-*.test.ts 2>/dev/null`
```bash
git mv src/lib/mcat-plan-occurrences.test.ts src/lib/mcat/plan.test.ts
```
(Repeat `git mv` for a foundation test file if one exists → `src/lib/mcat/foundation.test.ts`.)

- [ ] **Step 2: Update import paths inside the moved tests**

In `src/lib/mcat/plan.test.ts`, change the module-under-test import to `from "./plan"` and any `from "./mcat-phase-0-template"` to `from "./phase-0-template"`.

- [ ] **Step 3: Update the move-occurrence assertion**

In `src/lib/mcat/plan.test.ts`, any assertion expecting `status === "moved"` after `moveMcatPlanOccurrenceQueue` must expect `"planned"`. If no such test exists, add:

```typescript
test("moveMcatPlanOccurrenceQueue keeps the occurrence actionable on the new date", () => {
  const occurrences = generateMcatPhase0PlanOccurrences("2026-06-01", {
    today: "2026-06-01",
    planInstanceId: "plan-1",
  });
  const target = occurrences[0];
  const result = moveMcatPlanOccurrenceQueue({
    occurrences,
    occurrenceId: target.id,
    plannedDate: "2026-06-15",
  });
  expect(result.occurrence.status).toBe("planned");
  expect(result.occurrence.planned_date).toBe("2026-06-15");
  expect(result.occurrence.moved_from_date).toBe(target.planned_date);
});
```

- [ ] **Step 4: Verify**

Run: `npm test`
Expected: all moved MCAT tests pass.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test(mcat): move MCAT tests into lib/mcat, assert reschedule keeps planned status"
```

---

## Task 8: Create `src/lib/mcat/types.ts`

Owns the shared `McatPlanInstance` type (so `repository.ts` and `types.ts` have no circular dependency, amendment 1), the snapshot types, and `McatTodayCommand` (amendment 6). Created **after** the module moves so every import resolves (Fix B).

**Files:**
- Create: `src/lib/mcat/types.ts`

- [ ] **Step 1: Write the types module**

Create `src/lib/mcat/types.ts`:

```typescript
import type { McatTopic, McatSession, McatErrorLog, CarsEntry } from "@/lib/mcat/foundation";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { Task } from "@/lib/task-system";

// Shared schema/domain type — defined here so repository.ts and types.ts do
// not form an import cycle (amendment 1).
export type McatPlanInstance = {
  id: string;
  user_id: string;
  template_key: string;
  phase_name: string;
  seed_start_date: string;
  seed_end_date: string;
  total_planned_minutes: number;
  status: string;
  created_at: string;
  updated_at: string;
};

export type McatControlCenterStatus =
  | "unauthenticated"
  | "loading"
  | "ready"
  | "partial"
  | "stale"
  | "error";

export type McatPlanState = {
  seeded: boolean;
  status: "not_started" | "partial" | "active" | "complete";
  dayIndex: number | null;
  weekIndex: number | null;
  totalDays: number;
  daysCompleted: number;
  daysSkipped: number;
  daysRemaining: number;
  daysBehind: number;
  currentWeekTargetMinutes: number | null;
  seedStartDate: string | null;
  seedEndDate: string | null;
  statusLabel: string;
  explanation: string;
};

export type McatTodayCommandState =
  | "unseeded"
  | "ready"
  | "overdue"
  | "in_progress"
  | "completed_needs_logging"
  | "completed_logged";

export type McatTodayCommand = {
  label: string;
  description: string;
  primaryAction: string;
  estimatedMinutes: number | null;
  topic: string | null;
  learningType: string | null;
  state: McatTodayCommandState;
};

export type McatWeeklyProgress = {
  weekIndex: number | null;
  daysScheduled: number;
  daysCompleted: number;
  daysSkipped: number;
  minutesDone: number;
  minutesTarget: number;
  adherencePct: number;
  accuracyThisWeek: number;
  sessionsThisWeek: number;
  questionsThisWeek: number;
};

export type McatTodaySlice = {
  occurrence: McatPlanOccurrence | null;
  committedTask: Task | null;
  command: McatTodayCommand;
  hasActiveSession: boolean;
  hasLoggedToday: boolean;
};

export type McatMetrics = {
  foundationProgressPct: number;
  overallAccuracy: number;
  streak: number;
  flashcardsDue: number;
  totalMinutes: number;
};

export type McatControlCenterSnapshot = {
  planState: McatPlanState;
  today: McatTodaySlice;
  weeklyProgress: McatWeeklyProgress;
  overdue: McatPlanOccurrence[];
  needsLogging: McatPlanOccurrence[];
  metrics: McatMetrics;
  weakTopics: McatTopic[];
  recentErrors: McatErrorLog[];
  // Full collections, exposed so page components never reach past the
  // snapshot (Fix D). The page consumes only McatControlCenterSnapshot.
  topics: McatTopic[];
  sessions: McatSession[];
  errors: McatErrorLog[];
  carsEntries: CarsEntry[];
};

// Everything the repository fetches, passed to getMcatControlCenterSnapshot.
export type McatSnapshotInput = {
  today: string;
  topics: McatTopic[];
  sessions: McatSession[];
  errors: McatErrorLog[];
  carsEntries: CarsEntry[];
  planInstance: McatPlanInstance | null;
  occurrences: McatPlanOccurrence[];
  tasks: Task[];
  hasActiveSession: boolean;
};
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0 — `foundation`, `phase-0-template`, and `plan` already exist (Tasks 4–6), so every import in `types.ts` resolves.

- [ ] **Step 3: Commit**

```bash
git add src/lib/mcat/types.ts
git commit -m "feat(mcat): add data-service shared and snapshot types"
```

---

## Task 9: Create `src/lib/mcat/decompose.ts`

A pure transform: `mcat_foundation_states.state` blob → rows for the four normalized tables (spec §4.5). A topic emits a row when **any** mutable field differs from its code-seed default (amendment 7).

**Files:**
- Create: `src/lib/mcat/decompose.ts`
- Test: `src/lib/mcat/decompose.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/decompose.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { decomposeFoundationState } from "./decompose";
import { createDefaultMcatFoundationState } from "./foundation";

describe("decomposeFoundationState", () => {
  test("a default (untouched) state yields no rows", () => {
    const result = decomposeFoundationState(createDefaultMcatFoundationState());
    expect(result.topics).toEqual([]);
    expect(result.sessions).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.carsEntries).toEqual([]);
  });

  test("a topic differing in ANY mutable field becomes a row", () => {
    const state = createDefaultMcatFoundationState();
    // change only ease_factor — a field a naive check would miss
    state.topics[0] = { ...state.topics[0], easeFactor: 2.1 };
    const result = decomposeFoundationState(state);
    expect(result.topics).toHaveLength(1);
    expect(result.topics[0].topic_id).toBe(state.topics[0].id);
    expect(result.topics[0].ease_factor).toBe(2.1);
  });

  test("question-count progress becomes a row", () => {
    const state = createDefaultMcatFoundationState();
    state.topics[1] = {
      ...state.topics[1],
      status: "Reviewed",
      questionsAttempted: 8,
      questionsCorrect: 6,
    };
    const result = decomposeFoundationState(state);
    expect(result.topics.map((t) => t.topic_id)).toContain(state.topics[1].id);
  });

  test("sessions, errors, and CARS entries all decompose", () => {
    const state = createDefaultMcatFoundationState();
    state.sessions = [{
      id: "s1", date: "2026-05-01", topicId: state.topics[0].id, minutes: 35,
      questionsAttempted: 10, questionsCorrect: 7, confidenceBefore: 3,
      confidenceAfter: 6, mistakeTypes: ["Concept gap"], notes: "ok", flashcardsMade: 5,
    }];
    state.errors = [{
      id: "e1", date: "2026-05-01", topicId: state.topics[0].id,
      type: "Concept gap", note: "n", resolved: false,
    }];
    state.carsEntries = [{
      id: "c1", date: "2026-05-01", passages: 1, questionsAttempted: 6,
      questionsCorrect: 4, errorTypes: ["Tone miss"], minutes: 12,
    }];
    const result = decomposeFoundationState(state);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].occurrence_id).toBeNull();
    expect(result.sessions[0].minutes).toBe(35);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].resolved).toBe(false);
    expect(result.carsEntries).toHaveLength(1);
    expect(result.carsEntries[0].passages).toBe(1);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/decompose.test.ts`
Expected: FAIL — `Cannot find module './decompose'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/decompose.ts`:

```typescript
import {
  getSeedMcatTopics,
  type McatFoundationState,
  type McatTopic,
} from "@/lib/mcat/foundation";

export type DecomposedTopicRow = {
  topic_id: string;
  status: string;
  weakness: number;
  retest_urgency: number;
  questions_attempted: number;
  questions_correct: number;
  explanation_confidence: number;
  retest_success: number;
  flashcards_due: number;
  last_reviewed: string | null;
  last_retested: string | null;
  next_review_date: string | null;
  interval_days: number;
  ease_factor: number;
  last_reviewed_at: string | null;
};

export type DecomposedSessionRow = {
  occurrence_id: string | null;
  date: string;
  topic_id: string;
  minutes: number;
  questions_attempted: number;
  questions_correct: number;
  confidence_before: number | null;
  confidence_after: number | null;
  mistake_types: string[];
  notes: string | null;
  flashcards_made: number;
};

export type DecomposedErrorRow = {
  date: string;
  topic_id: string;
  type: string;
  note: string | null;
  resolved: boolean;
};

export type DecomposedCarsRow = {
  date: string;
  passages: number;
  questions_attempted: number;
  questions_correct: number;
  error_types: string[];
  minutes: number;
};

export type DecomposedFoundationState = {
  topics: DecomposedTopicRow[];
  sessions: DecomposedSessionRow[];
  errors: DecomposedErrorRow[];
  carsEntries: DecomposedCarsRow[];
};

// The 14 mutable topic fields (spec §6 / §1 lock item 7).
const MUTABLE_TOPIC_KEYS: (keyof McatTopic)[] = [
  "status", "weakness", "retestUrgency", "questionsAttempted", "questionsCorrect",
  "explanationConfidence", "retestSuccess", "flashcardsDue", "lastReviewed",
  "lastRetested", "nextReviewDate", "intervalDays", "easeFactor", "lastReviewedAt",
];

// A topic is migrated when ANY mutable field differs from its code-seed
// default — compared against the seed, not a hardcoded subset (amendment 7).
function topicDiffersFromSeed(topic: McatTopic, seed: McatTopic): boolean {
  return MUTABLE_TOPIC_KEYS.some((key) => topic[key] !== seed[key]);
}

function topicToRow(topic: McatTopic): DecomposedTopicRow {
  return {
    topic_id: topic.id,
    status: topic.status,
    weakness: topic.weakness,
    retest_urgency: topic.retestUrgency,
    questions_attempted: topic.questionsAttempted,
    questions_correct: topic.questionsCorrect,
    explanation_confidence: topic.explanationConfidence,
    retest_success: topic.retestSuccess,
    flashcards_due: topic.flashcardsDue,
    last_reviewed: topic.lastReviewed,
    last_retested: topic.lastRetested,
    next_review_date: topic.nextReviewDate,
    interval_days: topic.intervalDays,
    ease_factor: topic.easeFactor,
    last_reviewed_at: topic.lastReviewedAt,
  };
}

export function decomposeFoundationState(
  state: McatFoundationState,
): DecomposedFoundationState {
  const seedById = new Map(getSeedMcatTopics().map((t) => [t.id, t]));
  return {
    // A blob topic with no matching seed cannot be rendered (catalog is
    // code-owned, spec §6) and is skipped — the live data has no such topics.
    topics: state.topics
      .filter((topic) => {
        const seed = seedById.get(topic.id);
        return seed ? topicDiffersFromSeed(topic, seed) : false;
      })
      .map(topicToRow),
    sessions: state.sessions.map((s) => ({
      occurrence_id: s.occurrenceId ?? null,
      date: s.date,
      topic_id: s.topicId,
      minutes: s.minutes,
      questions_attempted: s.questionsAttempted,
      questions_correct: s.questionsCorrect,
      confidence_before: s.confidenceBefore,
      confidence_after: s.confidenceAfter,
      mistake_types: s.mistakeTypes,
      notes: s.notes,
      flashcards_made: s.flashcardsMade,
    })),
    errors: state.errors.map((e) => ({
      date: e.date,
      topic_id: e.topicId,
      type: e.type,
      note: e.note,
      resolved: e.resolved,
    })),
    carsEntries: state.carsEntries.map((c) => ({
      date: c.date,
      passages: c.passages,
      questions_attempted: c.questionsAttempted,
      questions_correct: c.questionsCorrect,
      error_types: c.errorTypes,
      minutes: c.minutes,
    })),
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/decompose.test.ts`
Expected: PASS — all four tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/decompose.ts src/lib/mcat/decompose.test.ts
git commit -m "feat(mcat): add decomposeFoundationState transform"
```

---

## Task 10: Create `src/lib/mcat/repository.ts` — reads, mappers, and merge

The repository owns all MCAT Supabase I/O. Row→domain mappers are **named exported pure functions** so they can be unit-tested directly (amendment 13). MCAT tasks are fetched by the durable `mcat_occurrence_id` link, not by `source` (amendment 3).

**Files:**
- Create: `src/lib/mcat/repository.ts`
- Test: `src/lib/mcat/repository.test.ts`

- [ ] **Step 1: Write the failing tests for the pure mappers and merge**

Create `src/lib/mcat/repository.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import {
  mergeTopicRows,
  mapSessionRow,
  mapErrorRow,
  mapCarsRow,
} from "./repository";
import { getSeedMcatTopics } from "./foundation";

describe("mergeTopicRows (topic merge contract, spec §6)", () => {
  test("with no stored rows, every topic is the code default", () => {
    const merged = mergeTopicRows([]);
    const seed = getSeedMcatTopics();
    expect(merged).toHaveLength(seed.length);
    expect(merged[0]).toEqual(seed[0]);
  });

  test("a stored row overlays only the mutable fields", () => {
    const target = getSeedMcatTopics()[0];
    const merged = mergeTopicRows([
      {
        topic_id: target.id, status: "Reviewed", weakness: 9, retest_urgency: 7,
        questions_attempted: 12, questions_correct: 9, explanation_confidence: 6,
        retest_success: 5, flashcards_due: 3, last_reviewed: "2026-05-01",
        last_retested: "2026-05-02", next_review_date: "2026-05-09",
        interval_days: 7, ease_factor: 2.4, last_reviewed_at: "2026-05-01T12:00:00.000Z",
      },
    ]);
    const row = merged.find((t) => t.id === target.id)!;
    expect(row.status).toBe("Reviewed");
    expect(row.weakness).toBe(9);
    expect(row.questionsAttempted).toBe(12);
    expect(row.unit).toBe(target.unit);
    expect(row.title).toBe(target.title);
    expect(row.priorityLabel).toBe(target.priorityLabel);
    expect(row.yieldScore).toBe(target.yieldScore);
  });

  test("an unknown stored topic_id is ignored (catalog is code-owned)", () => {
    const merged = mergeTopicRows([{ topic_id: "no-such-topic", status: "Reviewed" }]);
    expect(merged.some((t) => t.id === "no-such-topic")).toBe(false);
  });
});

describe("row mappers", () => {
  test("mapSessionRow preserves occurrence_id and null confidence", () => {
    const s = mapSessionRow({
      id: "s1", date: "2026-05-01", topic_id: "t1", minutes: 35,
      questions_attempted: 10, questions_correct: 7, confidence_before: null,
      confidence_after: 6, mistake_types: ["Concept gap"], notes: "n",
      flashcards_made: 5, occurrence_id: "occ-9",
    });
    expect(s.occurrenceId).toBe("occ-9");
    expect(s.confidenceBefore).toBeNull();
    expect(s.confidenceAfter).toBe(6);
    expect(s.minutes).toBe(35);
  });

  test("mapErrorRow preserves created_at", () => {
    const e = mapErrorRow({
      id: "e1", date: "2026-05-01", topic_id: "t1", type: "Concept gap",
      note: "n", resolved: true, created_at: "2026-05-01T08:00:00Z",
    });
    expect(e.createdAt).toBe("2026-05-01T08:00:00Z");
    expect(e.resolved).toBe(true);
  });

  test("mapCarsRow maps arrays and counts", () => {
    const c = mapCarsRow({
      id: "c1", date: "2026-05-01", passages: 2, questions_attempted: 12,
      questions_correct: 9, error_types: ["Tone miss"], minutes: 24,
    });
    expect(c.passages).toBe(2);
    expect(c.errorTypes).toEqual(["Tone miss"]);
    expect(c.minutes).toBe(24);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/repository.test.ts`
Expected: FAIL — `Cannot find module './repository'`.

- [ ] **Step 3: Write the repository reads, mappers, and merge**

Create `src/lib/mcat/repository.ts`:

```typescript
import { supabase } from "@/lib/supabase-client";
import { rowToTask, type UniversalTaskRow } from "@/lib/lifeee-persistence";
import { type Task } from "@/lib/task-system";
import {
  getSeedMcatTopics,
  normalizeActiveMcatSession,
  type McatTopic,
  type McatSession,
  type McatErrorLog,
  type CarsEntry,
  type ActiveMcatSession,
} from "@/lib/mcat/foundation";
import {
  normalizeMcatPlanOccurrence,
  type McatPlanOccurrence,
  type McatPlanOccurrenceStatus,
} from "@/lib/mcat/plan";
import type { DecomposedTopicRow } from "@/lib/mcat/decompose";
import type { McatPlanInstance } from "@/lib/mcat/types";

function requireSupabase() {
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

type Row = Record<string, unknown>;

// ── Pure row→domain mappers (exported for direct unit testing) ───────────────

// Topic merge contract (spec §6): the static catalog lives in code; mcat_topics
// stores only mutable progress.
export function mergeTopicRows(rows: Partial<DecomposedTopicRow>[]): McatTopic[] {
  const byId = new Map(rows.map((r) => [r.topic_id, r]));
  return getSeedMcatTopics().map((seed) => {
    const row = byId.get(seed.id);
    if (!row) return seed;
    return {
      ...seed,
      status: (row.status as McatTopic["status"]) ?? seed.status,
      weakness: row.weakness ?? seed.weakness,
      retestUrgency: row.retest_urgency ?? seed.retestUrgency,
      questionsAttempted: row.questions_attempted ?? seed.questionsAttempted,
      questionsCorrect: row.questions_correct ?? seed.questionsCorrect,
      explanationConfidence: row.explanation_confidence ?? seed.explanationConfidence,
      retestSuccess: row.retest_success ?? seed.retestSuccess,
      flashcardsDue: row.flashcards_due ?? seed.flashcardsDue,
      lastReviewed: row.last_reviewed ?? seed.lastReviewed,
      lastRetested: row.last_retested ?? seed.lastRetested,
      nextReviewDate: row.next_review_date ?? seed.nextReviewDate,
      intervalDays: row.interval_days ?? seed.intervalDays,
      easeFactor: row.ease_factor ?? seed.easeFactor,
      lastReviewedAt: row.last_reviewed_at ?? seed.lastReviewedAt,
    };
  });
}

export function mapSessionRow(r: Row): McatSession {
  return {
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    minutes: Number(r.minutes ?? 0),
    questionsAttempted: Number(r.questions_attempted ?? 0),
    questionsCorrect: Number(r.questions_correct ?? 0),
    confidenceBefore: r.confidence_before == null ? null : Number(r.confidence_before),
    confidenceAfter: r.confidence_after == null ? null : Number(r.confidence_after),
    mistakeTypes: (r.mistake_types as McatSession["mistakeTypes"]) ?? [],
    notes: String(r.notes ?? ""),
    flashcardsMade: Number(r.flashcards_made ?? 0),
    occurrenceId: (r.occurrence_id as string | null) ?? null,
  };
}

export function mapErrorRow(r: Row): McatErrorLog {
  return {
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    type: r.type as McatErrorLog["type"],
    note: String(r.note ?? ""),
    resolved: Boolean(r.resolved),
    createdAt: (r.created_at as string | null) ?? null,
  };
}

export function mapCarsRow(r: Row): CarsEntry {
  return {
    id: String(r.id),
    date: String(r.date),
    passages: Number(r.passages ?? 0),
    questionsAttempted: Number(r.questions_attempted ?? 0),
    questionsCorrect: Number(r.questions_correct ?? 0),
    errorTypes: (r.error_types as CarsEntry["errorTypes"]) ?? [],
    minutes: Number(r.minutes ?? 0),
  };
}

export function mapOccurrenceRow(r: Row): McatPlanOccurrence {
  return normalizeMcatPlanOccurrence({
    id: String(r.id),
    user_id: String(r.user_id),
    plan_instance_id: (r.plan_instance_id as string | null) ?? null,
    template_key: String(r.template_key),
    template_day_index: Number(r.template_day_index),
    template_week_index: Number(r.template_week_index),
    planned_date: String(r.planned_date),
    learning_type: String(r.learning_type),
    topic: (r.topic as string | null) ?? null,
    title: String(r.title),
    description: (r.description as string | null) ?? null,
    estimated_minutes: Number(r.estimated_minutes ?? 0),
    status: r.status as McatPlanOccurrenceStatus,
    started_at: (r.started_at as string | null) ?? null,
    completed_at: (r.completed_at as string | null) ?? null,
    skipped_at: (r.skipped_at as string | null) ?? null,
    skipped_reason: (r.skipped_reason as string | null) ?? null,
    moved_from_date: (r.moved_from_date as string | null) ?? null,
    linked_task_id: (r.linked_task_id as string | null) ?? null,
    generated_from: (r.generated_from as Record<string, unknown>) ?? {},
  });
}

// ── Reads ────────────────────────────────────────────────────────────────────

export async function fetchMcatTopics(userId: string): Promise<McatTopic[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_topics").select("*").eq("user_id", userId);
  if (error) throw error;
  return mergeTopicRows((data ?? []) as DecomposedTopicRow[]);
}

export async function fetchMcatSessions(userId: string): Promise<McatSession[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_sessions").select("*").eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Row[]).map(mapSessionRow);
}

export async function fetchMcatErrors(userId: string): Promise<McatErrorLog[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_errors").select("*").eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Row[]).map(mapErrorRow);
}

export async function fetchMcatCarsEntries(userId: string): Promise<CarsEntry[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_cars_entries").select("*").eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Row[]).map(mapCarsRow);
}

export async function fetchMcatFoundationMeta(
  userId: string,
): Promise<{ activeSession: ActiveMcatSession | null; stage: string }> {
  const { data, error } = await requireSupabase()
    .from("mcat_foundation_states").select("active_session,stage")
    .eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return {
    activeSession: normalizeActiveMcatSession(data?.active_session ?? null),
    stage: String(data?.stage ?? "Foundation Builder"),
  };
}

export async function fetchActiveMcatPlanInstance(
  userId: string, templateKey: string,
): Promise<McatPlanInstance | null> {
  const { data, error } = await requireSupabase()
    .from("mcat_plan_instances").select("*")
    .eq("user_id", userId).eq("template_key", templateKey).eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  return (data as McatPlanInstance | null) ?? null;
}

export async function fetchMcatPlanOccurrences(
  userId: string, planInstanceId: string,
): Promise<McatPlanOccurrence[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_plan_occurrences").select("*")
    .eq("user_id", userId).eq("plan_instance_id", planInstanceId)
    .order("template_day_index", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Row[]).map(mapOccurrenceRow);
}

// MCAT tasks are identified by the durable mcat_occurrence_id link (spec §7),
// not by source — a linked task must not vanish if its source drifts.
export async function fetchMcatTasks(userId: string): Promise<Task[]> {
  const { data, error } = await requireSupabase()
    .from("universal_tasks").select("*")
    .eq("user_id", userId)
    .not("mcat_occurrence_id", "is", null);
  if (error) throw error;
  return ((data ?? []) as UniversalTaskRow[]).map(rowToTask);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/repository.test.ts`
Expected: PASS — all merge and mapper tests green.

- [ ] **Step 5: Verify the project typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/repository.ts src/lib/mcat/repository.test.ts
git commit -m "feat(mcat): add repository reads, row mappers, and topic merge"
```

---

## Task 11: Add RPC callers, single-table mutations, and the timer contract

**Files:**
- Modify: `src/lib/mcat/repository.ts`

- [ ] **Step 1: Append the mutation functions**

Append to `src/lib/mcat/repository.ts`:

```typescript
// ── RPC callers (atomic multi-table mutations, spec §14.2) ───────────────────

export async function rpcSeedPhase0(input: {
  templateKey: string;
  phaseName: string;
  seedStartDate: string;
  seedEndDate: string;
  totalPlannedMinutes: number;
  occurrences: Record<string, unknown>[];
}): Promise<{ plan_instance_id: string; occurrence_count: number }> {
  const { data, error } = await requireSupabase().rpc("mcat_seed_phase0", {
    p_template_key: input.templateKey,
    p_phase_name: input.phaseName,
    p_seed_start_date: input.seedStartDate,
    p_seed_end_date: input.seedEndDate,
    p_total_planned_minutes: input.totalPlannedMinutes,
    p_occurrences: input.occurrences,
  });
  if (error) throw error;
  return data as { plan_instance_id: string; occurrence_count: number };
}

export async function rpcStartOccurrence(
  occurrenceId: string,
  taskRow: Record<string, unknown>,
): Promise<{ occurrence_id: string; task_id: string }> {
  const { data, error } = await requireSupabase().rpc("mcat_start_occurrence", {
    p_occurrence_id: occurrenceId,
    p_task: taskRow,
  });
  if (error) throw error;
  return data as { occurrence_id: string; task_id: string };
}

export async function rpcMarkDone(
  occurrenceId: string,
): Promise<{ occurrence_id: string; task_id: string | null }> {
  const { data, error } = await requireSupabase().rpc("mcat_mark_done", {
    p_occurrence_id: occurrenceId,
  });
  if (error) throw error;
  return data as { occurrence_id: string; task_id: string | null };
}

export async function rpcLogSession(
  sessionRow: Record<string, unknown>,
  topicRow: Record<string, unknown>,
): Promise<{ session_id: string }> {
  const { data, error } = await requireSupabase().rpc("mcat_log_session", {
    p_session: sessionRow,
    p_topic: topicRow,
  });
  if (error) throw error;
  return data as { session_id: string };
}

export async function rpcSkipOccurrence(
  occurrenceId: string, reason: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("mcat_skip_occurrence", {
    p_occurrence_id: occurrenceId, p_reason: reason,
  });
  if (error) throw error;
}

export async function rpcMoveOccurrence(
  occurrenceId: string, newDate: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("mcat_move_occurrence", {
    p_occurrence_id: occurrenceId, p_new_date: newDate,
  });
  if (error) throw error;
}

// ── Single-table mutations (already atomic, no RPC needed, spec §14.2) ───────

export async function insertMcatError(input: {
  userId: string; date: string; topicId: string; type: string; note: string;
}): Promise<void> {
  const { error } = await requireSupabase().from("mcat_errors").insert({
    user_id: input.userId, date: input.date, topic_id: input.topicId,
    type: input.type, note: input.note, resolved: false,
  });
  if (error) throw error;
}

export async function setMcatErrorResolved(
  userId: string, errorId: string, resolved: boolean,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_errors").update({ resolved })
    .eq("id", errorId).eq("user_id", userId);
  if (error) throw error;
}

export async function insertMcatCarsEntry(input: {
  userId: string; date: string; passages: number; questionsAttempted: number;
  questionsCorrect: number; errorTypes: string[]; minutes: number;
}): Promise<void> {
  const { error } = await requireSupabase().from("mcat_cars_entries").insert({
    user_id: input.userId, date: input.date, passages: input.passages,
    questions_attempted: input.questionsAttempted,
    questions_correct: input.questionsCorrect,
    error_types: input.errorTypes, minutes: input.minutes,
  });
  if (error) throw error;
}

// Direct topic-progress upsert — "Update topic progress" in the §14.1 table
// (SRS review, manual edits). Logging a session goes through rpcLogSession.
// supabase-js .upsert() omits unset keys, so created_at/updated_at defaults apply.
export async function upsertMcatTopicProgress(
  userId: string, topicRow: Record<string, unknown>,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_topics")
    .upsert({ ...topicRow, user_id: userId }, { onConflict: "user_id,topic_id" });
  if (error) throw error;
}

// ── Running-timer state (spec §3 decision 6, §4.2) ───────────────────────────
// Contract: durable study progress lives in the four normalized tables.
// The running timer's durable store is mcat_foundation_states.active_session;
// the Step 3 hook also keeps a localStorage mirror purely for instant resume
// on reload. Write cadence: persist to Supabase on pause / resume / stop /
// cancel (not on every tick). On load, the Supabase value is authoritative —
// the localStorage mirror is reconciled to it. saveMcatActiveSession is the
// Supabase write; the localStorage mirror is added in Step 3, not here.
export async function saveMcatActiveSession(
  userId: string, activeSession: unknown,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_foundation_states")
    .upsert({ user_id: userId, active_session: activeSession },
            { onConflict: "user_id" });
  if (error) throw error;
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npx vitest run src/lib/mcat/repository.test.ts` — expected: PASS (unchanged).

- [ ] **Step 3: Commit**

```bash
git add src/lib/mcat/repository.ts
git commit -m "feat(mcat): add repository RPC callers, mutations, and timer contract"
```

---

## Task 12: Create `src/lib/mcat/materialize.ts`

Builds the complete `universal_tasks` row for an occurrence's active-study task (spec §7 point 3). `mcat_occurrence_id` is set as a first-class field (Task 3) and mirrored in `generated_from`.

**Files:**
- Create: `src/lib/mcat/materialize.ts`
- Test: `src/lib/mcat/materialize.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/materialize.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { buildOccurrenceTaskRow } from "./materialize";
import { generateMcatPhase0PlanOccurrences } from "./plan";

describe("buildOccurrenceTaskRow", () => {
  test("produces a complete MCAT task row with durable identity (column + mirror)", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01", planInstanceId: "plan-1",
    })[0];
    const row = buildOccurrenceTaskRow(occ);
    expect(String(row.id)).toMatch(/[0-9a-f-]{36}/);
    expect(row.task_type).toBe("MCAT");
    expect(row.source).toBe("mcat_active_study");
    expect(row.mcat_occurrence_id).toBe(occ.id);          // first-class column
    expect(row.template_key).toBe(occ.template_key);
    expect(row.template_day_index).toBe(occ.template_day_index);
    expect(row.created_at).toBeTruthy();
    expect(row.updated_at).toBeTruthy();
    const meta = row.generated_from as Record<string, unknown>;
    expect(meta.mcat_occurrence_id).toBe(occ.id);          // metadata mirror
    expect(meta.plan_instance_id).toBe(occ.plan_instance_id);
    expect(meta.topic).toBe(occ.topic);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/materialize.test.ts`
Expected: FAIL — `Cannot find module './materialize'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/materialize.ts`:

```typescript
import { makeTask } from "@/lib/task-system";
import { taskToRow, type UniversalTaskRow } from "@/lib/lifeee-persistence";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";

// The complete universal_tasks row for an occurrence's active-study task.
// mcat_start_occurrence forces user_id/source/status; every other column is
// supplied here so jsonb_populate_record has no nulls to fill (Plan 1).
export function buildOccurrenceTaskRow(
  occurrence: McatPlanOccurrence,
): UniversalTaskRow {
  const task = makeTask({
    title: occurrence.title,
    description: occurrence.description ?? "",
    task_type: "MCAT",
    due_date: occurrence.planned_date,
    estimated_minutes: occurrence.estimated_minutes,
    status: "today",
    daily_role: "Must Do",
    priority: "high",
    consequence_level: "medium",
    source: "mcat_active_study",
    template_key: occurrence.template_key,
    template_day_index: occurrence.template_day_index,
    template_week_index: occurrence.template_week_index,
    template_phase: MCAT_PHASE_0_TEMPLATE.phase_name,
    mcat_occurrence_id: occurrence.id,
    notes: `Linked from MCAT plan occurrence ${occurrence.id}.`,
    generated_from: {
      ...occurrence.generated_from,
      source: "mcat_active_study",
      mcat_occurrence_id: occurrence.id,
      plan_instance_id: occurrence.plan_instance_id,
      template_key: occurrence.template_key,
      template_day_index: occurrence.template_day_index,
      template_week_index: occurrence.template_week_index,
      learning_type: occurrence.learning_type,
      topic: occurrence.topic,
      planned_date: occurrence.planned_date,
    },
  });
  // taskToRow needs a userId; the RPC overrides user_id, so a placeholder is
  // safe. currentEnergy 5 is the neutral default for priority_score.
  // taskToRow omits created_at/updated_at — add them so jsonb_populate_record
  // has every column (Plan 1 conventions).
  return {
    ...taskToRow(task, "00000000-0000-0000-0000-000000000000", 5),
    created_at: task.created_at,
    updated_at: task.updated_at,
  };
}
```

Note: confirm `taskToRow` is exported from `@/lib/lifeee-persistence`. If it is not, add `export` to its declaration there and include that one-line change in this task's commit.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/materialize.test.ts`
Expected: PASS.

- [ ] **Step 5: Verify the project typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/materialize.ts src/lib/mcat/materialize.test.ts src/lib/lifeee-persistence.ts
git commit -m "feat(mcat): add occurrence-to-task materialization builder"
```

---

## Task 13: Create `src/lib/mcat/snapshot.ts`

The pure read model both the page and the AI export consume (spec §8). Plan progress from occurrences, task actionability from tasks (matched by `mcat_occurrence_id`), analytics from sessions/errors/topics/CARS (spec §7 point 5). It also passes through the full `topics`/`sessions`/`errors`/`carsEntries` collections (Fix D). Total — never throws. All week math is local-calendar (spec §14.3).

**Files:**
- Create: `src/lib/mcat/snapshot.ts`
- Test: `src/lib/mcat/snapshot.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/snapshot.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { getMcatControlCenterSnapshot } from "./snapshot";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { getSeedMcatTopics } from "./foundation";
import { buildOccurrenceTaskRow } from "./materialize";
import { rowToTask } from "@/lib/lifeee-persistence";
import type { McatSnapshotInput } from "./types";

function baseInput(over: Partial<McatSnapshotInput> = {}): McatSnapshotInput {
  return {
    today: "2026-06-01", topics: getSeedMcatTopics(), sessions: [], errors: [],
    carsEntries: [], planInstance: null, occurrences: [], tasks: [],
    hasActiveSession: false, ...over,
  };
}

describe("getMcatControlCenterSnapshot", () => {
  test("not seeded -> not_started, command unseeded, never throws", () => {
    const snap = getMcatControlCenterSnapshot(baseInput());
    expect(snap.planState.seeded).toBe(false);
    expect(snap.planState.status).toBe("not_started");
    expect(snap.today.command.state).toBe("unseeded");
    expect(snap.overdue).toEqual([]);
    expect(snap.needsLogging).toEqual([]);
  });

  test("passes through the full collections (Fix D)", () => {
    const snap = getMcatControlCenterSnapshot(baseInput());
    expect(snap.topics.length).toBe(getSeedMcatTopics().length);
    expect(snap.sessions).toEqual([]);
    expect(snap.errors).toEqual([]);
    expect(snap.carsEntries).toEqual([]);
  });

  test("partial seed (fewer than 70 occurrences) -> status partial", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01", planInstanceId: "plan-1",
    }).slice(0, 40);
    const snap = getMcatControlCenterSnapshot(baseInput({ occurrences: occ }));
    expect(snap.planState.status).toBe("partial");
  });

  test("counts overdue occurrences (planned/available, planned_date < today)", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-05-01", {
      today: "2026-06-01", planInstanceId: "plan-1",
    });
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, today: "2026-06-01" }),
    );
    expect(snap.planState.daysBehind).toBe(31);
    expect(snap.overdue).toHaveLength(31);
    expect(snap.overdue.every((o) => o.planned_date < "2026-06-01")).toBe(true);
  });

  test("completed-but-unlogged is in needsLogging, NOT overdue", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01", planInstanceId: "plan-1",
    });
    occ[0] = { ...occ[0], status: "completed", completed_at: "2026-06-01T12:00:00Z" };
    occ[1] = { ...occ[1], status: "completed", completed_at: "2026-06-01T12:00:00Z" };
    const sessions = [{
      id: "s1", date: "2026-06-01", topicId: "t", minutes: 30,
      questionsAttempted: 0, questionsCorrect: 0, confidenceBefore: null,
      confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0,
      occurrenceId: occ[0].id,
    }];
    const snap = getMcatControlCenterSnapshot(baseInput({ occurrences: occ, sessions }));
    expect(snap.needsLogging.map((o) => o.id)).toEqual([occ[1].id]);
    expect(snap.overdue.map((o) => o.id)).not.toContain(occ[1].id);
  });

  test("a rescheduled occurrence is still actionable on its new date", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-10", planInstanceId: "plan-1",
    });
    occ[0] = { ...occ[0], status: "planned", planned_date: "2026-06-20",
               moved_from_date: occ[0].planned_date };
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, today: "2026-06-10" }),
    );
    expect(snap.overdue.map((o) => o.id)).not.toContain(occ[0].id);
  });

  test("the committed task is matched by mcat_occurrence_id", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01", planInstanceId: "plan-1",
    });
    occ[0] = { ...occ[0], status: "in_progress" };
    const task = rowToTask({
      ...buildOccurrenceTaskRow(occ[0]),
      user_id: "u1",
    } as never);
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, tasks: [task] }),
    );
    expect(snap.today.committedTask?.mcat_occurrence_id).toBe(occ[0].id);
    expect(snap.today.command.state).toBe("in_progress");
  });

  test("week math does not shift across a timezone boundary", () => {
    const snap = getMcatControlCenterSnapshot(baseInput({
      today: "2026-06-01",
      sessions: [{
        id: "s1", date: "2026-06-01", topicId: "t", minutes: 60,
        questionsAttempted: 10, questionsCorrect: 8, confidenceBefore: null,
        confidenceAfter: null, mistakeTypes: [], notes: "", flashcardsMade: 0,
        occurrenceId: null,
      }],
    }));
    expect(snap.weeklyProgress.sessionsThisWeek).toBe(1);
    expect(snap.weeklyProgress.minutesDone).toBe(60);
  });

  test("weakTopics: top 5, deterministic tie-breakers (spec §14.6)", () => {
    const topics = getSeedMcatTopics().map((t, i) => ({ ...t, weakness: i < 6 ? 9 : 1 }));
    const snap = getMcatControlCenterSnapshot(baseInput({ topics }));
    expect(snap.weakTopics).toHaveLength(5);
    const again = getMcatControlCenterSnapshot(baseInput({ topics }));
    expect(snap.weakTopics.map((t) => t.id)).toEqual(again.weakTopics.map((t) => t.id));
  });

  test("recentErrors: top 10 unresolved, date desc then created_at desc", () => {
    const errors = Array.from({ length: 14 }, (_, i) => ({
      id: `e${i}`, date: "2026-05-30", topicId: "t", type: "Concept gap" as const,
      note: "", resolved: false, createdAt: `2026-05-30T00:00:${String(i).padStart(2, "0")}Z`,
    }));
    const snap = getMcatControlCenterSnapshot(baseInput({ errors }));
    expect(snap.recentErrors).toHaveLength(10);
    expect(snap.recentErrors[0].id).toBe("e13"); // latest created_at first
  });

  test("explanation reads as a plain-English plan-state line", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-03", planInstanceId: "plan-1",
    });
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, today: "2026-06-03" }),
    );
    expect(snap.planState.explanation).toMatch(/Day \d+ of 70/);
    expect(snap.planState.explanation).toMatch(/Week \d+/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/snapshot.test.ts`
Expected: FAIL — `Cannot find module './snapshot'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/snapshot.ts`:

```typescript
import { getWeekStartDateKey } from "@/lib/date-helpers";
import {
  getFoundationProgress,
  getMcatSummary,
  getStudyStreak,
  type McatErrorLog,
  type McatFoundationState,
} from "@/lib/mcat/foundation";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type {
  McatControlCenterSnapshot,
  McatPlanState,
  McatSnapshotInput,
  McatTodayCommand,
  McatWeeklyProgress,
} from "@/lib/mcat/types";

const TOTAL_DAYS = 70;

function isActionable(o: McatPlanOccurrence): boolean {
  return o.status === "planned" || o.status === "available";
}

// Local-calendar week key — no UTC conversion (spec §14.3). A bare
// `YYYY-MM-DDT00:00:00` (no Z) parses as local time.
function weekKey(dateKey: string): string {
  return getWeekStartDateKey(new Date(`${dateKey}T00:00:00`));
}
function isThisWeek(dateKey: string, today: string): boolean {
  return weekKey(dateKey) === weekKey(today);
}

function foundationStateFrom(input: McatSnapshotInput): McatFoundationState {
  return {
    stage: "Foundation Builder",
    topics: input.topics,
    sessions: input.sessions,
    errors: input.errors,
    carsEntries: input.carsEntries,
    updatedAt: input.today,
  };
}

function currentOccurrence(
  input: McatSnapshotInput,
  overdue: McatPlanOccurrence[],
): McatPlanOccurrence | null {
  return (
    input.occurrences.find((o) => o.status === "in_progress") ??
    input.occurrences.find((o) => isActionable(o) && o.planned_date === input.today) ??
    overdue[0] ??
    input.occurrences.find((o) => isActionable(o)) ??
    null
  );
}

function buildPlanState(input: McatSnapshotInput): McatPlanState {
  const { occurrences, planInstance, today } = input;
  const seeded = occurrences.length > 0;
  if (!seeded) {
    return {
      seeded: false, status: "not_started", dayIndex: null, weekIndex: null,
      totalDays: TOTAL_DAYS, daysCompleted: 0, daysSkipped: 0,
      daysRemaining: TOTAL_DAYS, daysBehind: 0, currentWeekTargetMinutes: null,
      seedStartDate: planInstance?.seed_start_date ?? null,
      seedEndDate: planInstance?.seed_end_date ?? null,
      statusLabel: "Not started",
      explanation: "Phase 0 is not seeded yet. Start the plan to generate 70 study days.",
    };
  }
  const completed = occurrences.filter((o) => o.status === "completed");
  const skipped = occurrences.filter((o) => o.status === "skipped");
  const behind = occurrences.filter((o) => isActionable(o) && o.planned_date < today);
  const current =
    occurrences.find((o) => o.status === "in_progress") ??
    occurrences.find((o) => isActionable(o) && o.planned_date >= today) ??
    behind[0] ?? null;
  const dayIndex = current?.template_day_index ?? null;
  const weekIndex = current?.template_week_index ?? null;
  const weekTarget =
    weekIndex != null
      ? MCAT_PHASE_0_TEMPLATE.weekly_minute_targets[weekIndex - 1] ?? null
      : null;
  const remaining = TOTAL_DAYS - completed.length - skipped.length;
  const status: McatPlanState["status"] =
    occurrences.length < TOTAL_DAYS ? "partial"
    : remaining <= 0 ? "complete"
    : "active";
  const explanation =
    status === "complete"
      ? `Phase 0 complete — ${completed.length} of 70 days done.`
      : `Day ${dayIndex ?? "?"} of 70 · Week ${weekIndex ?? "?"} · ` +
        `${completed.length} done · ${behind.length} ` +
        `${behind.length === 1 ? "day" : "days"} behind` +
        (weekTarget ? ` · this week targets ${weekTarget} min` : "") +
        (status === "partial" ? " · plan partially seeded — resume seeding" : "");
  return {
    seeded: true, status, dayIndex, weekIndex, totalDays: TOTAL_DAYS,
    daysCompleted: completed.length, daysSkipped: skipped.length,
    daysRemaining: Math.max(0, remaining), daysBehind: behind.length,
    currentWeekTargetMinutes: weekTarget,
    seedStartDate: planInstance?.seed_start_date ?? null,
    seedEndDate: planInstance?.seed_end_date ?? null,
    statusLabel:
      status === "partial" ? "Partially seeded"
      : status === "complete" ? "Complete"
      : "Active",
    explanation,
  };
}

function buildWeeklyProgress(
  input: McatSnapshotInput, planState: McatPlanState,
): McatWeeklyProgress {
  const { occurrences, sessions, carsEntries, today } = input;
  const weekOccurrences = occurrences.filter((o) => isThisWeek(o.planned_date, today));
  const weekSessions = sessions.filter((s) => isThisWeek(s.date, today));
  const weekCars = carsEntries.filter((c) => isThisWeek(c.date, today));
  const minutesDone =
    weekSessions.reduce((s, x) => s + x.minutes, 0) +
    weekCars.reduce((s, x) => s + x.minutes, 0);
  const attempted =
    weekSessions.reduce((s, x) => s + x.questionsAttempted, 0) +
    weekCars.reduce((s, x) => s + x.questionsAttempted, 0);
  const correct =
    weekSessions.reduce((s, x) => s + x.questionsCorrect, 0) +
    weekCars.reduce((s, x) => s + x.questionsCorrect, 0);
  const minutesTarget = planState.currentWeekTargetMinutes ?? 0;
  return {
    weekIndex: planState.weekIndex,
    daysScheduled: weekOccurrences.length,
    daysCompleted: weekOccurrences.filter((o) => o.status === "completed").length,
    daysSkipped: weekOccurrences.filter((o) => o.status === "skipped").length,
    minutesDone, minutesTarget,
    adherencePct: minutesTarget > 0 ? Math.round((minutesDone / minutesTarget) * 100) : 0,
    accuracyThisWeek: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
    sessionsThisWeek: weekSessions.length,
    questionsThisWeek: attempted,
  };
}

function buildTodayCommand(
  input: McatSnapshotInput,
  occurrence: McatPlanOccurrence | null,
  planState: McatPlanState,
  loggedOccurrenceIds: Set<string>,
): McatTodayCommand {
  if (!planState.seeded || !occurrence) {
    return {
      label: "Start the Phase 0 plan",
      description: "Seed the 70-day Phase 0 study plan to begin.",
      primaryAction: "Seed Phase 0 plan",
      estimatedMinutes: null, topic: null, learningType: null, state: "unseeded",
    };
  }
  const base = {
    label: occurrence.title,
    description: occurrence.description ?? "",
    estimatedMinutes: occurrence.estimated_minutes,
    topic: occurrence.topic,
    learningType: occurrence.learning_type,
  };
  if (occurrence.status === "in_progress") {
    return { ...base, primaryAction: "Mark done", state: "in_progress" };
  }
  if (occurrence.status === "completed") {
    return loggedOccurrenceIds.has(occurrence.id)
      ? { ...base, primaryAction: "Preview next", state: "completed_logged" }
      : { ...base, primaryAction: "Log results", state: "completed_needs_logging" };
  }
  if (isActionable(occurrence) && occurrence.planned_date < input.today) {
    return { ...base, primaryAction: "Start (overdue)", state: "overdue" };
  }
  return { ...base, primaryAction: "Start", state: "ready" };
}

function rankWeakTopics(input: McatSnapshotInput) {
  return [...input.topics]
    .sort(
      (a, b) =>
        b.weakness - a.weakness ||
        b.retestUrgency - a.retestUrgency ||
        (a.nextReviewDate ?? "9999-99-99").localeCompare(b.nextReviewDate ?? "9999-99-99") ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 5);
}

function rankRecentErrors(errors: McatErrorLog[]): McatErrorLog[] {
  return [...errors]
    .filter((e) => !e.resolved)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.createdAt ?? "").localeCompare(a.createdAt ?? "") ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 10);
}

export function getMcatControlCenterSnapshot(
  input: McatSnapshotInput,
): McatControlCenterSnapshot {
  const planState = buildPlanState(input);
  const weeklyProgress = buildWeeklyProgress(input, planState);
  const state = foundationStateFrom(input);
  const todayMid = new Date(`${input.today}T12:00:00`);

  const overdue = input.occurrences
    .filter((o) => isActionable(o) && o.planned_date < input.today)
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date));

  const loggedOccurrenceIds = new Set(
    input.sessions.map((s) => s.occurrenceId).filter((id): id is string => Boolean(id)),
  );
  const needsLogging = input.occurrences.filter(
    (o) => o.status === "completed" && !loggedOccurrenceIds.has(o.id),
  );

  const occurrence = currentOccurrence(input, overdue);
  const committedTask =
    (occurrence &&
      (input.tasks.find((t) => t.mcat_occurrence_id === occurrence.id) ??
        input.tasks.find(
          (t) => t.generated_from?.mcat_occurrence_id === occurrence.id,
        ))) ??
    null;

  const summary = getMcatSummary(state, todayMid);

  return {
    planState,
    today: {
      occurrence,
      committedTask,
      command: buildTodayCommand(input, occurrence, planState, loggedOccurrenceIds),
      hasActiveSession: input.hasActiveSession,
      hasLoggedToday:
        input.sessions.some((s) => s.date === input.today) ||
        input.carsEntries.some((c) => c.date === input.today),
    },
    weeklyProgress,
    overdue,
    needsLogging,
    metrics: {
      foundationProgressPct: getFoundationProgress(state),
      overallAccuracy: summary.accuracy,
      streak: getStudyStreak(state, todayMid),
      flashcardsDue: summary.flashcardsDue,
      totalMinutes: input.sessions.reduce((s, x) => s + x.minutes, 0),
    },
    weakTopics: rankWeakTopics(input),
    recentErrors: rankRecentErrors(input.errors),
    // Full collections, passed through so components consume only the snapshot.
    topics: input.topics,
    sessions: input.sessions,
    errors: input.errors,
    carsEntries: input.carsEntries,
  };
}
```

Note for Step 3: confirm the exact parameter type and shape of `getMcatSummary`, `getFoundationProgress`, and `getStudyStreak` in `foundation.ts`. `foundationStateFrom` constructs a literal `McatFoundationState`; if that type has additional required fields, add them with their defaults.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/snapshot.test.ts`
Expected: PASS — all eleven tests green.

- [ ] **Step 5: Verify the project typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/snapshot.ts src/lib/mcat/snapshot.test.ts
git commit -m "feat(mcat): add getMcatControlCenterSnapshot read model"
```

---

## Task 14: Create the committed decomposition script

A committed, reproducible SQL generator for the one-time Foundation OS decomposition (spec §4.5, §14.5; amendment 9). It reuses `decomposeFoundationState`, so the row mapping is never duplicated in hand-written SQL. It does not connect to the database — it emits guarded, transactional SQL the operator applies via the MCP, which keeps the credential surface zero and makes the migration atomic (no silent partial run).

**Files:**
- Create: `scripts/mcat-decompose-foundation-state.ts`

- [ ] **Step 1: Confirm a TypeScript script runner is available**

Run: `npx tsx --version`
Expected: prints a version. If it errors, run `npm install --save-dev tsx` and commit the `package.json` / lockfile change with this task.

- [ ] **Step 2: Write the script**

Create `scripts/mcat-decompose-foundation-state.ts`:

```typescript
/**
 * One-time Foundation OS decomposition (spec §4.5, §14.5).
 *
 * Usage:
 *   1. Fetch the blobs with the Supabase MCP `execute_sql`:
 *        select user_id, state from public.mcat_foundation_states;
 *      Save the JSON result to a file, e.g. ./foundation-blobs.json
 *      (an array of { user_id, state } objects).
 *   2. npx tsx scripts/mcat-decompose-foundation-state.ts ./foundation-blobs.json
 *        -> prints per-user counts and a guarded, transactional SQL block.
 *      Add --dry-run to print only the counts.
 *   3. Review, then apply the SQL with the MCP `apply_migration`
 *      (name: mcat_decompose_foundation_state). apply_migration runs it in a
 *      single transaction — all-or-nothing, so no partial migration is possible.
 *   4. Reconcile with the after-count queries the script prints.
 *
 * The script never deletes or modifies `state`. Every INSERT is guarded by
 * `where not exists (... user rows ...)`, so re-application is a no-op.
 */
import { readFileSync } from "node:fs";
import { normalizeMcatFoundationState } from "../src/lib/mcat/foundation";
import { decomposeFoundationState } from "../src/lib/mcat/decompose";

type Blob = { user_id: string; state: unknown };

function sqlText(value: string | null): string {
  if (value == null) return "null";
  return `'${value.replace(/'/g, "''")}'`;
}
function sqlNum(value: number | null): string {
  return value == null ? "null" : String(value);
}
function sqlBool(value: boolean): string {
  return value ? "true" : "false";
}
function sqlTextArray(values: string[]): string {
  if (values.length === 0) return `'{}'::text[]`;
  return `array[${values.map(sqlText).join(",")}]::text[]`;
}

function main(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("Usage: npx tsx scripts/mcat-decompose-foundation-state.ts <blobs.json> [--dry-run]");
    process.exit(1);
  }
  const blobs = JSON.parse(readFileSync(file, "utf8")) as Blob[];

  const out: string[] = [];
  for (const blob of blobs) {
    const state = normalizeMcatFoundationState(blob.state);
    const d = decomposeFoundationState(state);
    const uid = blob.user_id;
    console.error(
      `user ${uid}: topics=${d.topics.length} sessions=${d.sessions.length} ` +
        `errors=${d.errors.length} cars=${d.carsEntries.length}`,
    );
    if (dryRun) continue;

    // Each insert is guarded so a user already migrated is skipped row-set-wise;
    // the whole file is one apply_migration transaction (atomic).
    const guard = (table: string) =>
      `where not exists (select 1 from public.${table} where user_id = ${sqlText(uid)})`;

    for (const t of d.topics) {
      out.push(
        `insert into public.mcat_topics (user_id, topic_id, status, weakness, ` +
          `retest_urgency, questions_attempted, questions_correct, ` +
          `explanation_confidence, retest_success, flashcards_due, last_reviewed, ` +
          `last_retested, next_review_date, interval_days, ease_factor, ` +
          `last_reviewed_at) select ${sqlText(uid)}, ${sqlText(t.topic_id)}, ` +
          `${sqlText(t.status)}, ${sqlNum(t.weakness)}, ${sqlNum(t.retest_urgency)}, ` +
          `${sqlNum(t.questions_attempted)}, ${sqlNum(t.questions_correct)}, ` +
          `${sqlNum(t.explanation_confidence)}, ${sqlNum(t.retest_success)}, ` +
          `${sqlNum(t.flashcards_due)}, ${sqlText(t.last_reviewed)}, ` +
          `${sqlText(t.last_retested)}, ${sqlText(t.next_review_date)}, ` +
          `${sqlNum(t.interval_days)}, ${sqlNum(t.ease_factor)}, ` +
          `${sqlText(t.last_reviewed_at)} ${guard("mcat_topics")} ` +
          `on conflict (user_id, topic_id) do nothing;`,
      );
    }
    for (const s of d.sessions) {
      out.push(
        `insert into public.mcat_sessions (user_id, occurrence_id, date, ` +
          `topic_id, minutes, questions_attempted, questions_correct, ` +
          `confidence_before, confidence_after, mistake_types, notes, ` +
          `flashcards_made) select ${sqlText(uid)}, ${sqlText(s.occurrence_id)}, ` +
          `${sqlText(s.date)}, ${sqlText(s.topic_id)}, ${sqlNum(s.minutes)}, ` +
          `${sqlNum(s.questions_attempted)}, ${sqlNum(s.questions_correct)}, ` +
          `${sqlNum(s.confidence_before)}, ${sqlNum(s.confidence_after)}, ` +
          `${sqlTextArray(s.mistake_types)}, ${sqlText(s.notes)}, ` +
          `${sqlNum(s.flashcards_made)} ${guard("mcat_sessions")};`,
      );
    }
    for (const e of d.errors) {
      out.push(
        `insert into public.mcat_errors (user_id, date, topic_id, type, note, ` +
          `resolved) select ${sqlText(uid)}, ${sqlText(e.date)}, ` +
          `${sqlText(e.topic_id)}, ${sqlText(e.type)}, ${sqlText(e.note)}, ` +
          `${sqlBool(e.resolved)} ${guard("mcat_errors")};`,
      );
    }
    for (const c of d.carsEntries) {
      out.push(
        `insert into public.mcat_cars_entries (user_id, date, passages, ` +
          `questions_attempted, questions_correct, error_types, minutes) ` +
          `select ${sqlText(uid)}, ${sqlText(c.date)}, ${sqlNum(c.passages)}, ` +
          `${sqlNum(c.questions_attempted)}, ${sqlNum(c.questions_correct)}, ` +
          `${sqlTextArray(c.error_types)}, ${sqlNum(c.minutes)} ` +
          `${guard("mcat_cars_entries")};`,
      );
    }
  }

  if (!dryRun) {
    console.log("-- mcat_decompose_foundation_state — apply via MCP apply_migration");
    console.log(out.join("\n"));
  }
}

main();
```

- [ ] **Step 3: Smoke-test the script with empty input**

```bash
echo '[]' > /tmp/mcat-empty.json
npx tsx scripts/mcat-decompose-foundation-state.ts /tmp/mcat-empty.json --dry-run
```
Expected: exits 0, prints nothing to stdout (no users).

- [ ] **Step 4: Commit**

```bash
git add scripts/mcat-decompose-foundation-state.ts package.json package-lock.json
git commit -m "feat(mcat): add committed Foundation OS decomposition script"
```

---

## Task 15: Run the one-time decomposition

- [ ] **Step 1: Capture before-counts**

`execute_sql`:
```sql
select user_id,
  coalesce(jsonb_array_length(state->'sessions'), 0) as blob_sessions,
  coalesce(jsonb_array_length(state->'errors'), 0) as blob_errors,
  coalesce(jsonb_array_length(state->'carsEntries'), 0) as blob_cars
from public.mcat_foundation_states;
```
Record the result (at spec-writing time: the active account had 2 sessions, 4 errors, 0 CARS).

- [ ] **Step 2: Generate the migration SQL**

`execute_sql` `select user_id, state from public.mcat_foundation_states;`, save the JSON array to `/tmp/foundation-blobs.json`, then:
```bash
npx tsx scripts/mcat-decompose-foundation-state.ts /tmp/foundation-blobs.json --dry-run
```
Confirm the printed per-user counts match Step 1's blob counts. Then run without `--dry-run` to produce the SQL.

- [ ] **Step 3: Apply the migration**

Apply the generated SQL with the `apply_migration` MCP tool, `name`: `mcat_decompose_foundation_state`. It runs as one transaction — atomic, no partial state. Because every insert is `where not exists`-guarded, re-applying is a safe no-op.

- [ ] **Step 4: Reconcile after-counts**

`execute_sql`, per user:
```sql
select user_id,
  (select count(*) from public.mcat_sessions s where s.user_id = f.user_id) as sessions,
  (select count(*) from public.mcat_errors e where e.user_id = f.user_id) as errors,
  (select count(*) from public.mcat_cars_entries c where c.user_id = f.user_id) as cars,
  (select count(*) from public.mcat_topics t where t.user_id = f.user_id) as topics
from public.mcat_foundation_states f;
```
Expected: `sessions` / `errors` / `cars` equal each user's Step 1 blob counts. If any count does not reconcile, **stop and investigate** — do not proceed (spec §14.5).

- [ ] **Step 5: Confirm the blob is intact**

`execute_sql`:
```sql
select count(*) as still_has_state from public.mcat_foundation_states where state is not null;
```
Expected: unchanged (`2`).

- [ ] **Step 6: Record the reconciliation**

No source files change. Record the before/after counts in the task's completion notes for the review trail.

---

## Task 16: Step gate

- [ ] **Step 1: Full verification suite**

Run: `npm test` — expected: all tests pass, including the new `decompose`, `repository`, `materialize`, `snapshot` suites and the moved `plan` / `phase-0-template` suites.
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 2: Confirm no durable Foundation OS localStorage writes**

Run: `grep -rn "localStorage" src/lib/mcat/`
Expected: **no matches**. This gate forbids durable persistence of MCAT Foundation OS data (topics / sessions / errors / CARS / the blob) in localStorage. It does **not** forbid the approved running-timer localStorage mirror — that is added in Step 3 of the rebuild (the hook), in `src/hooks/`, not in `src/lib/mcat/`, and is an instant-resume cache, not a durable store.

- [ ] **Step 3: Confirm `get_advisors` is clean**

`get_advisors` with `type`: `security`, then `type`: `performance`. No new MCAT findings (this step added no schema; the decomposition only inserted rows).

- [ ] **Step 4: Gate note**

If Steps 1–3 pass, Step 2 of the rebuild is complete and Step 3 (page rebuild) may begin. No commit.

---

## Self-review — spec coverage for Step 2

- §5.1 `src/lib/mcat/` modules → Tasks 8 (types), 4 (phase-0-template), 5 (foundation), 6 (plan), 9 (decompose), 10–11 (repository), 12 (materialize), 13 (snapshot).
- §5 Supabase as source of truth, localStorage dropped → Task 5 removes the persistence API; Task 16 Step 2 verifies, without banning the Step 3 timer mirror (amendment 15).
- §3 decision 6 / §4.2 timer contract: Supabase durable, localStorage mirror → repository note in Task 11 (amendment 10); spec §3 wording aligned in the accompanying spec edit.
- §6 topic merge contract → `mergeTopicRows`, tested (Task 10).
- §7 materialization payload, durable `mcat_occurrence_id` as a first-class column + `generated_from` mirror → Tasks 3, 12.
- §8 `McatControlCenterSnapshot` incl. `today.command` and the full `topics`/`sessions`/`errors`/`carsEntries` collections → Tasks 8, 13 (amendment 6, Fix D).
- §8 task actionability matched by `mcat_occurrence_id` → Task 13 (amendment 12).
- §14.2 RPCs for multi-table mutations, plain upserts for single-table → Task 11.
- §14.3 local-calendar week math, no UTC → `weekKey`/`isThisWeek` in Task 13 (amendment 5).
- §14.6 deterministic `weakTopics` / `recentErrors` ordering, `created_at` preserved → Task 13 + `McatErrorLog.createdAt` in Task 5 (amendment 11).
- §14.1 reschedule keeps `planned` → Task 6, tested in Task 7.
- §4.5 / §14.5 idempotent, transactional, self-verifying decomposition; `state` retained → Tasks 9, 14, 15 (amendment 9).
- §14 amendment 1: `McatPlanInstance` in `types.ts`, no import cycle → Task 8.
- §14 amendment 2: every materializer field verified as a real column → Task 1.
- §14 amendment 3: MCAT tasks fetched by `mcat_occurrence_id` → Task 10.
- §14 amendments 4, 8: `McatSession.occurrenceId`, nullable confidence → Task 5, mapped in Task 10.
- §14 amendment 13: pure mapper tests → Task 10.
- §14 amendment 14: strengthened snapshot tests → Task 13.
- §14.8 step gate → Task 16.
- Fix B (review): `types.ts` is created after the module moves (Task 8 follows Tasks 4–6) so every task leaves the build green.
- Fix D (review): `topics`/`sessions`/`errors`/`carsEntries` are on `McatControlCenterSnapshot` from the start — Steps 3–4 never mutate the snapshot type.

The legacy page is replaced with a placeholder in Task 2 so the module refactor never breaks the build; the real page is Step 3.
