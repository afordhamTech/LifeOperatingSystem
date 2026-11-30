> **Superseded (2026-11-29):** implemented by `docs/superpowers/plans/2026-11-29-mcat-control-center-build.md` with the spec §15 revisions. Kept for history; do not execute.

# MCAT Step 5 — AI Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the AI planning export carry real MCAT context — a structured, status-aware MCAT block in `useCanonicalPromptContext`, and the tutor / weekly-review prompt templates filled with live snapshot data instead of blank lines (spec §7 #7).

**Architecture:** Both the page and the export consume the *same* `getMcatControlCenterSnapshot` (via the shared `["mcat-control-center", userId]` React Query cache), so the exported MCAT block matches the page exactly. A pure `buildMcatPromptBlock` turns the snapshot into the export block and refuses to emit a clean block when the snapshot failed (spec §14.7). Pure `fill...Prompt` helpers produce filled tutor / weekly-review prompts.

**Tech Stack:** React, TypeScript, `@tanstack/react-query`, vitest.

**Spec:** `docs/superpowers/specs/2026-05-21-mcat-control-center-design.md` — implements §12 step 5 (and §5.4, §7, §14.7).

**Depends on:** Step 3 (`useMcatControlCenter`, the snapshot) and Step 4 (the snapshot exposes `today.command`, `overdue`, `needsLogging`).

---

## Conventions for this plan

- Pure helpers (`buildMcatPromptBlock`, the prompt fillers) are TDD'd. The hook rewrite and the ReviewTab wiring verify with `typecheck` + `lint` + a browser check.
- The export must never present failed or stale MCAT data as current truth (spec §14.7).

---

## Task 1: Preflight — verify Steps 3–4 are in place

- [ ] **Step 1: Verify**

Run: `ls src/hooks/useMcatControlCenter.ts src/lib/mcat/snapshot.ts src/components/mcat/ReviewTab.tsx`
Expected: all exist.

Run: `grep -q "today.command" src/lib/mcat/types.ts && echo ok`
Expected: `ok` — the snapshot carries `today.command` (Step 3/4).

Run: `npm test` — expected: passes. `npm run typecheck` — expected: exits 0.

This task writes no files.

---

## Task 2: `buildMcatPromptBlock`

A pure function: snapshot + status → the MCAT export block string, or a refusal line when the data failed (spec §7, §14.7).

**Files:**
- Create: `src/lib/mcat/prompt-export.ts`
- Test: `src/lib/mcat/prompt-export.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcat/prompt-export.test.ts`:

```typescript
import { describe, expect, test } from "vitest";
import { buildMcatPromptBlock } from "./prompt-export";
import { getMcatControlCenterSnapshot } from "./snapshot";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { getSeedMcatTopics } from "./foundation";
import type { McatSnapshotInput } from "./types";

function snap(over: Partial<McatSnapshotInput> = {}) {
  return getMcatControlCenterSnapshot({
    today: "2026-06-03", topics: getSeedMcatTopics(), sessions: [], errors: [],
    carsEntries: [], planInstance: null, occurrences: [], tasks: [],
    hasActiveSession: false, ...over,
  });
}

describe("buildMcatPromptBlock", () => {
  test("status error -> explicit unavailable line, no fabricated status", () => {
    const block = buildMcatPromptBlock({ snapshot: snap(), status: "error", failedQueries: [] });
    expect(block).toBe(
      "MCAT context unavailable — plan data failed to load; do not assume MCAT status.",
    );
  });

  test("unauthenticated / loading -> undefined (no block)", () => {
    expect(buildMcatPromptBlock({ snapshot: null, status: "unauthenticated", failedQueries: [] })).toBeUndefined();
    expect(buildMcatPromptBlock({ snapshot: null, status: "loading", failedQueries: [] })).toBeUndefined();
  });

  test("ready -> a structured block with plan day, behind count, weekly minutes", () => {
    const occ = generateMcatPhase0PlanOccurrences("2026-06-01", {
      today: "2026-06-03", planInstanceId: "plan-1",
    });
    const block = buildMcatPromptBlock({
      snapshot: snap({ occurrences: occ, today: "2026-06-03" }),
      status: "ready", failedQueries: [],
    });
    expect(block).toMatch(/Phase 0/);
    expect(block).toMatch(/Day \d+\/70/);
    expect(block).toMatch(/Today:/);
  });

  test("partial -> block plus a partial warning naming the failed data", () => {
    const block = buildMcatPromptBlock({
      snapshot: snap(), status: "partial", failedQueries: ["errors"],
    });
    expect(block).toMatch(/partial: errors unavailable/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/prompt-export.test.ts`
Expected: FAIL — `Cannot find module './prompt-export'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/mcat/prompt-export.ts`:

```typescript
import type {
  McatControlCenterSnapshot, McatControlCenterStatus,
} from "@/lib/mcat/types";

export type McatPromptBlockInput = {
  snapshot: McatControlCenterSnapshot | null;
  status: McatControlCenterStatus;
  failedQueries: string[];
};

// The structured MCAT block for the AI planning export (spec §7).
// Returns a refusal line on `error`, and `undefined` when there is no
// trustworthy snapshot at all (spec §14.7) — a failed query is never
// presented as a clean block.
export function buildMcatPromptBlock(input: McatPromptBlockInput): string | undefined {
  if (input.status === "error") {
    return "MCAT context unavailable — plan data failed to load; do not assume MCAT status.";
  }
  const { snapshot } = input;
  if (!snapshot) return undefined;

  const p = snapshot.planState;
  const w = snapshot.weeklyProgress;
  const lines: string[] = [];

  if (p.seeded) {
    lines.push(
      `MCAT — Phase 0 Day ${p.dayIndex ?? "?"}/70 (Week ${p.weekIndex ?? "?"}). ` +
        `${p.daysCompleted} done, ${p.daysBehind} behind. ` +
        `This week: ${w.minutesDone}/${w.minutesTarget} min, ` +
        `${w.daysCompleted}/${w.daysScheduled} plan days.`,
    );
  } else {
    lines.push("MCAT — Phase 0 plan not seeded yet.");
  }
  lines.push(
    `Today: ${snapshot.today.command.label} (${snapshot.today.command.primaryAction}).`,
  );
  lines.push(
    `Overdue: ${snapshot.overdue.length} plan day(s). ` +
      `Needs logging: ${snapshot.needsLogging.length} completed day(s).`,
  );
  if (snapshot.weakTopics.length) {
    lines.push(
      `Weak topics: ${snapshot.weakTopics.map((t) => t.title).join(", ")}.`,
    );
  }
  lines.push(
    `Recent unresolved errors: ${snapshot.recentErrors.length}. ` +
      `Accuracy ${w.questionsThisWeek > 0 ? `${w.accuracyThisWeek}%` : "n/a"} this week.`,
  );

  let block = lines.join("\n");
  if (input.status === "partial" && input.failedQueries.length) {
    block += `\n(partial: ${input.failedQueries.join(", ")} unavailable — figures may be incomplete.)`;
  } else if (input.status === "stale") {
    block += "\n(stale: showing cached MCAT data — a refresh did not complete.)";
  }
  return block;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/prompt-export.test.ts`
Expected: PASS — all four tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/prompt-export.ts src/lib/mcat/prompt-export.test.ts
git commit -m "feat(mcat): add buildMcatPromptBlock for the AI export"
```

---

## Task 3: Filled tutor and weekly-review prompts

The ReviewTab "Copy" buttons currently copy the static `MCAT_TUTOR_PROMPT` / `MCAT_WEEKLY_REVIEW_PROMPT` templates with blank lines. Replace them with pure fillers that inject snapshot data (spec §7).

**Files:**
- Modify: `src/lib/mcat/prompt-export.ts`
- Modify: `src/lib/mcat/prompt-export.test.ts`

- [ ] **Step 1: Add filler tests**

Append to `src/lib/mcat/prompt-export.test.ts`:

```typescript
import { fillMcatWeeklyReviewPrompt, fillMcatTutorPrompt } from "./prompt-export";

describe("prompt fillers", () => {
  test("fillMcatWeeklyReviewPrompt injects real weekly numbers", () => {
    const s = snap();
    const text = fillMcatWeeklyReviewPrompt(s);
    expect(text).toMatch(/Minutes studied: \d+/);
    expect(text).toMatch(/Accuracy:/);
    expect(text).not.toMatch(/Minutes studied:\s*$/m); // no blank line left
  });

  test("fillMcatTutorPrompt injects the current command topic", () => {
    const s = snap();
    const text = fillMcatTutorPrompt(s);
    expect(text).toMatch(/Today's topic:/);
    expect(text.length).toBeGreaterThan(50);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/lib/mcat/prompt-export.test.ts`
Expected: FAIL — `fillMcatWeeklyReviewPrompt` / `fillMcatTutorPrompt` not exported.

- [ ] **Step 3: Add the fillers**

Append to `src/lib/mcat/prompt-export.ts`:

```typescript
import type { McatControlCenterSnapshot as Snap } from "@/lib/mcat/types";

// Weekly-review prompt with real snapshot numbers inlined (spec §7).
export function fillMcatWeeklyReviewPrompt(snapshot: Snap): string {
  const w = snapshot.weeklyProgress;
  const p = snapshot.planState;
  const weak = snapshot.weakTopics.map((t) => t.title).join(", ") || "none flagged";
  return [
    "Here is my MCAT Foundation OS weekly data:",
    "",
    `Plan position: Phase 0 Day ${p.dayIndex ?? "?"}/70, Week ${p.weekIndex ?? "?"}.`,
    `Plan days this week: ${w.daysCompleted}/${w.daysScheduled} completed, ${w.daysSkipped} skipped.`,
    `Minutes studied: ${w.minutesDone} of ${w.minutesTarget} target.`,
    `Sessions completed: ${w.sessionsThisWeek}.`,
    `Questions attempted: ${w.questionsThisWeek}.`,
    `Accuracy: ${w.questionsThisWeek > 0 ? `${w.accuracyThisWeek}%` : "no questions yet"}.`,
    `Overdue plan days: ${snapshot.overdue.length}. Needs logging: ${snapshot.needsLogging.length}.`,
    `Foundation progress: ${snapshot.metrics.foundationProgressPct}%. Streak: ${snapshot.metrics.streak} days.`,
    `Flashcards due: ${snapshot.metrics.flashcardsDue}.`,
    `Topics still weak: ${weak}.`,
    `Recent unresolved errors: ${snapshot.recentErrors.length}.`,
    "",
    "Analyze my week.",
    "Find the highest leverage bottleneck.",
    "Tell me what to study next week and what to ignore.",
    "Create a 5 to 7 hour MCAT foundation schedule.",
  ].join("\n");
}

// Tutor prompt seeded with today's command topic (spec §7).
export function fillMcatTutorPrompt(snapshot: Snap): string {
  const c = snapshot.today.command;
  return [
    "You are my MCAT foundation tutor.",
    "",
    "I am a rising sophomore. Do not assume I know Organic Chemistry, Physics,",
    "Biochemistry, or advanced Biology yet.",
    "",
    `Today's topic: ${c.topic ?? c.label}`,
    `Learning type: ${c.learningType ?? "foundation study"}`,
    `Planned focus: ${c.label}`,
    `Estimated minutes: ${c.estimatedMinutes ?? 35}`,
    "",
    "Teach this topic using active learning.",
    "Explain simply first, then build the mechanism, ask me one question at a",
    "time, correct my reasoning, and end with 5 flashcards in Front::Back format",
    "plus one dashboard entry suggestion.",
  ].join("\n");
}
```

Note: `MCAT_TUTOR_PROMPT` / `MCAT_WEEKLY_REVIEW_PROMPT` in `@/lib/mcat/foundation` are now superseded by these fillers for the ReviewTab buttons. Leave the constants in place (other code or docs may reference them); the ReviewTab switches to the fillers in Task 5.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/lib/mcat/prompt-export.test.ts`
Expected: PASS — all six tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcat/prompt-export.ts src/lib/mcat/prompt-export.test.ts
git commit -m "feat(mcat): add data-filled tutor and weekly-review prompts"
```

---

## Task 4: Rewrite the MCAT block in `useCanonicalPromptContext`

The hook is mounted app-wide (the AI Prompt Drawer). It calls `useMcatControlCenter` — the same `["mcat-control-center", userId]` query the page uses, so the export and the page render identical MCAT data (spec §5.4).

**Files:**
- Modify: `src/hooks/useCanonicalPromptContext.ts`

- [ ] **Step 1: Replace the MCAT block**

In `src/hooks/useCanonicalPromptContext.ts`:

Add imports:
```typescript
import { useMcatControlCenter } from "@/hooks/useMcatControlCenter";
import { buildMcatPromptBlock } from "@/lib/mcat/prompt-export";
```

In Step 2 of the Step 2 plan, the MCAT block was temporarily stubbed to `const mcatSummary: string | undefined = undefined;`. Replace that — and remove the stub. At the top of `useCanonicalPromptContext`, alongside the other hooks, call:
```typescript
  const mcat = useMcatControlCenter();
```

Compute the MCAT block from the shared snapshot:
```typescript
  const mcatSummary = useMemo(
    () =>
      buildMcatPromptBlock({
        snapshot: mcat.snapshot,
        status: mcat.status,
        failedQueries: mcat.failedQueries,
      }),
    [mcat.snapshot, mcat.status, mcat.failedQueries],
  );
```

The effect that builds `context` currently sets `mcatSummary` inside the assembled `next` object. Remove `mcatSummary` from that effect's `next` object, and instead merge it into the returned context. Change the hook's return so the MCAT field always reflects the live snapshot:
```typescript
  return useMemo(() => ({ ...context, mcatSummary }), [context, mcatSummary]);
```
(Where `context` is the existing state. If the existing code returns `context` directly, wrap it in this `useMemo` merge.)

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: exits 0 — the `useMemo` import already exists in the file; if not, add it.

Run: `npm test`
Expected: `api/lib/prompt-builders.test.ts` and other suites still pass (the `PromptBuilderContext` shape is unchanged — `mcatSummary` is still an optional string).

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useCanonicalPromptContext.ts
git commit -m "feat(mcat): export the real MCAT snapshot into the AI planning context"
```

---

## Task 5: Wire the filled prompts into `ReviewTab`

**Files:**
- Modify: `src/components/mcat/ReviewTab.tsx`

- [ ] **Step 1: Switch the copy buttons to the fillers**

In `src/components/mcat/ReviewTab.tsx`:

Replace the import of `MCAT_TUTOR_PROMPT` / `MCAT_WEEKLY_REVIEW_PROMPT` with:
```typescript
import { fillMcatTutorPrompt, fillMcatWeeklyReviewPrompt } from "@/lib/mcat/prompt-export";
```

The "Copy ChatGPT tutor prompt" button's copy payload becomes `fillMcatTutorPrompt(snapshot)`; the "Copy weekly review prompt" button's payload becomes `fillMcatWeeklyReviewPrompt(snapshot)`. Remove the `// Step 5 fills these with snapshot data` comment left in Step 3.

Update the helper text near the buttons: it no longer needs to say "fill in the blanks" — the prompts arrive pre-filled. Change any such copy to "Paste into ChatGPT — your current MCAT data is already filled in."

- [ ] **Step 2: Verify**

Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/mcat/ReviewTab.tsx
git commit -m "feat(mcat): fill ReviewTab prompts with live snapshot data"
```

---

## Task 6: Step gate

- [ ] **Step 1: Static verification**

Run: `npm test` — expected: passes, including the new `prompt-export` suite.
Run: `npm run typecheck` — expected: exits 0.
Run: `npm run lint` — expected: exits 0.

- [ ] **Step 2: Manual browser check**

`npm run dev`, signed in. On `/mcat`, open the Review tab and copy both prompts — confirm they contain real numbers (plan day, weekly minutes, accuracy, weak topic names), not blank `Label:` lines. Open the AI Prompt Drawer (reachable app-wide) and confirm the exported context includes the structured MCAT block matching the page (same day index, same overdue/needs-logging counts).

- [ ] **Step 3: Failure-mode check**

Temporarily simulate a critical failure (e.g. sign out, or block the `mcat_plan_occurrences` request via devtools) and confirm the AI export shows the `"MCAT context unavailable — plan data failed to load…"` line rather than a clean-looking block (spec §14.7). Restore afterward.

- [ ] **Step 4: Gate note**

If Steps 1–3 pass, Step 5 is complete and Step 6 (cleanup) may begin. No commit.

---

## Self-review — spec coverage for Step 5

- §7 #7 the AI export carries real MCAT context → `buildMcatPromptBlock` (Task 2), wired in Task 4.
- §7 the tutor / weekly-review prompts inject real data instead of blank lines → `fillMcatTutorPrompt` / `fillMcatWeeklyReviewPrompt` (Task 3), wired in Task 5.
- §5.4 page and export consume the identical snapshot → Task 4 calls `useMcatControlCenter` (shared React Query cache).
- §14.7 the export refuses to present failed/stale data as truth → `buildMcatPromptBlock` returns the unavailable line on `error` and appends a warning on `partial`/`stale`; verified in Task 6 Step 3.
- §14.8 step gate → Task 6.

Step 6 verifies the relational path in production and drops the `mcat_foundation_states.state` column.
