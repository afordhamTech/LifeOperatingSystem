# MCAT Step 2 — Data Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `src/lib/mcat/` — the unified MCAT data service: pure domain logic, the Supabase repository, the `getMcatControlCenterSnapshot` read model, the materialization payload builder, and the one-time Foundation OS decomposition — then run the decomposition.

**Architecture:** Pure logic (`foundation`, `phase-0-template`, `plan`, `snapshot`, `materialize`, `decompose`) is unit-tested with vitest. `repository.ts` is the only file that touches Supabase for MCAT — table reads plus the six RPCs from Step 1. The existing `mcat-foundation.ts`, `mcat-phase-0-template.ts`, `mcat-plan-occurrences.ts` and their tests move into `src/lib/mcat/`; localStorage persistence is dropped (spec §5: Supabase is the source of truth).

**Tech Stack:** TypeScript, vitest, `@supabase/supabase-js`.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 2 (and §4.5 decomposition, §5, §6, §8).

**Depends on:** Step 1 (`docs/superpowers/plans/2026-05-22-mcat-step-1-schema.md`) — the four tables and six RPCs must already exist.

---

## Conventions for this plan

- Standard TDD per task: write the failing test → run it (expect fail) → implement → run it (expect pass) → commit. Pure-logic tasks follow this exactly; "move" tasks (relocating an existing file) verify with `npm run typecheck` instead.
- Test files sit next to their module: `src/lib/mcat/snapshot.test.ts` etc. Run a single file with `npx vitest run <path>`.
- Imports use the `@/` alias (e.g. `@/lib/mcat/types`).
- The repository never imports React. The hook/components (Step 3) consume it.
- "today" is always `toDateKey()` from `@/lib/date-helpers` — never `new Date().toISOString().slice(0,10)` (spec §14.3).

---

## Task 1: Preflight — verify Step 1 schema is deployed

- [ ] **Step 1: Verify the Step 1 tables, columns, and RPCs exist**

Use the `execute_sql` MCP tool. Each returned row is a **missing** Step 1 object — expected result is **zero rows**:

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
where not exists (select 1 from pg_proc where proname = v.f);
```

Expected: **0 rows**. If anything is missing, stop and complete Step 1 first.

- [ ] **Step 2: Confirm the TypeScript baseline is green**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm test` — expected: the existing suite passes.

This task writes no files and produces no commit — it gates the start of Step 2.

---

## Task 2: Create `src/lib/mcat/types.ts`

**Files:**
- Create: `src/lib/mcat/types.ts`

- [ ] **Step 1: Write the types module**

Create `src/lib/mcat/types.ts`. The domain types are re-exported from the moved modules (Tasks 3–5); this file owns only the **snapshot** types (spec §8) and the repository's raw-input type.

```typescript
import type { McatTopic, McatSession, McatErrorLog, CarsEntry } from "@/lib/mcat/foundation";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { McatPlanInstance } from "@/lib/mcat/repository";
import type { Task } from "@/lib/task-system";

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

- [ ] **Step 2: Verify it typechecks**

Run: `npm run typecheck`
Expected: fails only with "Cannot find module '@/lib/mcat/foundation'" / `plan` / `repository` — those modules arrive in Tasks 3–5 and 8. No other errors. (If the worker prefers a clean check, do this task after Tasks 3–5 and 8; the import targets are unchanged either way.)

- [ ] **Step 3: Commit**

```bash
git add src/lib/mcat/types.ts
git commit -m "feat(mcat): add data-service snapshot types"
```

---

## Task 3: Move the Phase 0 template into `src/lib/mcat/`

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

In `src/lib/mcat/phase-0-template.ts`, the import `from "@/lib/task-system"` is unchanged (absolute alias). No edits needed inside the file.

In `src/lib/mcat/phase-0-template.test.ts`, change any relative import `from "./mcat-phase-0-template"` to `from "./phase-0-template"`.

Find every other file that imports the old path and update it:

Run: `grep -rl "mcat-phase-0-template" src --include="*.ts" --include="*.tsx"`
For each result, replace `@/lib/mcat-phase-0-template` with `@/lib/mcat/phase-0-template` (and any `./mcat-phase-0-template` with the correct relative path).

- [ ] **Step 3: Verify**

Run: `npx vitest run src/lib/mcat/phase-0-template.test.ts`
Expected: PASS — all existing template tests pass at the new path.

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move phase-0 template into lib/mcat"
```

---

## Task 4: Move Foundation logic into `src/lib/mcat/foundation.ts`

`src/lib/mcat-foundation.ts` moves to `src/lib/mcat/foundation.ts` with its **localStorage functions removed** (spec §5 — Supabase is the source of truth). Persistence moves to `repository.ts` (Task 8).

**Files:**
- Move: `src/lib/mcat-foundation.ts` → `src/lib/mcat/foundation.ts`
- Modify: `src/lib/mcat/foundation.ts` — remove localStorage functions

- [ ] **Step 1: Move the file**

```bash
git mv src/lib/mcat-foundation.ts src/lib/mcat/foundation.ts
```

- [ ] **Step 2: Remove the localStorage persistence functions**

In `src/lib/mcat/foundation.ts`, delete these declarations and their bodies entirely: `STORAGE_KEY`, `ACTIVE_SESSION_KEY`, `loadActiveSession`, `saveActiveSession`, `loadMcatFoundationState`, `saveMcatFoundationState`.

Keep everything else: the constants (`MCAT_TOPIC_STATUSES`, `MCAT_PRIORITY_LABELS`, `MCAT_ERROR_TYPES`, `CARS_ERROR_TYPES`, prompt strings), all types (`McatTopic`, `McatSession`, `McatErrorLog`, `CarsEntry`, `McatFoundationState`, `ActiveMcatSession`, `McatSummary`, etc.), and all pure functions (`getSeedMcatTopics`, `createDefaultMcatFoundationState`, `normalizeMcatFoundationState`, `normalizeActiveMcatSession`, `activeSessionElapsedMs`, `applyMcatSrsReview`, `getMcatSummary`, `scoreMcatTopic`, the `getDailyMinutesSeries` / `getWeeklyAccuracySeries` / `getMistakeBreakdown` series, `getStudyStreak`, `getFoundationProgress`, etc.).

`normalizeActiveMcatSession` and `activeSessionElapsedMs` stay — the timer still exists; only its localStorage read/write is gone.

- [ ] **Step 3: Repoint importers**

Run: `grep -rl "lib/mcat-foundation" src --include="*.ts" --include="*.tsx"`
For each result other than the page (the page is rebuilt in Step 3), replace `@/lib/mcat-foundation` with `@/lib/mcat/foundation`. Known importer: `src/hooks/useCanonicalPromptContext.ts` — it imports `getMcatDailyNextMove` and `loadMcatFoundationState`. Update the path now; `loadMcatFoundationState` no longer exists, so that import will error — leave that error for Step 5 of the rebuild (the AI export plan) which rewrites that hook. To keep this task's gate green, temporarily change `useCanonicalPromptContext.ts` to stop calling `loadMcatFoundationState`: replace its `mcatSummary` block with `const mcatSummary: string | undefined = undefined;` and remove the now-unused imports. Plan 5 restores it properly.

- [ ] **Step 4: Verify**

Run: `npm run typecheck`
Expected: exits 0.

Run: `npm test`
Expected: existing suite passes (any `mcat-foundation` test file is moved in Task 6).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move foundation logic into lib/mcat, drop localStorage"
```

---

## Task 5: Move the plan queue into `src/lib/mcat/plan.ts`

`src/lib/mcat-plan-occurrences.ts` moves to `src/lib/mcat/plan.ts`. One behavior change: the move/reschedule function keeps the occurrence **actionable** (`status: "planned"`) instead of terminal `"moved"` (spec §14.1, amended).

**Files:**
- Move: `src/lib/mcat-plan-occurrences.ts` → `src/lib/mcat/plan.ts`
- Modify: `src/lib/mcat/plan.ts` — `moveMcatPlanOccurrenceQueue`

- [ ] **Step 1: Move the file**

```bash
git mv src/lib/mcat-plan-occurrences.ts src/lib/mcat/plan.ts
```

- [ ] **Step 2: Update the internal import**

In `src/lib/mcat/plan.ts`, the import `from "@/lib/mcat-phase-0-template"` becomes `from "@/lib/mcat/phase-0-template"`. The `from "@/lib/task-system"` import is unchanged.

- [ ] **Step 3: Change `moveMcatPlanOccurrenceQueue` to keep the occurrence actionable**

Find `moveMcatPlanOccurrenceQueue`. Its `movedOccurrence` currently sets `status: "moved"`. Replace the constructed occurrence so the status returns to `"planned"`:

```typescript
  const movedOccurrence: McatPlanOccurrence = {
    ...normalizeMcatPlanOccurrence(occurrence),
    status: "planned",
    moved_from_date: occurrence.moved_from_date ?? occurrence.planned_date,
    planned_date: input.plannedDate,
  };
```

A rescheduled occurrence stays in the queue and is still caught by overdue detection on its new date; `moved_from_date` records the original date (spec §14.1).

- [ ] **Step 4: Repoint importers**

Run: `grep -rl "mcat-plan-occurrences" src --include="*.ts" --include="*.tsx"`
For each result other than the page, replace `@/lib/mcat-plan-occurrences` with `@/lib/mcat/plan`. Known importer: `src/lib/lifeee-persistence.ts` imports `normalizeMcatPlanOccurrence` and types — update that path.

- [ ] **Step 5: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor(mcat): move plan queue into lib/mcat, keep rescheduled occurrences actionable"
```

---

## Task 6: Move and fix the existing MCAT tests

**Files:**
- Move: `src/lib/mcat-plan-occurrences.test.ts` → `src/lib/mcat/plan.test.ts`
- Move (if present): any `src/lib/mcat-foundation*.test.ts` → `src/lib/mcat/foundation.test.ts`

- [ ] **Step 1: Find and move the test files**

Run: `ls src/lib/mcat-*.test.ts src/lib/mcat-plan-occurrences.test.ts 2>/dev/null`
For each found (other than the already-moved `phase-0-template.test.ts`):
```bash
git mv src/lib/mcat-plan-occurrences.test.ts src/lib/mcat/plan.test.ts
```
(Repeat the `git mv` for a foundation test file if one exists, to `src/lib/mcat/foundation.test.ts`.)

- [ ] **Step 2: Update import paths inside the moved tests**

In `src/lib/mcat/plan.test.ts`, change the import of the module under test to `from "./plan"`, and any `from "./mcat-phase-0-template"` to `from "./phase-0-template"`.

- [ ] **Step 3: Update the move-occurrence assertion**

In `src/lib/mcat/plan.test.ts`, find the test covering `moveMcatPlanOccurrenceQueue`. Any assertion expecting `status` to equal `"moved"` after a move must now expect `"planned"`. If no such assertion exists, add this test:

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

## Task 7: Create `src/lib/mcat/decompose.ts` (Foundation OS blob → tables)

A pure function that turns a stored `mcat_foundation_states.state` blob into rows for the four normalized tables (spec §4.5). Only topics with non-default progress produce a row (spec §6).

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

  test("only topics with real progress become rows", () => {
    const state = createDefaultMcatFoundationState();
    state.topics[0] = {
      ...state.topics[0],
      status: "Reviewed",
      questionsAttempted: 8,
      questionsCorrect: 6,
    };
    const result = decomposeFoundationState(state);
    expect(result.topics).toHaveLength(1);
    expect(result.topics[0].topic_id).toBe(state.topics[0].id);
    expect(result.topics[0].questions_attempted).toBe(8);
    expect(result.topics[0].status).toBe("Reviewed");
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
import type { McatFoundationState, McatTopic } from "@/lib/mcat/foundation";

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

// A topic is "touched" when it carries real user progress (spec §6).
function topicHasProgress(topic: McatTopic): boolean {
  return (
    topic.status !== "Not learned yet" ||
    topic.questionsAttempted > 0 ||
    topic.questionsCorrect > 0 ||
    topic.flashcardsDue > 0 ||
    Boolean(topic.lastReviewed) ||
    Boolean(topic.lastRetested)
  );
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
  return {
    topics: state.topics.filter(topicHasProgress).map(topicToRow),
    sessions: state.sessions.map((s) => ({
      occurrence_id: null,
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
Expected: PASS — all three tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/decompose.ts src/lib/mcat/decompose.test.ts
git commit -m "feat(mcat): add decomposeFoundationState transform"
```

---

## Task 8: Create `src/lib/mcat/repository.ts` — reads and mappers

The repository owns all MCAT Supabase I/O. This task adds the table reads (the merge contract from spec §6) and row mappers; Task 9 adds the RPC callers.

**Files:**
- Create: `src/lib/mcat/repository.ts`
- Test: `src/lib/mcat/repository.test.ts`

- [ ] **Step 1: Write the failing test for the topic merge contract**

Create `src/lib/mcat/repository.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { mergeTopicRows } from "./repository";
import { getSeedMcatTopics } from "./foundation";

describe("mergeTopicRows (topic merge contract, spec §6)", () => {
  test("with no stored rows, every topic is the code default", () => {
    const merged = mergeTopicRows([]);
    const seed = getSeedMcatTopics();
    expect(merged).toHaveLength(seed.length);
    expect(merged[0]).toEqual(seed[0]);
  });

  test("a stored row overlays only the mutable fields", () => {
    const seed = getSeedMcatTopics();
    const target = seed[0];
    const merged = mergeTopicRows([
      {
        topic_id: target.id,
        status: "Reviewed",
        weakness: 9,
        retest_urgency: 7,
        questions_attempted: 12,
        questions_correct: 9,
        explanation_confidence: 6,
        retest_success: 5,
        flashcards_due: 3,
        last_reviewed: "2026-05-01",
        last_retested: "2026-05-02",
        next_review_date: "2026-05-09",
        interval_days: 7,
        ease_factor: 2.4,
        last_reviewed_at: "2026-05-01T12:00:00.000Z",
      },
    ]);
    const row = merged.find((t) => t.id === target.id)!;
    expect(row.status).toBe("Reviewed");
    expect(row.weakness).toBe(9);
    expect(row.questionsAttempted).toBe(12);
    // static fields stay code-derived
    expect(row.unit).toBe(target.unit);
    expect(row.title).toBe(target.title);
    expect(row.priorityLabel).toBe(target.priorityLabel);
    expect(row.yieldScore).toBe(target.yieldScore);
  });

  test("an unknown stored topic_id is ignored (catalog is code-owned)", () => {
    const merged = mergeTopicRows([
      { topic_id: "no-such-topic", status: "Reviewed" } as never,
    ]);
    expect(merged.some((t) => t.id === "no-such-topic")).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/repository.test.ts`
Expected: FAIL — `Cannot find module './repository'`.

- [ ] **Step 3: Write the repository reads and mappers**

Create `src/lib/mcat/repository.ts`:

```typescript
import { supabase } from "@/lib/supabase-client";
import { rowToTask, type UniversalTaskRow } from "@/lib/lifeee-persistence";
import { type Task } from "@/lib/task-system";
import {
  getSeedMcatTopics,
  type McatTopic,
  type McatSession,
  type McatErrorLog,
  type CarsEntry,
  type ActiveMcatSession,
  normalizeActiveMcatSession,
} from "@/lib/mcat/foundation";
import {
  normalizeMcatPlanOccurrence,
  type McatPlanOccurrence,
  type McatPlanOccurrenceStatus,
} from "@/lib/mcat/plan";
import type { DecomposedTopicRow } from "@/lib/mcat/decompose";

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

type McatTopicRow = DecomposedTopicRow;

function requireSupabase() {
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

// ── Topic merge contract (spec §6) ──────────────────────────────────────────
// The static catalog lives in code; mcat_topics stores only mutable progress.
export function mergeTopicRows(rows: Partial<McatTopicRow>[]): McatTopic[] {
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

export async function fetchMcatTopics(userId: string): Promise<McatTopic[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_topics")
    .select("*")
    .eq("user_id", userId);
  if (error) throw error;
  return mergeTopicRows((data ?? []) as McatTopicRow[]);
}

export async function fetchMcatSessions(userId: string): Promise<McatSession[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_sessions")
    .select("*")
    .eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    minutes: Number(r.minutes ?? 0),
    questionsAttempted: Number(r.questions_attempted ?? 0),
    questionsCorrect: Number(r.questions_correct ?? 0),
    confidenceBefore: Number(r.confidence_before ?? 0),
    confidenceAfter: Number(r.confidence_after ?? 0),
    mistakeTypes: (r.mistake_types as McatSession["mistakeTypes"]) ?? [],
    notes: String(r.notes ?? ""),
    flashcardsMade: Number(r.flashcards_made ?? 0),
  }));
}

export async function fetchMcatErrors(userId: string): Promise<McatErrorLog[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_errors")
    .select("*")
    .eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    type: r.type as McatErrorLog["type"],
    note: String(r.note ?? ""),
    resolved: Boolean(r.resolved),
  }));
}

export async function fetchMcatCarsEntries(userId: string): Promise<CarsEntry[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_cars_entries")
    .select("*")
    .eq("user_id", userId)
    .order("date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    date: String(r.date),
    passages: Number(r.passages ?? 0),
    questionsAttempted: Number(r.questions_attempted ?? 0),
    questionsCorrect: Number(r.questions_correct ?? 0),
    errorTypes: (r.error_types as CarsEntry["errorTypes"]) ?? [],
    minutes: Number(r.minutes ?? 0),
  }));
}

export async function fetchMcatFoundationMeta(
  userId: string,
): Promise<{ activeSession: ActiveMcatSession | null; stage: string }> {
  const { data, error } = await requireSupabase()
    .from("mcat_foundation_states")
    .select("active_session,stage")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return {
    activeSession: normalizeActiveMcatSession(data?.active_session ?? null),
    stage: String(data?.stage ?? "Foundation Builder"),
  };
}

export async function fetchActiveMcatPlanInstance(
  userId: string,
  templateKey: string,
): Promise<McatPlanInstance | null> {
  const { data, error } = await requireSupabase()
    .from("mcat_plan_instances")
    .select("*")
    .eq("user_id", userId)
    .eq("template_key", templateKey)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  return (data as McatPlanInstance | null) ?? null;
}

export async function fetchMcatPlanOccurrences(
  userId: string,
  planInstanceId: string,
): Promise<McatPlanOccurrence[]> {
  const { data, error } = await requireSupabase()
    .from("mcat_plan_occurrences")
    .select("*")
    .eq("user_id", userId)
    .eq("plan_instance_id", planInstanceId)
    .order("template_day_index", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) =>
    normalizeMcatPlanOccurrence({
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
    }),
  );
}

// MCAT tasks materialized into universal_tasks.
export async function fetchMcatTasks(userId: string): Promise<Task[]> {
  const { data, error } = await requireSupabase()
    .from("universal_tasks")
    .select("*")
    .eq("user_id", userId)
    .in("source", ["mcat_active_study", "mcat_committed_study"]);
  if (error) throw error;
  return ((data ?? []) as UniversalTaskRow[]).map(rowToTask);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/repository.test.ts`
Expected: PASS — the three `mergeTopicRows` tests are green.

- [ ] **Step 5: Verify the project still typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/repository.ts src/lib/mcat/repository.test.ts
git commit -m "feat(mcat): add repository reads and topic merge"
```

---

## Task 9: Add RPC callers and single-table mutations to the repository

**Files:**
- Modify: `src/lib/mcat/repository.ts`

- [ ] **Step 1: Append the mutation functions**

Add to the end of `src/lib/mcat/repository.ts`. These call the Step 1 RPCs (multi-table, atomic) and the single-table upserts (spec §14.2).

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
  occurrenceId: string,
  reason: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("mcat_skip_occurrence", {
    p_occurrence_id: occurrenceId,
    p_reason: reason,
  });
  if (error) throw error;
}

export async function rpcMoveOccurrence(
  occurrenceId: string,
  newDate: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("mcat_move_occurrence", {
    p_occurrence_id: occurrenceId,
    p_new_date: newDate,
  });
  if (error) throw error;
}

// ── Single-table mutations (already atomic, no RPC needed) ───────────────────

export async function insertMcatError(input: {
  userId: string;
  date: string;
  topicId: string;
  type: string;
  note: string;
}): Promise<void> {
  const { error } = await requireSupabase().from("mcat_errors").insert({
    user_id: input.userId,
    date: input.date,
    topic_id: input.topicId,
    type: input.type,
    note: input.note,
    resolved: false,
  });
  if (error) throw error;
}

export async function setMcatErrorResolved(
  userId: string,
  errorId: string,
  resolved: boolean,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_errors")
    .update({ resolved })
    .eq("id", errorId)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function insertMcatCarsEntry(input: {
  userId: string;
  date: string;
  passages: number;
  questionsAttempted: number;
  questionsCorrect: number;
  errorTypes: string[];
  minutes: number;
}): Promise<void> {
  const { error } = await requireSupabase().from("mcat_cars_entries").insert({
    user_id: input.userId,
    date: input.date,
    passages: input.passages,
    questions_attempted: input.questionsAttempted,
    questions_correct: input.questionsCorrect,
    error_types: input.errorTypes,
    minutes: input.minutes,
  });
  if (error) throw error;
}

// Direct topic-progress upsert (SRS review, manual edits — "Update topic
// progress" in the §14.1 table). Logging a session goes through rpcLogSession.
export async function upsertMcatTopicProgress(
  userId: string,
  topicRow: Record<string, unknown>,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_topics")
    .upsert({ ...topicRow, user_id: userId }, { onConflict: "user_id,topic_id" });
  if (error) throw error;
}

export async function saveMcatActiveSession(
  userId: string,
  activeSession: unknown,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("mcat_foundation_states")
    .upsert(
      { user_id: userId, active_session: activeSession },
      { onConflict: "user_id" },
    );
  if (error) throw error;
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0.

Run: `npx vitest run src/lib/mcat/repository.test.ts`
Expected: PASS — still green (no test change, just new exports).

- [ ] **Step 3: Commit**

```bash
git add src/lib/mcat/repository.ts
git commit -m "feat(mcat): add repository RPC callers and single-table mutations"
```

---

## Task 10: Create `src/lib/mcat/materialize.ts`

Builds the complete `universal_tasks` row payload for an occurrence (spec §7 point 3). The payload is passed to `rpcStartOccurrence`; the RPC fills `id`/timestamps via the supplied complete row (Plan 1 conventions).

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
  test("produces a complete MCAT task row carrying durable identity metadata", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01",
      planInstanceId: "plan-1",
    })[0];
    const row = buildOccurrenceTaskRow(occ, "2026-06-01");
    expect(row.id).toMatch(/[0-9a-f-]{36}/);
    expect(row.task_type).toBe("MCAT");
    expect(row.source).toBe("mcat_active_study");
    expect(row.mcat_occurrence_id).toBe(occ.id);
    expect(row.template_key).toBe(occ.template_key);
    expect(row.template_day_index).toBe(occ.template_day_index);
    expect(row.created_at).toBeTruthy();
    const meta = row.generated_from as Record<string, unknown>;
    expect(meta.mcat_occurrence_id).toBe(occ.id);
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

export type McatOccurrenceTaskRow = UniversalTaskRow & {
  mcat_occurrence_id: string;
};

// Build the complete universal_tasks row for an occurrence's active-study task.
// The RPC (mcat_start_occurrence) forces user_id/source/status; this provides
// every other column so jsonb_populate_record has no nulls to fill (Plan 1).
export function buildOccurrenceTaskRow(
  occurrence: McatPlanOccurrence,
  today: string,
): McatOccurrenceTaskRow {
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
  // safe here. currentEnergy 5 is the neutral default for priority_score.
  const row = taskToRow(task, "00000000-0000-0000-0000-000000000000", 5);
  return {
    ...row,
    created_at: task.created_at,
    updated_at: task.updated_at,
    mcat_occurrence_id: occurrence.id,
  };
}
```

Note: confirm `taskToRow` is exported from `@/lib/lifeee-persistence`. If it is not, add `export` to its declaration there in this step and commit that one-line change with this task.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/materialize.test.ts`
Expected: PASS.

- [ ] **Step 5: Verify the project typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/materialize.ts src/lib/mcat/materialize.test.ts src/lib/lifeee-persistence.ts
git commit -m "feat(mcat): add occurrence-to-task materialization payload builder"
```

---

## Task 11: Create `src/lib/mcat/snapshot.ts`

The pure read model both the page and the AI export consume (spec §8). Derives plan progress from occurrences, task actionability from tasks, analytics from sessions/errors/topics/CARS (spec §7 point 5). Total — never throws.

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
import type { McatSnapshotInput } from "./types";

function baseInput(over: Partial<McatSnapshotInput> = {}): McatSnapshotInput {
  return {
    today: "2026-06-01",
    topics: getSeedMcatTopics(),
    sessions: [],
    errors: [],
    carsEntries: [],
    planInstance: null,
    occurrences: [],
    tasks: [],
    hasActiveSession: false,
    ...over,
  };
}

describe("getMcatControlCenterSnapshot", () => {
  test("not seeded -> planState not_started, never throws", () => {
    const snap = getMcatControlCenterSnapshot(baseInput());
    expect(snap.planState.seeded).toBe(false);
    expect(snap.planState.status).toBe("not_started");
    expect(snap.overdue).toEqual([]);
    expect(snap.needsLogging).toEqual([]);
  });

  test("counts overdue occurrences (planned/available, planned_date < today)", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-05-01", {
      today: "2026-06-01",
      planInstanceId: "plan-1",
    });
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, today: "2026-06-01" }),
    );
    // Days 1..31 fall before 2026-06-01 and are still 'planned'.
    expect(snap.planState.daysBehind).toBe(31);
    expect(snap.overdue).toHaveLength(31);
    expect(snap.overdue.every((o) => o.planned_date < "2026-06-01")).toBe(true);
  });

  test("needsLogging = completed occurrences with no session referencing them", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-01",
      planInstanceId: "plan-1",
    });
    occ[0] = { ...occ[0], status: "completed", completed_at: "2026-06-01T12:00:00Z" };
    occ[1] = { ...occ[1], status: "completed", completed_at: "2026-06-01T12:00:00Z" };
    const snap = getMcatControlCenterSnapshot(
      baseInput({
        occurrences: occ,
        sessions: [{
          id: "s1", date: "2026-06-01", topicId: "t", minutes: 30,
          questionsAttempted: 0, questionsCorrect: 0, confidenceBefore: 0,
          confidenceAfter: 0, mistakeTypes: [], notes: "", flashcardsMade: 0,
          // a session linked to occ[0]
        }],
        // simulate the occurrence link via sessionsByOccurrence below
      }),
    );
    // occ[0] is logged, occ[1] is not
    expect(snap.needsLogging.map((o) => o.id)).toContain(occ[1].id);
    expect(snap.needsLogging.map((o) => o.id)).not.toContain(occ[0].id);
  });

  test("explanation reads as a plain-English plan-state line", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-03",
      planInstanceId: "plan-1",
    });
    const snap = getMcatControlCenterSnapshot(
      baseInput({ occurrences: occ, today: "2026-06-03" }),
    );
    expect(snap.planState.explanation).toMatch(/Day \d+ of 70/);
    expect(snap.planState.explanation).toMatch(/Week \d+/);
  });
});
```

Note for Step 3: `mcat_sessions` carries `occurrence_id`, but the `McatSession` domain type does not. The snapshot needs the occurrence link to compute `needsLogging`. Resolve this by extending `McatSession` (in `foundation.ts`) with an optional `occurrenceId: string | null`, and have `fetchMcatSessions` (Task 8) map `r.occurrence_id` into it. Apply that small change as part of this task: add `occurrenceId?: string | null` to the `McatSession` type and set it in `fetchMcatSessions`. Update the Task 8 test data and the second snapshot test accordingly (give `s1` an `occurrenceId: occ[0].id`).

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/snapshot.test.ts`
Expected: FAIL — `Cannot find module './snapshot'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/snapshot.ts`:

```typescript
import {
  getFoundationProgress,
  getMcatSummary,
  getStudyStreak,
  type McatErrorLog,
} from "@/lib/mcat/foundation";
import { MCAT_PHASE_0_TEMPLATE } from "@/lib/mcat/phase-0-template";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type {
  McatControlCenterSnapshot,
  McatPlanState,
  McatSnapshotInput,
  McatWeeklyProgress,
} from "@/lib/mcat/types";

const TOTAL_DAYS = 70;

function isActionable(o: McatPlanOccurrence): boolean {
  return o.status === "planned" || o.status === "available";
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
    behind[0] ??
    null;
  const dayIndex = current?.template_day_index ?? null;
  const weekIndex = current?.template_week_index ?? null;
  const weekTarget =
    weekIndex != null
      ? MCAT_PHASE_0_TEMPLATE.weekly_minute_targets[weekIndex - 1] ?? null
      : null;
  const remaining = TOTAL_DAYS - completed.length - skipped.length;
  const status: McatPlanState["status"] =
    occurrences.length < TOTAL_DAYS
      ? "partial"
      : remaining <= 0
        ? "complete"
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
      status === "not_started" ? "Not started"
      : status === "partial" ? "Partially seeded"
      : status === "complete" ? "Complete"
      : "Active",
    explanation,
  };
}

function isThisWeek(dateKey: string, today: string): boolean {
  // ISO week-ish: same Monday-week. Both are local YYYY-MM-DD strings.
  const monday = (d: string) => {
    const dt = new Date(`${d}T00:00:00`);
    const day = dt.getDay();
    dt.setDate(dt.getDate() - (day === 0 ? 6 : day - 1));
    return dt.toISOString().slice(0, 10);
  };
  return monday(dateKey) === monday(today);
}

function buildWeeklyProgress(
  input: McatSnapshotInput,
  planState: McatPlanState,
): McatWeeklyProgress {
  const { occurrences, sessions, carsEntries, today } = input;
  const weekOccurrences = occurrences.filter((o) => isThisWeek(o.planned_date, today));
  const completed = weekOccurrences.filter((o) => o.status === "completed");
  const skipped = weekOccurrences.filter((o) => o.status === "skipped");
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
    daysCompleted: completed.length,
    daysSkipped: skipped.length,
    minutesDone,
    minutesTarget,
    adherencePct: minutesTarget > 0 ? Math.round((minutesDone / minutesTarget) * 100) : 0,
    accuracyThisWeek: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
    sessionsThisWeek: weekSessions.length,
    questionsThisWeek: attempted,
  };
}

// weakTopics ordering, spec §14.6.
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

// recentErrors ordering, spec §14.6.
function rankRecentErrors(errors: McatErrorLog[]): McatErrorLog[] {
  return [...errors]
    .filter((e) => !e.resolved)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .slice(0, 10);
}

export function getMcatControlCenterSnapshot(
  input: McatSnapshotInput,
): McatControlCenterSnapshot {
  const planState = buildPlanState(input);
  const weeklyProgress = buildWeeklyProgress(input, planState);

  const overdue = input.occurrences
    .filter((o) => isActionable(o) && o.planned_date < input.today)
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date));

  const loggedOccurrenceIds = new Set(
    input.sessions.map((s) => s.occurrenceId).filter((id): id is string => Boolean(id)),
  );
  const needsLogging = input.occurrences.filter(
    (o) => o.status === "completed" && !loggedOccurrenceIds.has(o.id),
  );

  const currentOccurrence =
    input.occurrences.find((o) => o.status === "in_progress") ??
    input.occurrences.find(
      (o) => isActionable(o) && o.planned_date === input.today,
    ) ??
    overdue[0] ??
    input.occurrences.find((o) => isActionable(o)) ??
    null;
  const committedTask =
    (currentOccurrence &&
      input.tasks.find(
        (t) => t.generated_from?.mcat_occurrence_id === currentOccurrence.id,
      )) ??
    null;

  const summary = getMcatSummary(
    {
      stage: "Foundation Builder",
      topics: input.topics,
      sessions: input.sessions,
      errors: input.errors,
      carsEntries: input.carsEntries,
      updatedAt: input.today,
    },
    new Date(`${input.today}T12:00:00`),
  );

  return {
    planState,
    today: {
      occurrence: currentOccurrence,
      committedTask,
      hasActiveSession: input.hasActiveSession,
      hasLoggedToday:
        input.sessions.some((s) => s.date === input.today) ||
        input.carsEntries.some((c) => c.date === input.today),
    },
    weeklyProgress,
    overdue,
    needsLogging,
    metrics: {
      foundationProgressPct: getFoundationProgress({
        stage: "Foundation Builder",
        topics: input.topics,
        sessions: input.sessions,
        errors: input.errors,
        carsEntries: input.carsEntries,
        updatedAt: input.today,
      }),
      overallAccuracy: summary.accuracy,
      streak: getStudyStreak(
        {
          stage: "Foundation Builder",
          topics: input.topics,
          sessions: input.sessions,
          errors: input.errors,
          carsEntries: input.carsEntries,
          updatedAt: input.today,
        },
        new Date(`${input.today}T12:00:00`),
      ),
      flashcardsDue: summary.flashcardsDue,
      totalMinutes: input.sessions.reduce((s, x) => s + x.minutes, 0),
    },
    weakTopics: rankWeakTopics(input),
    recentErrors: rankRecentErrors(input.errors),
  };
}
```

Note for Step 3: `getMcatSummary`, `getFoundationProgress`, and `getStudyStreak` take a `McatFoundationState`. Confirm their exact parameter shape in `foundation.ts` and pass a literal state object as shown. If `McatFoundationState` has a `stage` field with a union type, use the value the type expects (`"Foundation Builder"`).

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/snapshot.test.ts`
Expected: PASS — all four tests green.

- [ ] **Step 5: Verify the project typechecks**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcat/snapshot.ts src/lib/mcat/snapshot.test.ts src/lib/mcat/foundation.ts src/lib/mcat/repository.ts
git commit -m "feat(mcat): add getMcatControlCenterSnapshot read model"
```

---

## Task 12: Run the one-time Foundation OS decomposition

Per-user-guarded, self-verifying data migration (spec §4.5, §14.5). It reads each `mcat_foundation_states.state` blob, decomposes it, and writes the four tables. The `state` column is never modified.

- [ ] **Step 1: Capture before-counts from the live blobs**

Use the `execute_sql` MCP tool:
```sql
select
  user_id,
  coalesce(jsonb_array_length(state->'sessions'), 0) as blob_sessions,
  coalesce(jsonb_array_length(state->'errors'), 0) as blob_errors,
  coalesce(jsonb_array_length(state->'carsEntries'), 0) as blob_cars
from public.mcat_foundation_states;
```
Record the result. (At spec-writing time: the active account had 2 sessions, 4 errors, 0 CARS.)

- [ ] **Step 2: Decompose and insert, per user, guarded**

For each `user_id` from Step 1, first check the user is not already migrated:
```sql
select
  (select count(*) from public.mcat_topics where user_id = '<UID>') as topics,
  (select count(*) from public.mcat_sessions where user_id = '<UID>') as sessions,
  (select count(*) from public.mcat_errors where user_id = '<UID>') as errors,
  (select count(*) from public.mcat_cars_entries where user_id = '<UID>') as cars;
```
If all four are `0`, proceed for that user. If any are non-zero, **skip that user** — already migrated (idempotent guard).

For a user to migrate, read the blob with `execute_sql` (`select state from public.mcat_foundation_states where user_id = '<UID>'`), run it through `decomposeFoundationState` (the Task 7 function — use a short `npx tsx` scratch script or a vitest scratch test that imports the function and prints the rows), then insert with `execute_sql`. Insert topics with `on conflict (user_id, topic_id) do nothing`; insert sessions/errors/CARS as plain inserts (the user was confirmed empty above). Set every inserted `mcat_sessions.occurrence_id` to `null` (historical sessions predate plan linking).

- [ ] **Step 3: Verify after-counts reconcile**

For each migrated user:
```sql
select
  (select count(*) from public.mcat_sessions where user_id = '<UID>') as sessions,
  (select count(*) from public.mcat_errors where user_id = '<UID>') as errors,
  (select count(*) from public.mcat_cars_entries where user_id = '<UID>') as cars;
```
Expected: `sessions` / `errors` / `cars` equal the `blob_sessions` / `blob_errors` / `blob_cars` from Step 1 for that user. If any count does not reconcile, **stop** — do not proceed; investigate (spec §14.5: no silent partial migration).

- [ ] **Step 4: Confirm the blob is still intact**

```sql
select count(*) as still_has_state
from public.mcat_foundation_states where state is not null;
```
Expected: unchanged from before (`2`). The decomposition only reads `state`.

- [ ] **Step 5: Record the reconciliation result**

This task changes no source files. Record the before/after counts in the task's completion notes (for the executing-plans / subagent review trail). Nothing to commit.

---

## Task 13: Step gate

- [ ] **Step 1: Run the full verification suite**

Run: `npm test` — expected: all tests pass, including the new `decompose`, `repository`, `materialize`, and `snapshot` suites and the moved `plan` / `phase-0-template` suites.
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 2: Confirm no durable MCAT localStorage writes remain**

Run: `grep -rn "localStorage" src/lib/mcat/`
Expected: **no matches**. The Foundation OS localStorage functions were removed in Task 4; the running timer's localStorage mirror is added in Step 3 of the rebuild (the hook), not here.

- [ ] **Step 3: Confirm `get_advisors` is clean**

Use the `get_advisors` MCP tool with `type`: `security`, then `type`: `performance`. No new findings should reference MCAT objects (this step added no schema).

- [ ] **Step 4: Gate note**

If Steps 1–3 pass, Step 2 of the rebuild is complete and Step 3 (page rebuild) may begin. No commit (verification only).

---

## Self-review — spec coverage for Step 2

- §5.1 `src/lib/mcat/` modules → Tasks 2 (types), 3 (phase-0-template), 4 (foundation), 5 (plan), 7 (decompose), 8–9 (repository), 10 (materialize), 11 (snapshot).
- §5 Supabase as source of truth, localStorage dropped → Task 4 removes the persistence functions; Task 13 Step 2 verifies.
- §6 topic merge contract → `mergeTopicRows` in Task 8, tested.
- §7 materialization payload with durable identity metadata → Task 10.
- §8 `McatControlCenterSnapshot` shape + derivation rule → Tasks 2 and 11.
- §14.2 repository calls the RPCs for multi-table mutations, plain upserts for single-table → Task 9.
- §14.3 "today" via `toDateKey` only → conventions + snapshot uses the passed `today` string.
- §14.6 deterministic `weakTopics` / `recentErrors` ordering → `rankWeakTopics` / `rankRecentErrors` in Task 11.
- §4.5 / §14.5 idempotent, self-verifying, per-user-guarded decomposition; `state` retained → Tasks 7 and 12.
- §14.1 reschedule keeps `planned` status → Task 5, tested in Task 6.
- §14.8 step gate (test/typecheck/lint, no drift, no durable localStorage) → Task 13.

`McatControlCenterStatus` (loading/partial/stale/error/unauthenticated) is defined here (Task 2) but produced by the **hook** in Step 3 — the snapshot function itself is pure and total.
