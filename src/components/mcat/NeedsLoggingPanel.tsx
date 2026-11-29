import { ClipboardList, Check } from "lucide-react";
import { CountBadge } from "@/components/mcat/primitives";
import { toDateKey } from "@/lib/date-helpers";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { formatDayLabel } from "@/lib/mcat/ui-format";

function completedLabel(o: McatPlanOccurrence): string {
  if (!o.completed_at) return "completed";
  const date = new Date(o.completed_at);
  return Number.isNaN(date.getTime()) ? "completed" : `done ${formatDayLabel(toDateKey(date))}`;
}

/** Finished plan days still waiting for their results (spec §9 #8). */
export function NeedsLoggingPanel({
  needsLogging,
  busyId,
  onLog,
  onDismiss,
}: {
  needsLogging: McatPlanOccurrence[];
  busyId: string | null;
  onLog: (occurrenceId: string) => void;
  onDismiss: (occurrenceId: string) => void;
}) {
  if (needsLogging.length === 0) return null;
  return (
    <section className="card-surface border-emerald-500/25 p-4">
      <div className="flex items-center gap-2">
        <ClipboardList size={16} className="text-emerald-600" />
        <h2 className="text-sm font-semibold text-foreground">Needs logging</h2>
        <CountBadge count={needsLogging.length} tone="good" />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Finished study days. Log what happened so your topic progress and stats update.
      </p>
      <ul className="mt-3 space-y-2">
        {needsLogging.map((o) => (
          <li key={o.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-foreground">{o.title}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Day {o.template_day_index} · {completedLabel(o)} · {o.learning_type}
              </div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={() => onLog(o.id)} disabled={busyId === o.id}>
                Log results
              </button>
              <button
                type="button"
                className="btn-secondary flex items-center gap-1 px-2.5 py-1 text-xs"
                onClick={() => onDismiss(o.id)}
                disabled={busyId === o.id}
                title="Clear this day without logging a session"
              >
                <Check size={12} />
                Nothing to log
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
