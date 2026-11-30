import { Link } from "react-router";
import { AlertTriangle, BookOpenCheck, CalendarClock, Plus, RotateCcw } from "lucide-react";
import { MiniMetric } from "@/components/mcat/primitives";
import { pluralize } from "@/lib/mcat/ui-format";
import type { McatPlanState } from "@/lib/mcat/types";
import type { Task } from "@/lib/task-system";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<string, string> = {
  "On track": "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  Complete: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  Behind: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "Far behind": "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "Partly set up": "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

/** Plan state at a glance (spec §8, §9 #1, §15.1). */
export function PlanStateCard({
  planState,
  committedTask,
  busy,
  onSeed,
  onRestart,
}: {
  planState: McatPlanState;
  committedTask: Task | null;
  busy: boolean;
  onSeed: () => void;
  onRestart: () => void;
}) {
  const pct = Math.round((planState.daysCompleted / planState.totalDays) * 100);
  return (
    <section className="card-surface p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Phase 0 plan</h2>
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                STATUS_TONE[planState.statusLabel] ?? "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              {planState.statusLabel}
            </span>
          </div>
          <p className="mt-2 text-sm text-foreground">{planState.explanation}</p>
          {planState.seedStartDate && planState.seedEndDate ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {planState.seedStartDate} → {planState.seedEndDate} · 70 plan days
            </p>
          ) : null}

          {planState.seeded ? (
            <>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <MiniMetric label="Current" value={planState.dayIndex ? `Day ${planState.dayIndex}` : "—"} />
                <MiniMetric label="Done" value={`${planState.daysCompleted}/70`} />
                <MiniMetric label="Skipped" value={`${planState.daysSkipped}`} />
                <MiniMetric label="Behind" value={`${planState.daysBehind}`} />
                <MiniMetric label="Left" value={`${planState.daysRemaining}`} />
              </div>
            </>
          ) : null}

          {committedTask ? (
            <p className="mt-3 text-xs text-muted-foreground">
              In your Daily OS: {committedTask.task_code} · {committedTask.title}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
          {planState.status === "not_started" || planState.status === "partial" ? (
            <button type="button" className="btn-primary flex items-center gap-2" onClick={onSeed} disabled={busy}>
              <Plus size={15} />
              {busy ? "Working…" : planState.status === "partial" ? "Resume setting up" : "Start Phase 0 plan"}
            </button>
          ) : null}
          {planState.status === "complete" ? (
            <button type="button" className="btn-primary flex items-center gap-2" onClick={onRestart} disabled={busy}>
              <RotateCcw size={15} />
              Start a new plan
            </button>
          ) : null}
          {committedTask ? (
            <Link
              to="/tasks"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <CalendarClock size={14} />
              View in Tasks
            </Link>
          ) : null}
        </div>
      </div>

      {planState.isStale && planState.status === "active" ? (
        <div className="mt-4 flex flex-col gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              You're {pluralize(planState.daysBehind, "day")} behind. Restarting sets up a fresh 70-day plan from a date
              you choose. Days you finished stay in your history.
            </span>
          </div>
          <button type="button" className="btn-secondary flex shrink-0 items-center gap-2" onClick={onRestart} disabled={busy}>
            <RotateCcw size={14} />
            Restart plan
          </button>
        </div>
      ) : null}
    </section>
  );
}
