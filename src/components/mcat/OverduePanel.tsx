import { useState } from "react";
import { AlertTriangle, CalendarClock, Play, RotateCcw, X } from "lucide-react";
import { CountBadge } from "@/components/mcat/primitives";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { formatDayLabel } from "@/lib/mcat/ui-format";

const VISIBLE_ROWS = 7;

/** Unstarted plan days whose date has passed (spec §9 #6). */
export function OverduePanel({
  overdue,
  isStale,
  busyId,
  onDoNow,
  onReschedule,
  onSkip,
  onRestart,
}: {
  overdue: McatPlanOccurrence[];
  isStale: boolean;
  busyId: string | null;
  onDoNow: (occurrenceId: string) => void;
  onReschedule: (occurrenceId: string) => void;
  onSkip: (occurrenceId: string) => void;
  onRestart: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (overdue.length === 0) return null;
  const rows = showAll ? overdue : overdue.slice(0, VISIBLE_ROWS);

  return (
    <section className="card-surface border-amber-500/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle size={16} className="text-amber-600" />
          <h2 className="text-sm font-semibold text-foreground">Overdue plan days</h2>
          <CountBadge count={overdue.length} tone="warn" />
        </div>
        {isStale ? (
          <button type="button" className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs" onClick={onRestart}>
            <RotateCcw size={13} />
            Restart instead
          </button>
        ) : null}
      </div>
      {isStale ? (
        <p className="mt-2 text-xs text-muted-foreground">
          This many missed days is easier to fix by restarting the plan than by rescheduling one at a time.
        </p>
      ) : null}
      <ul className="mt-3 space-y-2">
        {rows.map((o) => {
          const busy = busyId === o.id;
          return (
            <li key={o.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground">{o.title}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  Day {o.template_day_index} · planned {formatDayLabel(o.planned_date)} · {o.learning_type}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                <button type="button" className="btn-primary flex items-center gap-1 px-2.5 py-1 text-xs" onClick={() => onDoNow(o.id)} disabled={busy}>
                  <Play size={12} />
                  Do now
                </button>
                <button type="button" className="btn-secondary flex items-center gap-1 px-2.5 py-1 text-xs" onClick={() => onReschedule(o.id)} disabled={busy}>
                  <CalendarClock size={12} />
                  Reschedule
                </button>
                <button type="button" className="btn-secondary flex items-center gap-1 px-2.5 py-1 text-xs" onClick={() => onSkip(o.id)} disabled={busy}>
                  <X size={12} />
                  Skip
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {overdue.length > VISIBLE_ROWS ? (
        <button type="button" className="mt-3 text-xs font-semibold text-primary hover:underline" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${overdue.length}`}
        </button>
      ) : null}
    </section>
  );
}
