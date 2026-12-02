> **Superseded (2026-11-29):** implemented by `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md` with the spec §15 revisions. Kept for history; do not execute.

# MCAT Step 3 — Page Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the MCAT page on the data service — `useMcatControlCenter` (read side + Foundation-OS mutations + status), a thin page shell, and focused components under `src/components/mcat/`, all consuming `getMcatControlCenterSnapshot`.

**Architecture:** The hook loads raw data through `repository.ts` with React Query (`QueryClient` is already provided app-wide by `TRPCProvider`), runs `getMcatControlCenterSnapshot`, and exposes `{ snapshot, status, ... }` plus Foundation-OS mutations. The page renders the snapshot through small components; no component re-derives MCAT truth. The running timer keeps a localStorage mirror for instant resume; its durable store is Supabase (spec §3 decision 6). The plan/occurrence completion flow — `OverduePanel`, `NeedsLoggingPanel`, seed/start/mark-done/skip/move — is Step 4, not here.

**Tech Stack:** React, TypeScript, `@tanstack/react-query`, Radix UI, vitest, sonner (toasts).

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 3 (and §5.2, §8, §14.7).

**Depends on:** Step 2 (`docs/superpowers/plans/2026-05-22-mcat-step-2-data-service.md`) — `src/lib/mcat/` (repository, snapshot, types, materialize) must exist.

---

## Conventions for this plan

- TDD where there is pure logic to test (the status helper, the timer mirror). UI components verify with `npm run typecheck` + `npm run lint`; the §14.8 gate also runs the dev server for a manual check (final task).
- New components live in `src/components/mcat/`. The page is `src/pages/McatFoundationPage.tsx` (currently the Step 2 placeholder).
- The hook returns the snapshot; **components never call the repository or re-run the snapshot** — they receive props derived from `snapshot`.
- The legacy page (pre–Step 2, in git history at commit before "replace legacy page with rebuild placeholder") is the reference for visual layout and form fields when rebuilding the tabs. View it with `git show <legacy-commit>:src/pages/McatFoundationPage.tsx`.
- Mutations show errors with `toast.error(...)` from `sonner` and never leave the UI claiming success on failure (spec §14.7).
- This step wires the **Foundation-OS** mutations (log session, add error, add CARS, SRS review, timer). The **plan/occurrence** actions (start/mark-done/skip/move/seed) render as disabled affordances here and are wired in Step 4.

---

## Task 1: Preflight — verify Step 2 data service exists

- [ ] **Step 1: Verify the modules and exports**

Run: `ls src/lib/mcat/`
Expected: `types.ts`, `foundation.ts`, `phase-0-template.ts`, `plan.ts`, `repository.ts`, `snapshot.ts`, `materialize.ts`, `decompose.ts` (plus test files).

Run: `npx vitest run src/lib/mcat/`
Expected: all Step 2 suites pass.

Run: `npm run typecheck`
Expected: exits 0.

This task writes no files.

---

## Task 2: Timer localStorage mirror

The running timer's durable store is Supabase (`mcat_foundation_states.active_session`). localStorage holds an instant-resume mirror so a reload paints the timer immediately before the network round-trip (spec §3 decision 6).

**Files:**
- Create: `src/lib/mcat/active-session-mirror.ts`
- Test: `src/lib/mcat/active-session-mirror.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/active-session-mirror.test.ts`:

```typescript
import { describe, expect, test, beforeEach } from "vitest";
import {
  readActiveSessionMirror,
  writeActiveSessionMirror,
} from "./active-session-mirror";

describe("active-session mirror", () => {
  beforeEach(() => localStorage.clear());

  test("round-trips a session", () => {
    const session = {
      topicId: "t1", elapsedMs: 1000, isRunning: true,
      lastResumedAt: 123, startedAt: 100,
    };
    writeActiveSessionMirror(session);
    expect(readActiveSessionMirror()).toEqual(session);
  });

  test("clearing writes null", () => {
    writeActiveSessionMirror({
      topicId: "t1", elapsedMs: 0, isRunning: false,
      lastResumedAt: null, startedAt: 1,
    });
    writeActiveSessionMirror(null);
    expect(readActiveSessionMirror()).toBeNull();
  });

  test("a corrupt mirror value reads as null, never throws", () => {
    localStorage.setItem("lifeee:mcat-active-session:v2", "{not json");
    expect(readActiveSessionMirror()).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/active-session-mirror.test.ts`
Expected: FAIL — `Cannot find module './active-session-mirror'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/active-session-mirror.ts`:

```typescript
import { normalizeActiveMcatSession, type ActiveMcatSession } from "@/lib/mcat/foundation";

const MIRROR_KEY = "lifeee:mcat-active-session:v2";

// Instant-resume mirror only — Supabase mcat_foundation_states.active_session
// is the durable store (spec §3 decision 6).
export function readActiveSessionMirror(): ActiveMcatSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(MIRROR_KEY);
  if (!raw) return null;
  try {
    return normalizeActiveMcatSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeActiveSessionMirror(session: ActiveMcatSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.localStorage.removeItem(MIRROR_KEY);
    return;
  }
  window.localStorage.setItem(MIRROR_KEY, JSON.stringify(session));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/active-session-mirror.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/active-session-mirror.ts src/lib/mcat/active-session-mirror.test.ts
git commit -m "feat(mcat): add running-timer localStorage mirror"
```

---

## Task 3: The status helper

A pure function deriving `McatControlCenterStatus` from the query state (spec §14.7). Extracted so it is unit-testable.

**Files:**
- Create: `src/lib/mcat/control-center-status.ts`
- Test: `src/lib/mcat/control-center-status.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/control-center-status.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { deriveMcatStatus } from "./control-center-status";

describe("deriveMcatStatus (spec §14.7)", () => {
  const ok = { hasUser: true, isPending: false, isError: false, hasData: true, failedNonCritical: [] as string[] };

  test("no user -> unauthenticated", () => {
    expect(deriveMcatStatus({ ...ok, hasUser: false })).toBe("unauthenticated");
  });
  test("first load with no data -> loading", () => {
    expect(deriveMcatStatus({ ...ok, isPending: true, hasData: false })).toBe("loading");
  });
  test("critical fetch failed, no usable data -> error", () => {
    expect(deriveMcatStatus({ ...ok, isError: true, hasData: false })).toBe("error");
  });
  test("refetch failed but cached data present -> stale", () => {
    expect(deriveMcatStatus({ ...ok, isError: true, hasData: true })).toBe("stale");
  });
  test("non-critical fetch failed -> partial", () => {
    expect(deriveMcatStatus({ ...ok, failedNonCritical: ["sessions"] })).toBe("partial");
  });
  test("all good -> ready", () => {
    expect(deriveMcatStatus(ok)).toBe("ready");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/control-center-status.test.ts`
Expected: FAIL — `Cannot find module './control-center-status'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/control-center-status.ts`:

```typescript
import type { McatControlCenterStatus } from "@/lib/mcat/types";

export type McatStatusInput = {
  hasUser: boolean;
  isPending: boolean;
  isError: boolean;
  hasData: boolean;
  failedNonCritical: string[];
};

// Spec §14.7: a failed query is never presented as a clean snapshot.
export function deriveMcatStatus(input: McatStatusInput): McatControlCenterStatus {
  if (!input.hasUser) return "unauthenticated";
  if (input.isError) return input.hasData ? "stale" : "error";
  if (input.isPending && !input.hasData) return "loading";
  if (input.failedNonCritical.length > 0) return "partial";
  return "ready";
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/control-center-status.test.ts`
Expected: PASS — all six cases green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/control-center-status.ts src/lib/mcat/control-center-status.test.ts
git commit -m "feat(mcat): add control-center status helper"
```

---

## Task 4: The `useMcatControlCenter` hook

Loads raw data with React Query, assembles the snapshot, exposes `status`, and provides the Foundation-OS mutations (log session, add error, add CARS, SRS review, timer). Plan/occurrence mutations are Step 4.

**Files:**
- Create: `src/hooks/useMcatControlCenter.ts`

- [ ] **Step 1: Write the hook**

Create `src/hooks/useMcatControlCenter.ts`:

```typescript
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { toDateKey } from "@/lib/date-helpers";
import { MCAT_PHASE_0_TEMPLATE_KEY } from "@/lib/mcat/phase-0-template";
import {
  fetchMcatTopics, fetchMcatSessions, fetchMcatErrors, fetchMcatCarsEntries,
  fetchMcatFoundationMeta, fetchActiveMcatPlanInstance, fetchMcatPlanOccurrences,
  fetchMcatTasks, rpcLogSession, insertMcatError, setMcatErrorResolved,
  insertMcatCarsEntry, upsertMcatTopicProgress, saveMcatActiveSession,
} from "@/lib/mcat/repository";
import { getMcatControlCenterSnapshot } from "@/lib/mcat/snapshot";
import { deriveMcatStatus } from "@/lib/mcat/control-center-status";
import {
  readActiveSessionMirror, writeActiveSessionMirror,
} from "@/lib/mcat/active-session-mirror";
import {
  applyMcatSrsReview, activeSessionElapsedMs, type ActiveMcatSession,
  type McatSrsRating, type McatTopic,
} from "@/lib/mcat/foundation";
import type { McatControlCenterSnapshot, McatControlCenterStatus, McatSnapshotInput } from "@/lib/mcat/types";

type RawData = {
  input: Omit<McatSnapshotInput, "today" | "hasActiveSession">;
  failedNonCritical: string[];
};

async function loadRawData(userId: string): Promise<RawData> {
  // Critical fetches (plan instance, occurrences, topics) reject the query;
  // non-critical (sessions, errors, CARS, tasks) are captured, not thrown.
  const planInstance = await fetchActiveMcatPlanInstance(userId, MCAT_PHASE_0_TEMPLATE_KEY);
  const occurrences = planInstance
    ? await fetchMcatPlanOccurrences(userId, planInstance.id)
    : [];
  const topics = await fetchMcatTopics(userId);

  const failedNonCritical: string[] = [];
  const safe = async <T,>(label: string, p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch {
      failedNonCritical.push(label);
      return fallback;
    }
  };
  const [sessions, errors, carsEntries, tasks] = await Promise.all([
    safe("sessions", fetchMcatSessions(userId), []),
    safe("errors", fetchMcatErrors(userId), []),
    safe("cars", fetchMcatCarsEntries(userId), []),
    safe("tasks", fetchMcatTasks(userId), []),
  ]);

  return {
    input: { topics, sessions, errors, carsEntries, planInstance, occurrences, tasks },
    failedNonCritical,
  };
}

export type UseMcatControlCenter = {
  status: McatControlCenterStatus;
  snapshot: McatControlCenterSnapshot | null;
  failedQueries: string[];
  activeSession: ActiveMcatSession | null;
  refetch: () => void;
  // Foundation-OS mutations
  logSession: (input: LogSessionInput) => Promise<void>;
  addError: (input: { topicId: string; type: string; note: string }) => Promise<void>;
  resolveError: (errorId: string, resolved: boolean) => Promise<void>;
  addCarsEntry: (input: AddCarsInput) => Promise<void>;
  reviewTopic: (topicId: string, rating: McatSrsRating) => Promise<void>;
  startTimer: (topicId: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  clearTimer: () => void;
};

export type LogSessionInput = {
  topicId: string;
  occurrenceId: string | null;
  minutes: number;
  questionsAttempted: number;
  questionsCorrect: number;
  confidenceBefore: number | null;
  confidenceAfter: number | null;
  mistakeTypes: string[];
  notes: string;
  flashcardsMade: number;
  nextStatus: McatTopic["status"];
};

export type AddCarsInput = {
  passages: number;
  questionsAttempted: number;
  questionsCorrect: number;
  errorTypes: string[];
  minutes: number;
};

export function useMcatControlCenter(): UseMcatControlCenter {
  const { userId } = useSupabaseSession();
  const queryClient = useQueryClient();
  const today = useMemo(() => toDateKey(), []);
  const queryKey = useMemo(() => ["mcat-control-center", userId] as const, [userId]);

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    queryFn: () => loadRawData(userId as string),
    staleTime: 30_000,
  });

  // Running timer: localStorage mirror for instant paint, Supabase authoritative.
  const [activeSession, setActiveSession] = useState<ActiveMcatSession | null>(
    () => readActiveSessionMirror(),
  );
  const reconciledFor = useRef<string | null>(null);
  useEffect(() => {
    // On first successful load, Supabase wins; reconcile the mirror to it.
    if (!userId || query.data === undefined) return;
    if (reconciledFor.current === userId) return;
    reconciledFor.current = userId;
    void fetchMcatFoundationMeta(userId).then((meta) => {
      setActiveSession(meta.activeSession);
      writeActiveSessionMirror(meta.activeSession);
    }).catch(() => {/* keep the local mirror */});
  }, [userId, query.data]);

  const persistTimer = useCallback(
    (next: ActiveMcatSession | null) => {
      setActiveSession(next);
      writeActiveSessionMirror(next);
      if (userId) {
        void saveMcatActiveSession(userId, next).catch(() => {
          toast.error("MCAT timer did not sync — it is saved locally.");
        });
      }
    },
    [userId],
  );

  const snapshot = useMemo<McatControlCenterSnapshot | null>(() => {
    if (!query.data) return null;
    return getMcatControlCenterSnapshot({
      ...query.data.input,
      today,
      hasActiveSession: Boolean(activeSession),
    });
  }, [query.data, today, activeSession]);

  const status = deriveMcatStatus({
    hasUser: Boolean(userId),
    isPending: query.isPending,
    isError: query.isError,
    hasData: query.data !== undefined,
    failedNonCritical: query.data?.failedNonCritical ?? [],
  });

  const refetch = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const runMutation = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      try {
        await fn();
        await queryClient.invalidateQueries({ queryKey });
      } catch (error) {
        toast.error(`${label} failed: ${error instanceof Error ? error.message : "unknown error"}`);
        throw error;
      }
    },
    [queryClient, queryKey],
  );

  const logSession = useCallback(
    async (input: LogSessionInput) => {
      if (!userId) throw new Error("Not signed in");
      const topic = snapshot?.weakTopics.find((t) => t.id === input.topicId)
        ?? query.data?.input.topics.find((t) => t.id === input.topicId);
      const attempted = Math.max(0, Math.floor(input.questionsAttempted));
      const correct = Math.min(Math.max(0, Math.floor(input.questionsCorrect)), attempted);
      const accuracy = attempted > 0 ? correct / attempted : 0;
      const topicRow = {
        topic_id: input.topicId,
        status: input.nextStatus,
        weakness: Math.max(1, (topic?.weakness ?? 4) + (accuracy < 0.6 ? 1 : -0.5)),
        retest_urgency: Math.min(10, (topic?.retestUrgency ?? 2) + (accuracy < 0.7 ? 1 : 0)),
        questions_attempted: (topic?.questionsAttempted ?? 0) + attempted,
        questions_correct: (topic?.questionsCorrect ?? 0) + correct,
        explanation_confidence: input.confidenceAfter ?? topic?.explanationConfidence ?? 3,
        retest_success: topic?.retestSuccess ?? 0,
        flashcards_due: (topic?.flashcardsDue ?? 0) + Math.max(0, input.flashcardsMade),
        last_reviewed: today,
        last_retested: topic?.lastRetested ?? null,
        next_review_date: topic?.nextReviewDate ?? null,
        interval_days: topic?.intervalDays ?? 0,
        ease_factor: topic?.easeFactor ?? 2.5,
        last_reviewed_at: topic?.lastReviewedAt ?? null,
      };
      const sessionRow = {
        id: crypto.randomUUID(),
        occurrence_id: input.occurrenceId,
        date: today,
        topic_id: input.topicId,
        minutes: Math.max(0, Math.floor(input.minutes)),
        questions_attempted: attempted,
        questions_correct: correct,
        confidence_before: input.confidenceBefore,
        confidence_after: input.confidenceAfter,
        mistake_types: input.mistakeTypes,
        notes: input.notes,
        flashcards_made: Math.max(0, Math.floor(input.flashcardsMade)),
        created_at: new Date().toISOString(),
      };
      await runMutation("Log session", () =>
        rpcLogSession(sessionRow, topicRow).then(() => undefined),
      );
    },
    [userId, snapshot, query.data, today, runMutation],
  );

  const addError = useCallback(
    async (input: { topicId: string; type: string; note: string }) => {
      if (!userId) throw new Error("Not signed in");
      await runMutation("Add error", () =>
        insertMcatError({ userId, date: today, ...input }),
      );
    },
    [userId, today, runMutation],
  );

  const resolveError = useCallback(
    async (errorId: string, resolved: boolean) => {
      if (!userId) throw new Error("Not signed in");
      await runMutation("Resolve error", () =>
        setMcatErrorResolved(userId, errorId, resolved),
      );
    },
    [userId, runMutation],
  );

  const addCarsEntry = useCallback(
    async (input: AddCarsInput) => {
      if (!userId) throw new Error("Not signed in");
      await runMutation("Add CARS entry", () =>
        insertMcatCarsEntry({ userId, date: today, ...input }),
      );
    },
    [userId, today, runMutation],
  );

  const reviewTopic = useCallback(
    async (topicId: string, rating: McatSrsRating) => {
      if (!userId) throw new Error("Not signed in");
      const topic = query.data?.input.topics.find((t) => t.id === topicId);
      if (!topic) throw new Error("Topic not found");
      const next = applyMcatSrsReview(topic, rating, today);
      const topicRow = {
        topic_id: next.id, status: next.status, weakness: next.weakness,
        retest_urgency: next.retestUrgency, questions_attempted: next.questionsAttempted,
        questions_correct: next.questionsCorrect,
        explanation_confidence: next.explanationConfidence,
        retest_success: next.retestSuccess, flashcards_due: next.flashcardsDue,
        last_reviewed: next.lastReviewed, last_retested: next.lastRetested,
        next_review_date: next.nextReviewDate, interval_days: next.intervalDays,
        ease_factor: next.easeFactor, last_reviewed_at: next.lastReviewedAt,
      };
      await runMutation("Review topic", () => upsertMcatTopicProgress(userId, topicRow));
    },
    [userId, query.data, today, runMutation],
  );

  const startTimer = useCallback((topicId: string) => {
    persistTimer({
      topicId, elapsedMs: 0, isRunning: true,
      lastResumedAt: Date.now(), startedAt: Date.now(),
    });
  }, [persistTimer]);

  const pauseTimer = useCallback(() => {
    setActiveSession((current) => {
      if (!current || !current.isRunning) return current;
      const next: ActiveMcatSession = {
        ...current, elapsedMs: activeSessionElapsedMs(current),
        isRunning: false, lastResumedAt: null,
      };
      writeActiveSessionMirror(next);
      if (userId) void saveMcatActiveSession(userId, next).catch(() => undefined);
      return next;
    });
  }, [userId]);

  const resumeTimer = useCallback(() => {
    setActiveSession((current) => {
      if (!current || current.isRunning) return current;
      const next: ActiveMcatSession = {
        ...current, isRunning: true, lastResumedAt: Date.now(),
      };
      writeActiveSessionMirror(next);
      if (userId) void saveMcatActiveSession(userId, next).catch(() => undefined);
      return next;
    });
  }, [userId]);

  const clearTimer = useCallback(() => persistTimer(null), [persistTimer]);

  return {
    status, snapshot, failedQueries: query.data?.failedNonCritical ?? [],
    activeSession, refetch,
    logSession, addError, resolveError, addCarsEntry, reviewTopic,
    startTimer, pauseTimer, resumeTimer, clearTimer,
  };
}
```

Note: confirm `McatSrsRating` is exported from `@/lib/mcat/foundation` (it was in the original `mcat-foundation.ts`). If `applyMcatSrsReview`'s signature differs, adapt the `reviewTopic` call.

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useMcatControlCenter.ts
git commit -m "feat(mcat): add useMcatControlCenter hook (read side + Foundation mutations)"
```

---

## Task 5: `PlanStateCard`

Renders `snapshot.planState` — the plain-English plan-state explanation (spec §1, §8).

**Files:**
- Create: `src/components/mcat/PlanStateCard.tsx`

- [ ] **Step 1: Write the component**

Create `src/components/mcat/PlanStateCard.tsx`:

```tsx
import type { McatPlanState } from "@/lib/mcat/types";

export function PlanStateCard({ planState }: { planState: McatPlanState }) {
  const pct =
    planState.totalDays > 0
      ? Math.round((planState.daysCompleted / planState.totalDays) * 100)
      : 0;
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">Phase 0 plan</h2>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {planState.statusLabel}
        </span>
      </div>
      <p className="mt-2 text-sm text-foreground">{planState.explanation}</p>
      {planState.seeded ? (
        <>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
            <span>{planState.daysCompleted} done</span>
            <span>{planState.daysBehind} behind</span>
            <span>{planState.daysRemaining} left</span>
          </div>
        </>
      ) : null}
    </section>
  );
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0 (the component is not yet imported; this checks it in isolation).

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/PlanStateCard.tsx
git commit -m "feat(mcat): add PlanStateCard"
```

---

## Task 6: `WeeklyProgressCard`

Renders `snapshot.weeklyProgress` — plan adherence + performance (spec §5, §8).

**Files:**
- Create: `src/components/mcat/WeeklyProgressCard.tsx`

- [ ] **Step 1: Write the component**

Create `src/components/mcat/WeeklyProgressCard.tsx`:

```tsx
import type { McatWeeklyProgress } from "@/lib/mcat/types";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold text-foreground">{value}</div>
    </div>
  );
}

export function WeeklyProgressCard({ weekly }: { weekly: McatWeeklyProgress }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">This week</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label="Plan days"
          value={`${weekly.daysCompleted}/${weekly.daysScheduled}`}
        />
        <Stat
          label="Minutes"
          value={`${weekly.minutesDone}/${weekly.minutesTarget}`}
        />
        <Stat label="Adherence" value={`${weekly.adherencePct}%`} />
        <Stat
          label="Accuracy"
          value={
            weekly.questionsThisWeek > 0 ? `${weekly.accuracyThisWeek}%` : "—"
          }
        />
      </div>
    </section>
  );
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/WeeklyProgressCard.tsx
git commit -m "feat(mcat): add WeeklyProgressCard"
```

---

## Task 7: `TodayCommandCard` (display)

Renders `snapshot.today.command` — today's MCAT work (spec §4, §8). The primary-action button is shown but inert here; Step 4 wires the plan/occurrence actions. It accepts an optional `onPrimaryAction` so Step 4 can pass a handler without changing this component.

**Files:**
- Create: `src/components/mcat/TodayCommandCard.tsx`

- [ ] **Step 1: Write the component**

Create `src/components/mcat/TodayCommandCard.tsx`:

```tsx
import type { McatTodayCommand } from "@/lib/mcat/types";

export function TodayCommandCard({
  command,
  onPrimaryAction,
}: {
  command: McatTodayCommand;
  onPrimaryAction?: () => void;
}) {
  return (
    <section className="rounded-xl border border-primary/25 bg-primary/5 p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-primary">
        Today's MCAT command
      </div>
      <h2 className="mt-1 text-base font-semibold text-foreground">
        {command.label}
      </h2>
      {command.description ? (
        <p className="mt-1 text-sm text-muted-foreground">{command.description}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {command.topic ? <span>Topic: {command.topic}</span> : null}
        {command.learningType ? <span>{command.learningType}</span> : null}
        {command.estimatedMinutes != null ? (
          <span>{command.estimatedMinutes} min</span>
        ) : null}
      </div>
      <button
        type="button"
        className="btn-primary mt-3"
        onClick={onPrimaryAction}
        disabled={!onPrimaryAction}
        title={onPrimaryAction ? undefined : "Wired in the completion-flow step"}
      >
        {command.primaryAction}
      </button>
    </section>
  );
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/TodayCommandCard.tsx
git commit -m "feat(mcat): add TodayCommandCard display"
```

---

## Task 8: Rebuild `TopicsTab`

The topic list + log-session and add-error forms, consuming the hook. Refactor of the legacy `TopicsTab` (consult the legacy page via git, per Conventions).

**Files:**
- Create: `src/components/mcat/TopicsTab.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/TopicsTab.tsx`. Requirements — the engineer rebuilds the legacy `TopicsTab` UI with these exact data bindings:

- Props: `{ snapshot: McatControlCenterSnapshot; hook: UseMcatControlCenter }` (import the types from `@/lib/mcat/types` and `@/hooks/useMcatControlCenter`).
- Topic list: render `snapshot.weakTopics` plus the full topic set. The full topic set is not on the snapshot — add a `topics: McatTopic[]` field to `McatControlCenterSnapshot` (in `types.ts`) and populate it in `snapshot.ts` (`topics: input.topics`), so the tab does not reach past the snapshot. Re-run `npx vitest run src/lib/mcat/snapshot.test.ts` after that change.
- Each topic row shows: title, unit, `status`, `weakness`, accuracy (`questionsCorrect`/`questionsAttempted`). Use the legacy `statusBadge` / `priorityClass` styling.
- "Log session" opens `LogSessionDialog` (Task 9) prefilled with the selected topic; on submit it calls `hook.logSession({...})`.
- "Add error" form (topic select, error-type select, note) calls `hook.addError({ topicId, type, note })`.
- SRS retest buttons (ratings 1–4) call `hook.reviewTopic(topicId, rating)`.
- Every mutation call is `await`ed inside an `async` handler; the hook already surfaces failures via toast — the tab only needs to disable the control while the promise is pending (local `useState` boolean).

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.
Run: `npx vitest run src/lib/mcat/snapshot.test.ts` — expected: PASS (after adding `topics` to the snapshot).

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/TopicsTab.tsx src/lib/mcat/snapshot.ts src/lib/mcat/types.ts
git commit -m "feat(mcat): rebuild TopicsTab on the control-center hook"
```

---

## Task 9: `LogSessionDialog`

The session-logging dialog used by `TopicsTab` (and, in Step 4, by the "log results later" flow).

**Files:**
- Create: `src/components/mcat/LogSessionDialog.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/LogSessionDialog.tsx`. Requirements:

- Use the Radix dialog wrapper at `@/components/ui/dialog` (the same one the legacy `LogSessionDialog` used).
- Props: `{ open: boolean; onOpenChange: (open: boolean) => void; topics: McatTopic[]; prefill: { topicId: string; minutes: number; occurrenceId: string | null } | null; onSubmit: (input: LogSessionInput) => Promise<void> }`.
- Fields: topic select, minutes, questions attempted, questions correct, confidence before/after (1–10, may be left blank → submit `null`), mistake types (multi-select from `MCAT_ERROR_TYPES`), notes, flashcards made.
- `nextStatus` is derived from the form exactly as the legacy `nextStatusAfterSession` did — copy that helper into this file.
- On submit: call `onSubmit(input)`; on success close the dialog; on failure keep it open (the hook already toasts).
- Clamp `questionsCorrect` to `questionsAttempted` before calling `onSubmit`.

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/LogSessionDialog.tsx
git commit -m "feat(mcat): add LogSessionDialog"
```

---

## Task 10: Rebuild `CarsTab`

**Files:**
- Create: `src/components/mcat/CarsTab.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/CarsTab.tsx`. Refactor of the legacy `CarsTab`:

- Props: `{ snapshot: McatControlCenterSnapshot; hook: UseMcatControlCenter }`.
- "Add CARS entry" form (passages, questions attempted/correct, error types from `CARS_ERROR_TYPES`, minutes) calls `hook.addCarsEntry({...})`.
- Show this week's CARS count from `snapshot.weeklyProgress` and the legacy CARS accuracy summary derived from the snapshot's CARS data — add `carsEntries: CarsEntry[]` to `McatControlCenterSnapshot` and populate it in `snapshot.ts` if the tab needs the raw list, the same way `topics` was added in Task 8.
- Clamp `questionsCorrect ≤ questionsAttempted`.

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.
Run: `npx vitest run src/lib/mcat/snapshot.test.ts` — expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/CarsTab.tsx src/lib/mcat/snapshot.ts src/lib/mcat/types.ts
git commit -m "feat(mcat): rebuild CarsTab on the control-center hook"
```

---

## Task 11: Rebuild `ReviewTab`

**Files:**
- Create: `src/components/mcat/ReviewTab.tsx`

- [ ] **Step 1: Build the component**

Create `src/components/mcat/ReviewTab.tsx`. Refactor of the legacy `ReviewTab`:

- Props: `{ snapshot: McatControlCenterSnapshot }`.
- Show `snapshot.metrics` (foundation progress, accuracy, streak, flashcards due), `snapshot.weeklyProgress`, `snapshot.weakTopics`, and `snapshot.recentErrors`.
- The "Copy ChatGPT tutor prompt" / "Copy weekly review prompt" buttons stay, copying the legacy `MCAT_TUTOR_PROMPT` / `MCAT_WEEKLY_REVIEW_PROMPT` constants for now. **Wiring real snapshot data into those prompts is Step 5 (AI export)** — leave a `// Step 5 fills these with snapshot data` comment so it is not forgotten.
- Use the legacy weekly-accuracy chart if practical (it reads `getWeeklyAccuracySeries`, which is pure and still available in `@/lib/mcat/foundation`); otherwise a simple metrics list is acceptable for this step.

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/ReviewTab.tsx
git commit -m "feat(mcat): rebuild ReviewTab on the control-center snapshot"
```

---

## Task 12: Rebuild the page shell

`McatFoundationPage.tsx` becomes the thin shell: header, status badge (spec §14.7), tabs. It renders the cards and tabs; it owns no MCAT logic.

**Files:**
- Overwrite: `src/pages/McatFoundationPage.tsx`

- [ ] **Step 1: Write the page**

Overwrite `src/pages/McatFoundationPage.tsx`:

```tsx
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMcatControlCenter } from "@/hooks/useMcatControlCenter";
import { PlanStateCard } from "@/components/mcat/PlanStateCard";
import { TodayCommandCard } from "@/components/mcat/TodayCommandCard";
import { WeeklyProgressCard } from "@/components/mcat/WeeklyProgressCard";
import { TopicsTab } from "@/components/mcat/TopicsTab";
import { CarsTab } from "@/components/mcat/CarsTab";
import { ReviewTab } from "@/components/mcat/ReviewTab";

const STATUS_LABEL: Record<string, string> = {
  unauthenticated: "Log in to sync",
  loading: "Loading…",
  ready: "Synced",
  partial: "Partly loaded",
  stale: "Showing cached data",
  error: "Failed to load",
};

export default function McatFoundationPage() {
  const mcat = useMcatControlCenter();
  const [tab, setTab] = useState("today");

  if (mcat.status === "unauthenticated") {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold text-foreground">MCAT</h1>
        <p className="text-sm text-muted-foreground">
          Log in to sync your MCAT plan and progress.
        </p>
      </div>
    );
  }

  if (!mcat.snapshot) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold text-foreground">MCAT</h1>
        <p className="text-sm text-muted-foreground">
          {mcat.status === "error"
            ? "MCAT data failed to load. Retry shortly."
            : "Loading your MCAT control center…"}
        </p>
      </div>
    );
  }

  const { snapshot } = mcat;
  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-foreground">
          MCAT Study Control Center
        </h1>
        <span
          className="rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted-foreground"
          title={
            mcat.failedQueries.length
              ? `Could not load: ${mcat.failedQueries.join(", ")}`
              : undefined
          }
        >
          {STATUS_LABEL[mcat.status] ?? mcat.status}
        </span>
      </header>

      {mcat.status === "stale" || mcat.status === "partial" ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {mcat.status === "stale"
            ? "Showing cached data — the latest refresh did not complete."
            : `Some data did not load (${mcat.failedQueries.join(", ")}). Figures may be incomplete.`}
        </p>
      ) : null}

      <PlanStateCard planState={snapshot.planState} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="topics">Topics</TabsTrigger>
          <TabsTrigger value="cars">CARS</TabsTrigger>
          <TabsTrigger value="review">Review</TabsTrigger>
        </TabsList>
        <TabsContent value="today" className="space-y-4">
          <TodayCommandCard command={snapshot.today.command} />
          <WeeklyProgressCard weekly={snapshot.weeklyProgress} />
        </TabsContent>
        <TabsContent value="topics">
          <TopicsTab snapshot={snapshot} hook={mcat} />
        </TabsContent>
        <TabsContent value="cars">
          <CarsTab snapshot={snapshot} hook={mcat} />
        </TabsContent>
        <TabsContent value="review">
          <ReviewTab snapshot={snapshot} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
```

Note: confirm the tabs primitive path `@/components/ui/tabs` and its exports (`Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`) — `@radix-ui/react-tabs` is a dependency and the legacy page used these. Adjust the import if the wrapper differs.

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/pages/McatFoundationPage.tsx
git commit -m "feat(mcat): rebuild the MCAT page shell on the control-center hook"
```

---

## Task 13: Step gate — build, tests, and manual check

- [ ] **Step 1: Static verification**

Run: `npm test` — expected: all suites pass (Step 2 suites + the new `active-session-mirror` and `control-center-status` suites).
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 2: Manual browser check**

Run: `npm run dev`, open the app, sign in, and visit `/mcat`. Confirm:
- The page loads with the status badge showing "Synced".
- `PlanStateCard` shows the plain-English plan-state line (or the not-seeded message if the plan is unseeded).
- The Today tab shows the command card and weekly progress.
- Topics tab: logging a session updates the topic's accuracy after the query refetches; adding an error succeeds.
- CARS tab: adding a CARS entry succeeds.
- Review tab renders metrics, weak topics, and recent errors.
- The running timer starts/pauses and survives a page reload (localStorage mirror).

If a UI or feature problem appears, fix it before completing this task — type-checking does not prove the feature works.

- [ ] **Step 3: Confirm no durable Foundation OS localStorage writes**

Run: `grep -rn "localStorage" src/lib/mcat/ src/hooks/useMcatControlCenter.ts src/components/mcat/`
Expected: matches only in `active-session-mirror.ts` (the approved running-timer mirror). No topic / session / error / CARS data is written to localStorage.

- [ ] **Step 4: Gate note**

If Steps 1–3 pass, Step 3 of the rebuild is complete and Step 4 (completion flow) may begin. No commit.

---

## Self-review — spec coverage for Step 3

- §5.2 page split: thin `McatFoundationPage` shell + `src/components/mcat/` components + `useMcatControlCenter` hook → Tasks 4–12.
- §5.3 React Query replaces `useEffect` + manual sync → Task 4 (`useQuery`, invalidation).
- §8 page consumes the snapshot only; no component re-derives truth → Tasks 5–12 take `snapshot` props.
- §1 / §4 / §5 the plan-state explanation, today's command, and weekly progress are surfaced → `PlanStateCard`, `TodayCommandCard`, `WeeklyProgressCard`.
- §14.7 status flags + a non-clean-on-failure UI → Task 3 helper, surfaced in Task 12 (badge + stale/partial banner).
- §3 decision 6 running-timer localStorage mirror, Supabase authoritative → Tasks 2 and 4.
- §14.8 step gate incl. a real browser check and the localStorage guard → Task 13.

**Deferred to Step 4 (completion flow):** `OverduePanel`, `NeedsLoggingPanel`, the seed/start/mark-done/skip/move occurrence mutations, the `TopicDetailDialog`, `SkipOccurrenceDialog`, `MoveOccurrenceDialog`, and wiring `TodayCommandCard`'s `onPrimaryAction`. `TodayCommandCard` already accepts `onPrimaryAction` so Step 4 adds the handler without changing the component.
