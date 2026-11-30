import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

function dayTone(o: McatPlanOccurrence, today: string): string {
  if (o.status === "completed") return "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200";
  if (o.status === "skipped") return "border-border bg-muted/40 text-muted-foreground line-through";
  if (o.status === "in_progress") return "border-primary/50 bg-primary/15 text-primary";
  if (o.planned_date < today) return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200";
  return "border-border bg-background text-foreground";
}

function statusWord(o: McatPlanOccurrence, today: string): string {
  if ((o.status === "planned" || o.status === "available") && o.planned_date < today) return "overdue";
  return o.status.replace(/_/g, " ");
}

/** All 70 plan days, week by week. */
export function PlanScheduleCard({ occurrences, today }: { occurrences: McatPlanOccurrence[]; today: string }) {
  if (occurrences.length === 0) return <p className="text-sm text-muted-foreground">No plan days yet.</p>;
  const weeks = new Map<number, McatPlanOccurrence[]>();
  for (const o of [...occurrences].sort((a, b) => a.template_day_index - b.template_day_index)) {
    weeks.set(o.template_week_index, [...(weeks.get(o.template_week_index) ?? []), o]);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40" /> done</span>
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-primary/40" /> in progress</span>
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500/40" /> overdue</span>
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-muted" /> skipped</span>
      </div>
      {[...weeks.entries()].map(([week, days]) => (
        <div key={week} className="flex items-center gap-2">
          <div className="w-14 shrink-0 text-[11px] font-semibold text-muted-foreground">Week {week}</div>
          <ol className="grid flex-1 grid-cols-7 gap-1">
            {days.map((o) => (
              <li
                key={o.id}
                className={cn(
                  "truncate rounded border px-1.5 py-1 text-center text-[10px] font-semibold tabular-nums",
                  dayTone(o, today),
                  o.planned_date === today && "ring-2 ring-primary/40",
                )}
                title={`Day ${o.template_day_index} · ${formatDayLabel(o.planned_date)} · ${o.title} · ${statusWord(o, today)}`}
              >
                {o.template_day_index}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
