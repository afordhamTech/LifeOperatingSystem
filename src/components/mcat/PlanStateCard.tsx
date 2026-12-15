import { Link } from "react-router";
import { BookOpenCheck, CalendarClock, Plus, RotateCcw } from "lucide-react";
import type { McatPickUp } from "@/lib/mcat/pick-up";
import { formatDayLabel, pluralize } from "@/lib/mcat/ui-format";
import type { McatPlanState } from "@/lib/mcat/types";
import type { Task } from "@/lib/task-system";

/**
 * The plan in one line, and the way back after time away (spec §8, §15.1).
 * Text only: where the plan stands and what comes next, not a tally of the
 * days that went by.
 */
export function PlanStateCard({
  planState,
  pickUp,
  committedTask,
  busy,
  onSeed,
  onRestart,
  onPickUp,
}: {
  planState: McatPlanState;
  pickUp: McatPickUp | null;
  committedTask: Task | null;
  busy: boolean;
  onSeed: () => void;
  onRestart: () => void;
  onPickUp: () => void;
}) {
  return (
    <section className="card-surface p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <BookOpenCheck size={16} className="text-primary" />
            Phase 0 plan
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {planState.explanation}
          </p>
          {committedTask ? (
            <p className="mt-1 text-xs text-muted-foreground">
              In your Daily OS: {committedTask.task_code} ·{" "}
              {committedTask.title} ·{" "}
              <Link
                to="/tasks"
                className="font-semibold text-primary hover:underline"
              >
                View in Tasks
              </Link>
            </p>
          ) : null}
        </div>

        {planState.status !== "active" ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {planState.status === "not_started" ||
            planState.status === "partial" ? (
              <button
                type="button"
                className="btn-primary flex items-center gap-2"
                onClick={onSeed}
                disabled={busy}
              >
                <Plus size={15} />
                {busy
                  ? "Working…"
                  : planState.status === "partial"
                    ? "Resume setting up"
                    : "Start Phase 0 plan"}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary flex items-center gap-2"
                onClick={onRestart}
                disabled={busy}
              >
                <RotateCcw size={15} />
                Start a new plan
              </button>
            )}
          </div>
        ) : null}
      </div>

      {pickUp ? (
        <PickUpOffer
          pickUp={pickUp}
          busy={busy}
          onPickUp={onPickUp}
          onRestart={onRestart}
        />
      ) : null}
    </section>
  );
}

function PickUpOffer({
  pickUp,
  busy,
  onPickUp,
  onRestart,
}: {
  pickUp: McatPickUp;
  busy: boolean;
  onPickUp: () => void;
  onRestart: () => void;
}) {
  const { next } = pickUp;
  return (
    <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground">
        Pick up where you left off
      </h3>
      <p className="mt-1 text-sm text-foreground">
        Next is Day {next.template_day_index}:{" "}
        {next.title.replace(/^MCAT:\s*/, "")}.
        {pickUp.nextStartedOn
          ? ` You started it on ${formatDayLabel(pickUp.nextStartedOn)}.`
          : ""}{" "}
        The {pluralize(pickUp.dayCount, "day")} left are still dated from{" "}
        {formatDayLabel(pickUp.datedFrom)}.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary flex items-center gap-2"
          onClick={onPickUp}
          disabled={busy}
        >
          <CalendarClock size={15} />
          {busy ? "Moving the days…" : "Pick up from today"}
        </button>
        <button
          type="button"
          className="btn-secondary flex items-center gap-2"
          onClick={onRestart}
          disabled={busy}
        >
          <RotateCcw size={14} />
          Start over instead
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Picking up dates them one a day, {formatDayLabel(pickUp.startsOn)} to{" "}
        {formatDayLabel(pickUp.endsOn)}, in the same order.
        {pickUp.nextStartedOn
          ? ` Day ${next.template_day_index} goes back to not started.`
          : ""}{" "}
        Days you finished stay as they are.
      </p>
    </div>
  );
}
