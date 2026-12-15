// "Pick up from today". After time away, the plan's remaining days still
// carry their old dates, so the page would list every day that went by. This
// plans laying the remaining days out again, one per day from today in plan
// order. The existing mcat_move_occurrence RPC makes the moves, one day each,
// so no new database function is needed. Finished and skipped days keep their
// dates, and nothing is deleted.
import { toDateKey } from "@/lib/date-helpers";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";

export type McatPickUpMove = {
  occurrenceId: string;
  dayIndex: number;
  from: string;
  to: string;
};

export type McatPickUp = {
  /** Unstarted plan days dated before today: the reason to offer this. */
  daysBehind: number;
  /** The days laid out again: every unstarted day, plus `next` when it starts over. */
  dayCount: number;
  /** The next plan day, which lands on `startsOn`. */
  next: McatPlanOccurrence;
  /** When `next` was started on an earlier day and never finished: picking up starts it over. */
  nextStartedOn: string | null;
  /** The earliest date the remaining days carry now. */
  datedFrom: string;
  startsOn: string;
  endsOn: string;
  /** Only the days not already on their new date, so running it again finishes a partial run. */
  moves: McatPickUpMove[];
};

// Calendar-date arithmetic on YYYY-MM-DD keys, both ends at UTC midnight.
function addDays(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The local calendar date an ISO instant falls on. */
function localDateOf(instant: string | null | undefined): string | null {
  if (!instant) return null;
  const ms = Date.parse(instant);
  return Number.isFinite(ms) ? toDateKey(new Date(ms)) : null;
}

function isUnstarted(o: McatPlanOccurrence): boolean {
  return o.status === "planned" || o.status === "available";
}

/** A day started on an earlier day and never finished: nobody is in the middle of it now. */
function startedEarlier(o: McatPlanOccurrence, today: string): boolean {
  if (o.status !== "in_progress") return false;
  const started = localDateOf(o.started_at);
  return started ? started < today : o.planned_date < today;
}

/**
 * The plan for "Pick up from today", or null when no unstarted day is dated
 * before today. The remaining days go one per calendar day in plan order,
 * from today, or from tomorrow when a plan day was already started or
 * finished today. A day started earlier and never finished goes back to not
 * started in its place: mcat_move_occurrence resets a moved day to planned.
 */
export function planMcatPickUp(
  occurrences: readonly McatPlanOccurrence[],
  today: string
): McatPickUp | null {
  const daysBehind = occurrences.filter(
    o => isUnstarted(o) && o.planned_date < today
  ).length;
  if (daysBehind === 0) return null;

  const remaining = occurrences
    .filter(o => isUnstarted(o) || startedEarlier(o, today))
    .sort((a, b) => a.template_day_index - b.template_day_index);
  const todayTaken = occurrences.some(
    o =>
      (o.status === "in_progress" && !startedEarlier(o, today)) ||
      (o.status === "completed" && localDateOf(o.completed_at) === today)
  );
  const startsOn = todayTaken ? addDays(today, 1) : today;
  const laidOut = remaining.map((o, i) => ({ o, to: addDays(startsOn, i) }));
  const next = remaining[0];

  return {
    daysBehind,
    dayCount: remaining.length,
    next,
    nextStartedOn:
      next.status === "in_progress"
        ? (localDateOf(next.started_at) ?? next.planned_date)
        : null,
    datedFrom: remaining.reduce(
      (min, o) => (o.planned_date < min ? o.planned_date : min),
      next.planned_date
    ),
    startsOn,
    endsOn: laidOut[laidOut.length - 1].to,
    // A day started earlier is moved even onto its own date, which resets it.
    moves: laidOut
      .filter(
        ({ o, to }) => o.planned_date !== to || o.status === "in_progress"
      )
      .map(({ o, to }) => ({
        occurrenceId: o.id,
        dayIndex: o.template_day_index,
        from: o.planned_date,
        to,
      })),
  };
}
