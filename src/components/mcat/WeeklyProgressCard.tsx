import { CalendarCheck } from "lucide-react";
import type { McatWeeklyProgress } from "@/lib/mcat/types";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-2.5">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</div>
      {hint ? <div className="text-[11px] text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

/** Plan adherence and performance for this calendar week (spec §9 #5). */
export function WeeklyProgressCard({ weekly }: { weekly: McatWeeklyProgress }) {
  const pct = Math.min(100, weekly.adherencePct);
  return (
    <section className="card-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarCheck size={16} className="text-primary" />
          <h2 className="text-sm font-semibold text-foreground">This week</h2>
        </div>
        {weekly.weekIndex ? <span className="text-xs text-muted-foreground">Plan week {weekly.weekIndex}</span> : null}
      </div>
      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {weekly.minutesDone} of {weekly.minutesTarget || "—"} min
          </span>
          <span>{weekly.minutesTarget > 0 ? `${weekly.adherencePct}%` : "No target"}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label="Plan days"
          value={`${weekly.daysCompleted}/${weekly.daysScheduled}`}
          hint={weekly.daysSkipped ? `${weekly.daysSkipped} skipped` : undefined}
        />
        <Stat label="Sessions" value={`${weekly.sessionsThisWeek}`} />
        <Stat label="Questions" value={`${weekly.questionsThisWeek}`} />
        <Stat label="Accuracy" value={weekly.questionsThisWeek > 0 ? `${weekly.accuracyThisWeek}%` : "—"} />
      </div>
    </section>
  );
}
