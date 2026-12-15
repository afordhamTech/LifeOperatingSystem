import { BookOpenCheck, CalendarClock, CheckCircle2, ClipboardList, Play, RotateCcw, X } from "lucide-react";
import { MiniMetric } from "@/components/mcat/primitives";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { McatTodayCommand } from "@/lib/mcat/types";

const PRIMARY_ICON = {
  unseeded: Play,
  ready: Play,
  overdue: Play,
  in_progress: CheckCircle2,
  completed_needs_logging: ClipboardList,
  plan_complete: RotateCcw,
} as const;

/** Today's MCAT work (spec §9 #4, §15.7). */
export function TodayCommandCard({
  command,
  occurrence,
  busy,
  onPrimary,
  onSkip,
  onMove,
  onViewTopic,
}: {
  command: McatTodayCommand;
  occurrence: McatPlanOccurrence | null;
  busy: boolean;
  onPrimary: () => void;
  onSkip: () => void;
  onMove: () => void;
  onViewTopic?: () => void;
}) {
  const Icon = PRIMARY_ICON[command.state];
  const canReschedule =
    occurrence !== null && (occurrence.status === "planned" || occurrence.status === "available" || occurrence.status === "in_progress");
  const isPlanDay = command.state !== "unseeded" && command.state !== "plan_complete";

  return (
    <section className="card-elevated border-primary/25 bg-primary/5 p-5">
      <div className="mb-4 rounded-md border border-primary/20 bg-background/80 px-3 py-2 text-xs font-semibold text-primary">
        {command.guidance}
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Today's MCAT command</div>
          {command.dayLabel ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                {command.dayLabel}
              </span>
              {occurrence && (occurrence.status === "in_progress" || occurrence.status === "completed") ? (
                <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-semibold capitalize text-muted-foreground">
                  {occurrence.status.replace(/_/g, " ")}
                </span>
              ) : null}
            </div>
          ) : null}
          <h2 className="mt-2 text-xl font-semibold text-foreground">
            {!isPlanDay
              ? command.label
              : command.state === "completed_needs_logging"
                ? `Just finished: ${command.label}`
                : `Do this now: ${command.label}`}
          </h2>
          {command.description && !isPlanDay ? (
            <p className="mt-1 text-sm text-muted-foreground">{command.description}</p>
          ) : null}
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            {command.estimatedMinutes != null ? (
              <MiniMetric label="Time" value={`${command.estimatedMinutes}m`} />
            ) : null}
            <div className={command.estimatedMinutes != null ? "rounded-md border border-border bg-background/70 p-2 md:col-span-2" : "rounded-md border border-border bg-background/70 p-2 md:col-span-3"}>
              <div className="text-[10px] uppercase text-muted-foreground">Why this</div>
              <div className="mt-1 text-sm text-foreground">{command.why}</div>
            </div>
          </div>
          <div className="mt-3 rounded-md border border-border bg-background/70 p-3">
            <div className="text-[10px] uppercase text-muted-foreground">Done looks like</div>
            <div className="mt-1 text-sm text-foreground">{command.successCondition}</div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 lg:max-w-[240px] lg:justify-end">
          <button type="button" className="btn-primary flex items-center gap-2" onClick={onPrimary} disabled={busy}>
            <Icon size={15} />
            {busy ? "Saving…" : command.primaryAction}
          </button>
          {canReschedule ? (
            <>
              <button type="button" className="btn-secondary flex items-center gap-2" onClick={onSkip} disabled={busy}>
                <X size={15} />
                Skip
              </button>
              <button type="button" className="btn-secondary flex items-center gap-2" onClick={onMove} disabled={busy}>
                <CalendarClock size={15} />
                Reschedule
              </button>
            </>
          ) : null}
          {onViewTopic ? (
            <button type="button" className="btn-secondary flex items-center gap-2" onClick={onViewTopic}>
              <BookOpenCheck size={15} />
              Topic details
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
