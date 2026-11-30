> **Superseded (2026-11-29):** implemented by `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md` with the spec §15 revisions. Kept for history; do not execute.

# MCAT Step 4 — Completion Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the plan/occurrence completion flow — seed, start, mark-done, skip, reschedule — plus the `OverduePanel` and `NeedsLoggingPanel`, completing the "mark done now, log results later" behavior (spec §8 #8, §14.1).

**Architecture:** The occurrence mutations extend `useMcatControlCenter`, calling the Step 1 RPCs through the Step 2 repository (`rpcSeedPhase0`, `rpcStartOccurrence`, `rpcMarkDone`, `rpcSkipOccurrence`, `rpcMoveOccurrence`), with `buildOccurrenceTaskRow` for materialization. The snapshot already derives `overdue` and `needsLogging`; this step renders them and connects the actions. "Mark done" never logs a session; logging happens later from `NeedsLoggingPanel`.

**Tech Stack:** React, TypeScript, `@tanstack/react-query`, Radix UI, sonner.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 4 (and §7, §8, §14.1, §14.4).

**Depends on:** Step 3 (`docs/superpowers/plans/2026-05-22-mcat-step-3-page-rebuild.md`) — the hook, page, and `TodayCommandCard`/`LogSessionDialog` must exist.

---

## Conventions for this plan

- TDD where pure logic exists; UI/wiring tasks verify with `typecheck` + `lint`, and the final task runs a real browser check plus the §14.4 concurrency QA matrix.
- Occurrence mutations go on `useMcatControlCenter` and reuse its `runMutation` error/invalidate wrapper from Step 3.
- "Mark done" sets the occurrence `completed` and completes its task — it logs **no** session. The completed-but-unlogged occurrence appears under **Needs logging**, never under **Overdue** (spec §14.1).
- All occurrence mutations are DB-guarded against duplicates (Step 1 RPCs); the UI also disables a button while its mutation is pending — that is UX only, not the guarantee.

---

## Task 1: Preflight — verify Step 3 is in place

- [ ] **Step 1: Verify**

Run: `ls src/hooks/useMcatControlCenter.ts src/components/mcat/TodayCommandCard.tsx src/components/mcat/LogSessionDialog.tsx`
Expected: all three exist.

Run: `npm test` — expected: passes.
Run: `npm run typecheck` — expected: exits 0.

This task writes no files.

---

## Task 2: Add occurrence mutations to the hook

Extends `useMcatControlCenter` with `seedPlan`, `startOccurrence`, `markDone`, `skipOccurrence`, `moveOccurrence`.

**Files:**
- Modify: `src/hooks/useMcatControlCenter.ts`

- [ ] **Step 1: Add imports**

In `src/hooks/useMcatControlCenter.ts`, add to the existing imports:

```typescript
import {
  MCAT_PHASE_0_TEMPLATE, generateMcatPhase0PlanOccurrences,
} from "@/lib/mcat/plan";
import { buildOccurrenceTaskRow } from "@/lib/mcat/materialize";
import {
  rpcSeedPhase0, rpcStartOccurrence, rpcMarkDone, rpcSkipOccurrence,
  rpcMoveOccurrence,
} from "@/lib/mcat/repository";
```

Note: `generateMcatPhase0PlanOccurrences` and `MCAT_PHASE_0_TEMPLATE` are exported from `@/lib/mcat/plan` and `@/lib/mcat/phase-0-template` respectively — confirm the exact module for each and split the import accordingly.

- [ ] **Step 2: Add the mutations to the hook body**

Inside `useMcatControlCenter`, after `reviewTopic`, add:

```typescript
  const seedPlan = useCallback(async () => {
    if (!userId) throw new Error("Not signed in");
    const seedStartDate = toDateKey();
    const start = new Date(`${seedStartDate}T00:00:00`);
    const end = new Date(start.getTime() + 69 * 24 * 60 * 60 * 1000);
    const seedEndDate = toDateKey(end);
    // The RPC assigns plan_instance_id; generate the 70 occurrence payloads.
    const occurrences = generateMcatPhase0PlanOccurrences(seedStartDate, {
      today: seedStartDate,
      planInstanceId: null,
    }).map((o) => ({
      template_day_index: o.template_day_index,
      template_week_index: o.template_week_index,
      planned_date: o.planned_date,
      learning_type: o.learning_type,
      topic: o.topic,
      title: o.title,
      description: o.description,
      estimated_minutes: o.estimated_minutes,
      generated_from: o.generated_from,
    }));
    await runMutation("Seed Phase 0 plan", () =>
      rpcSeedPhase0({
        templateKey: MCAT_PHASE_0_TEMPLATE.template_key,
        phaseName: MCAT_PHASE_0_TEMPLATE.phase_name,
        seedStartDate,
        seedEndDate,
        totalPlannedMinutes: MCAT_PHASE_0_TEMPLATE.total_planned_minutes,
        occurrences,
      }).then(() => undefined),
    );
  }, [userId, runMutation]);

  const startOccurrence = useCallback(
    async (occurrenceId: string) => {
      if (!userId) throw new Error("Not signed in");
      const occurrence = query.data?.input.occurrences.find((o) => o.id === occurrenceId);
      if (!occurrence) throw new Error("Occurrence not found");
      const taskRow = buildOccurrenceTaskRow(occurrence) as unknown as Record<string, unknown>;
      await runMutation("Start occurrence", () =>
        rpcStartOccurrence(occurrenceId, taskRow).then(() => undefined),
      );
      // Start the running timer (spec §14.1). Best-effort topic id for display.
      const topicId =
        query.data?.input.topics.find((t) => t.title === occurrence.topic)?.id ??
        snapshot?.weakTopics[0]?.id ??
        query.data?.input.topics[0]?.id ??
        "";
      if (topicId) startTimer(topicId);
    },
    [userId, query.data, snapshot, runMutation, startTimer],
  );

  const markDone = useCallback(
    async (occurrenceId: string) => {
      if (!userId) throw new Error("Not signed in");
      await runMutation("Mark done", () =>
        rpcMarkDone(occurrenceId).then(() => undefined),
      );
      clearTimer();
    },
    [userId, runMutation, clearTimer],
  );

  const skipOccurrence = useCallback(
    async (occurrenceId: string, reason: string) => {
      if (!userId) throw new Error("Not signed in");
      if (!reason.trim()) throw new Error("A skip reason is required");
      await runMutation("Skip occurrence", () =>
        rpcSkipOccurrence(occurrenceId, reason),
      );
    },
    [userId, runMutation],
  );

  const moveOccurrence = useCallback(
    async (occurrenceId: string, newDate: string) => {
      if (!userId) throw new Error("Not signed in");
      await runMutation("Reschedule occurrence", () =>
        rpcMoveOccurrence(occurrenceId, newDate),
      );
    },
    [userId, runMutation],
  );
```

- [ ] **Step 3: Add them to the return value and the `UseMcatControlCenter` type**

In the `UseMcatControlCenter` type, add:
```typescript
  seedPlan: () => Promise<void>;
  startOccurrence: (occurrenceId: string) => Promise<void>;
  markDone: (occurrenceId: string) => Promise<void>;
  skipOccurrence: (occurrenceId: string, reason: string) => Promise<void>;
  moveOccurrence: (occurrenceId: string, newDate: string) => Promise<void>;
```
In the returned object, add `seedPlan, startOccurrence, markDone, skipOccurrence, moveOccurrence`.

- [ ] **Step 4: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useMcatControlCenter.ts
git commit -m "feat(mcat): add occurrence mutations to the control-center hook"
```

---

## Task 3: `OverduePanel`

Lists `snapshot.overdue` — overdue *study* work (spec §6, §9). Each row offers do-now / reschedule / skip. It must not show completed-but-unlogged items (those are `NeedsLoggingPanel`).

**Files:**
- Create: `src/components/mcat/OverduePanel.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/OverduePanel.tsx`. Requirements:

- Props: `{ snapshot: McatControlCenterSnapshot; hook: UseMcatControlCenter; onReschedule: (occurrenceId: string) => void; onSkip: (occurrenceId: string) => void }`.
- If `snapshot.overdue` is empty, render nothing (return `null`).
- Header: `Overdue work` with a count badge of `snapshot.overdue.length`.
- Each overdue occurrence row: title, planned date, `learning_type`; three actions — "Do now" (`hook.startOccurrence(o.id)`), "Reschedule" (`onReschedule(o.id)`), "Skip" (`onSkip(o.id)`). Reschedule/skip open dialogs owned by the page (Task 7).
- Disable a row's buttons while a mutation it triggered is pending (local pending-id `useState`).

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/OverduePanel.tsx
git commit -m "feat(mcat): add OverduePanel"
```

---

## Task 4: `NeedsLoggingPanel`

Lists `snapshot.needsLogging` — completed plan days awaiting their results log (spec §8 #8, §14.1). Distinct from overdue: this is *finished* study work that just needs its numbers entered.

**Files:**
- Create: `src/components/mcat/NeedsLoggingPanel.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/NeedsLoggingPanel.tsx`. Requirements:

- Props: `{ snapshot: McatControlCenterSnapshot; onLogResults: (occurrenceId: string) => void }`.
- If `snapshot.needsLogging` is empty, render nothing.
- Header: `Needs logging` with a count badge. A one-line explanation: "Completed study days — log what happened so progress metrics update."
- Each row: title, completed date, `learning_type`; one action — "Log results" → `onLogResults(o.id)` (the page opens `LogSessionDialog` prefilled with the occurrence; Task 7).
- Visually distinct from `OverduePanel` (e.g. a neutral/positive accent, not the overdue warning accent) — completed-but-unlogged is not unfinished work.

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/NeedsLoggingPanel.tsx
git commit -m "feat(mcat): add NeedsLoggingPanel"
```

---

## Task 5: `SkipOccurrenceDialog` and `MoveOccurrenceDialog`

**Files:**
- Create: `src/components/mcat/SkipOccurrenceDialog.tsx`
- Create: `src/components/mcat/MoveOccurrenceDialog.tsx`

- [ ] **Step 1: Build `SkipOccurrenceDialog`**

Create `src/components/mcat/SkipOccurrenceDialog.tsx`. Requirements:

- Uses `@/components/ui/dialog`.
- Props: `{ open: boolean; onOpenChange: (open: boolean) => void; onConfirm: (reason: string) => Promise<void> }`.
- A required reason textarea. The confirm button is disabled while the reason is empty or the submit promise is pending.
- On confirm: `await onConfirm(reason)`; on success close and clear the field; on failure keep open (the hook toasts).

- [ ] **Step 2: Build `MoveOccurrenceDialog`**

Create `src/components/mcat/MoveOccurrenceDialog.tsx`. Requirements:

- Uses `@/components/ui/dialog`.
- Props: `{ open: boolean; onOpenChange: (open: boolean) => void; defaultDate: string; onConfirm: (newDate: string) => Promise<void> }`.
- A date input defaulting to `defaultDate` (a `YYYY-MM-DD` string). Confirm disabled while empty or pending.
- On confirm: `await onConfirm(date)`; on success close.

- [ ] **Step 3: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 4: Commit**

```bash
git add src/components/mcat/SkipOccurrenceDialog.tsx src/components/mcat/MoveOccurrenceDialog.tsx
git commit -m "feat(mcat): add skip and reschedule occurrence dialogs"
```

---

## Task 6: `TopicDetailDialog`

A read-only topic detail view (spec §5.2) — deferred from Step 3. Shows a topic's sessions, errors, and accuracy. It needs the per-topic sessions/errors, which are on the snapshot (`snapshot` gained `topics`; add `sessions` and `errors` arrays the same way if not already present — see Step 3 Task 8/10's snapshot-extension pattern).

**Files:**
- Create: `src/components/mcat/TopicDetailDialog.tsx`
- Modify: `src/lib/mcat/types.ts`, `src/lib/mcat/snapshot.ts` (if `sessions`/`errors` not yet on the snapshot)

- [ ] **Step 1: Ensure the snapshot exposes `sessions` and `errors`**

If `McatControlCenterSnapshot` does not already include `sessions: McatSession[]` and `errors: McatErrorLog[]` (added in Step 3 if a tab needed them), add both to the type in `types.ts` and populate them in `getMcatControlCenterSnapshot` (`sessions: input.sessions`, `errors: input.errors`). Re-run `npx vitest run src/lib/mcat/snapshot.test.ts`.

- [ ] **Step 2: Build the dialog**

Create `src/components/mcat/TopicDetailDialog.tsx`. Requirements:

- Uses `@/components/ui/dialog`.
- Props: `{ open: boolean; onOpenChange: (open: boolean) => void; topicId: string | null; snapshot: McatControlCenterSnapshot }`.
- When `topicId` is set, find the topic in `snapshot.topics`; show its title/unit/status/weakness, its accuracy, the sessions filtered to `s.topicId === topicId`, and the errors filtered to `e.topicId === topicId`.
- Read-only (no mutations).

- [ ] **Step 3: Wire it into `TopicsTab`**

In `src/components/mcat/TopicsTab.tsx`, add state `const [detailTopicId, setDetailTopicId] = useState<string | null>(null)`, make each topic row open the dialog (`setDetailTopicId(topic.id)`), and render `<TopicDetailDialog open={detailTopicId != null} onOpenChange={(o) => !o && setDetailTopicId(null)} topicId={detailTopicId} snapshot={snapshot} />`.

- [ ] **Step 4: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.
Run: `npx vitest run src/lib/mcat/snapshot.test.ts` — expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/mcat/TopicDetailDialog.tsx src/components/mcat/TopicsTab.tsx src/lib/mcat/types.ts src/lib/mcat/snapshot.ts
git commit -m "feat(mcat): add TopicDetailDialog"
```

---

## Task 7: Wire the page — panels, command action, dialogs

Connects everything: render the panels, give `TodayCommandCard` its `onPrimaryAction`, and own the skip/move/log dialogs.

**Files:**
- Modify: `src/pages/McatFoundationPage.tsx`

- [ ] **Step 1: Add dialog state and the command-action handler**

In `src/pages/McatFoundationPage.tsx`, inside the component (after `const { snapshot } = mcat;`), add:

```tsx
  const [skipId, setSkipId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [logOccurrenceId, setLogOccurrenceId] = useState<string | null>(null);

  const command = snapshot.today.command;
  const todayOccurrence = snapshot.today.occurrence;

  const onPrimaryAction = async () => {
    if (command.state === "unseeded") return mcat.seedPlan();
    if (!todayOccurrence) return;
    if (command.state === "ready" || command.state === "overdue") {
      return mcat.startOccurrence(todayOccurrence.id);
    }
    if (command.state === "in_progress") {
      return mcat.markDone(todayOccurrence.id);
    }
    if (command.state === "completed_needs_logging") {
      setLogOccurrenceId(todayOccurrence.id);
    }
    // completed_logged: nothing to do — the next item is already current.
  };

  const moveOccurrence =
    [...snapshot.overdue, ...(todayOccurrence ? [todayOccurrence] : [])]
      .find((o) => o.id === moveId) ?? null;
  const logOccurrence = logOccurrenceId
    ? snapshot.needsLogging.find((o) => o.id === logOccurrenceId) ??
      (todayOccurrence?.id === logOccurrenceId ? todayOccurrence : null)
    : null;
```

- [ ] **Step 2: Render the panels and pass the handler**

In the Today tab content, change `<TodayCommandCard command={snapshot.today.command} />` to:

```tsx
        <TabsContent value="today" className="space-y-4">
          <TodayCommandCard command={command} onPrimaryAction={() => void onPrimaryAction()} />
          <OverduePanel
            snapshot={snapshot}
            hook={mcat}
            onReschedule={setMoveId}
            onSkip={setSkipId}
          />
          <NeedsLoggingPanel snapshot={snapshot} onLogResults={setLogOccurrenceId} />
          <WeeklyProgressCard weekly={snapshot.weeklyProgress} />
        </TabsContent>
```

Add the imports for `OverduePanel` and `NeedsLoggingPanel` at the top.

- [ ] **Step 3: Render the dialogs**

Before the final `</div>` of the page, add:

```tsx
      <SkipOccurrenceDialog
        open={skipId != null}
        onOpenChange={(o) => !o && setSkipId(null)}
        onConfirm={async (reason) => {
          if (skipId) await mcat.skipOccurrence(skipId, reason);
          setSkipId(null);
        }}
      />
      <MoveOccurrenceDialog
        open={moveId != null}
        onOpenChange={(o) => !o && setMoveId(null)}
        defaultDate={moveOccurrence?.planned_date ?? snapshot.planState.seedStartDate ?? ""}
        onConfirm={async (newDate) => {
          if (moveId) await mcat.moveOccurrence(moveId, newDate);
          setMoveId(null);
        }}
      />
      <LogSessionDialog
        open={logOccurrence != null}
        onOpenChange={(o) => !o && setLogOccurrenceId(null)}
        topics={snapshot.topics}
        prefill={
          logOccurrence
            ? {
                topicId:
                  snapshot.topics.find((t) => t.title === logOccurrence.topic)?.id ??
                  snapshot.topics[0]?.id ??
                  "",
                minutes: logOccurrence.estimated_minutes,
                occurrenceId: logOccurrence.id,
              }
            : null
        }
        onSubmit={async (input) => {
          await mcat.logSession(input);
          setLogOccurrenceId(null);
        }}
      />
```

Add imports for `SkipOccurrenceDialog`, `MoveOccurrenceDialog`, and `LogSessionDialog`.

- [ ] **Step 4: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/pages/McatFoundationPage.tsx
git commit -m "feat(mcat): wire completion flow into the MCAT page"
```

---

## Task 8: Concurrency QA matrix (spec §14.4)

Behavioral verification deferred from Plan 1 and required by spec §14.4. Run against a signed-in dev session (`npm run dev`) on `/mcat`, plus `execute_sql` checks.

- [ ] **Step 1: Double-click "Start today"**

With an unstarted current occurrence, double-click the Today command's primary action quickly. Then `execute_sql`:
```sql
select count(*) from public.universal_tasks where mcat_occurrence_id is not null;
```
Expected: at most one task per occurrence — the count does not exceed the number of started occurrences. The `universal_tasks_user_mcat_occurrence_idx` unique index guarantees this.

- [ ] **Step 2: Two tabs start the same occurrence**

Open `/mcat` in two tabs, start the same occurrence in each. Expected: one task, no error visible beyond at most a benign refetch; the occurrence ends `in_progress` with one `linked_task_id`.

- [ ] **Step 3: Log results twice for one occurrence**

From `NeedsLoggingPanel`, log results for a completed occurrence; then attempt to log again for the same occurrence (it should have left the list — force it by reopening before refetch). Expected: the second `rpcLogSession` is rejected by `mcat_sessions_occurrence_unique_idx`; the hook shows a `toast.error`; no second session row is created.

- [ ] **Step 4: Reseed while the plan exists**

With a seeded plan, trigger seed again (the command shows a non-`unseeded` state, so this is a direct `mcat.seedPlan()` check — invoke from the browser console or temporarily expose it). `execute_sql`:
```sql
select count(*) from public.mcat_plan_occurrences;
```
Expected: still exactly 70 — `mcat_seed_phase0` inserts only missing days and never creates a second active instance.

- [ ] **Step 5: Mark done, then verify needs-logging and metrics**

Start an occurrence, then "Mark done". Expected: the occurrence moves to `NeedsLoggingPanel` (not `OverduePanel`); the linked task is `done`; no session was logged yet. Then "Log results" → metrics update after refetch.

- [ ] **Step 6: Reschedule keeps the occurrence actionable**

Reschedule an overdue occurrence to a future date. Expected: it leaves `OverduePanel`; `execute_sql` shows its `status = 'planned'`, the new `planned_date`, and `moved_from_date` set; the linked task's `due_date` matches the new date.

- [ ] **Step 7: Record the QA results**

No files change — record pass/fail for each case in the task notes. Any failure blocks the step gate.

---

## Task 9: Step gate

- [ ] **Step 1: Static verification**

Run: `npm test` — expected: passes.
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 2: Manual browser check**

`npm run dev`, `/mcat`, signed in. Confirm the full loop: seed (if unseeded) → start today → mark done → the day appears under Needs logging → log results → metrics and weekly progress update; overdue days appear in `OverduePanel` and reschedule/skip work.

- [ ] **Step 3: Advisors**

`get_advisors` (`security`, then `performance`) — no new MCAT findings.

- [ ] **Step 4: Gate note**

If Steps 1–3 and Task 8 pass, Step 4 is complete and Step 5 (AI export) may begin. No commit.

---

## Self-review — spec coverage for Step 4

- §8 #8 mark-done / log-later: `markDone` logs no session; `NeedsLoggingPanel` surfaces the completed-but-unlogged day; "Log results" opens `LogSessionDialog` with the occurrence prefilled → `logSession` with `occurrence_id` → metrics update → Tasks 2, 4, 7.
- §6 overdue surfaced with a count and do-now/reschedule/skip → `OverduePanel`, Task 3.
- §14.1 needs-logging is distinct from overdue → separate panels, Tasks 3–4.
- §7 materialization: `startOccurrence` builds the task row and calls `rpcStartOccurrence` → Task 2.
- §14.1 reschedule keeps the occurrence actionable → `moveOccurrence` → the Step 1 `mcat_move_occurrence` RPC; verified in Task 8 Step 6.
- §5.2 `OverduePanel`, `NeedsLoggingPanel`, `SkipOccurrenceDialog`, `MoveOccurrenceDialog`, `TopicDetailDialog` → Tasks 3–6.
- §14.4 concurrency QA matrix → Task 8 (the cases Plan 1 deferred here).
- §14.8 step gate → Task 9.

Step 5 wires the snapshot into the AI export and fills the prompt templates with real data.
