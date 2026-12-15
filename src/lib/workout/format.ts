// Plain text for a workout, in the style of Ashton's own notes:
//
//   Day #12
//
//   Inclined DB Press:
//   1. 5 x 45 lbs
//   2. 7 x 25 lbs (1.5 reps) + 1 RIR
//
// Only confirmed sets count as done. Skipped and unconfirmed sets say so, and
// a value that wasn't recorded is shown as unknown rather than filled in.
import type { Block, Part, WorkoutSession, WorkoutSet } from "./types";

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function range(lo: number | null, hi: number | null): string | null {
  if (lo == null) return null;
  return hi != null ? `${num(lo)}-${num(hi)}` : num(lo);
}

/** "25 lbs", "25-30 lbs", "25" when no unit was given, "BW + 25 lbs". */
export function formatLoad(p: Part): string | null {
  const w = range(p.weight, p.weightTo);
  const withUnit =
    w == null
      ? null
      : p.unit === "lb"
        ? `${w} lbs`
        : p.unit === "kg"
          ? `${w} kg`
          : w;
  if (p.bodyweight) return withUnit ? `BW + ${withUnit}` : null;
  return withUnit;
}

/** "10 min", "12 min 30 s", "45 s". */
export function formatSeconds(total: number): string {
  const s = Math.round(total);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const bits: string[] = [];
  if (h) bits.push(`${h} hr`);
  if (m) bits.push(`${m} min`);
  if (sec || bits.length === 0) bits.push(`${sec} s`);
  return bits.join(" ");
}

function formatTime(p: Part): string | null {
  if (p.seconds == null) return null;
  if (p.secondsTo != null) {
    const lo = p.seconds;
    const hi = p.secondsTo;
    if (lo % 60 === 0 && hi % 60 === 0)
      return `${num(lo / 60)}-${num(hi / 60)} min`;
    return `${formatSeconds(lo)}-${formatSeconds(hi)}`;
  }
  return formatSeconds(p.seconds);
}

const OPEN_REPS = /amrap|failure|max(?:imum)? reps|as many/i;

/** The numbers of a part without its notes: "(Curl) 15 x 70 lbs", "6", "10 min". */
export function formatCore(
  p: Part,
  opts: { unknownReps?: boolean } = {}
): string {
  const label = p.label ? `(${p.label}) ` : "";
  const reps = range(p.reps, p.repsTo);
  const load = formatLoad(p);
  const time = formatTime(p);
  const bits: string[] = [];
  // A planned "AMRAP" or "to failure" stands where the rep count would be.
  const openReps =
    reps == null ? p.tags.find(tag => OPEN_REPS.test(tag)) : undefined;
  if (reps != null && load) bits.push(`${reps} x ${load}`);
  else if (reps != null) bits.push(reps);
  else if (openReps && !opts.unknownReps)
    bits.push(load ? `${openReps} x ${load}` : openReps);
  else if (load) bits.push(opts.unknownReps ? `? x ${load}` : load);
  else if (p.bodyweight && !time && !p.distance)
    bits.push(opts.unknownReps ? "? reps" : "BW");
  if (time) bits.push(time);
  if (p.distance) bits.push(p.distance);
  if (bits.length === 0 && opts.unknownReps) bits.push("?");
  return `${label}${bits.join(", ")}`.trim();
}

/** A whole part as written in the log: core, then (tags), + addons, + RIR. */
export function formatPart(
  p: Part,
  opts: { unknownReps?: boolean; target?: boolean } = {}
): string {
  let text = formatCore(p, opts);
  for (const tag of p.tags) text += ` (${tag})`;
  for (const addon of p.addons) text += ` + ${addon}`;
  if (p.rir) text += opts.target ? ` (RIR ${p.rir})` : ` + ${p.rir} RIR`;
  if (p.rpe) text += opts.target ? ` (RPE ${p.rpe})` : ` @ RPE ${p.rpe}`;
  return text.trim();
}

/** Notes on a part for the screen (not the log): tags, add-ons and effort, minus the ones shared by the whole exercise. */
export function partDetails(
  p: Part,
  opts: { target?: boolean; common?: string[] } = {}
): string[] {
  const common = new Set(opts.common ?? []);
  // A planned "AMRAP" already stands in the numbers (formatCore), so don't repeat it.
  const inCore = (tag: string) =>
    opts.target && p.reps == null && OPEN_REPS.test(tag);
  const out = [
    ...p.tags.filter(tag => !common.has(tag) && !inCore(tag)),
    ...p.addons.map(addon => `+ ${addon}`),
  ];
  if (p.rir) out.push(opts.target ? `RIR ${p.rir}` : `${p.rir} RIR`);
  if (p.rpe) out.push(`RPE ${p.rpe}`);
  return out;
}

/** Techniques every planned set of the exercise shares ("tempo 3-1-1"), to show once. */
export function sharedTags(block: Block): string[] {
  const plans = liveSets(block)
    .filter(s => !s.warmup && s.plan && s.plan.length === 1)
    .map(s => s.plan![0].tags);
  if (plans.length < 2) return [];
  return plans[0].filter(
    tag =>
      plans.every(tags => tags.includes(tag)) &&
      !/\btbd\b/i.test(tag) &&
      !OPEN_REPS.test(tag)
  );
}

export function formatParts(
  parts: Part[],
  opts: { unknownReps?: boolean; target?: boolean } = {}
): string {
  return parts.map(p => formatPart(p, opts)).join(" + ");
}

function coreOf(parts: Part[]): string {
  return parts.map(p => formatCore(p)).join(" + ");
}

/** True when the done set's numbers differ from the plan's (a rep inside a planned range doesn't). */
export function differsFromPlan(set: WorkoutSet): boolean {
  if (!set.plan || !set.actual) return false;
  if (set.plan.length !== set.actual.length) return true;
  return set.plan.some((plan, i) => {
    const actual = set.actual![i];
    const inRange = (
      value: number | null,
      lo: number | null,
      hi: number | null
    ) => {
      if (lo == null) return true; // nothing planned
      if (value == null) return false;
      return hi != null ? value >= lo && value <= hi : value === lo;
    };
    if ((plan.label ?? "") !== (actual.label ?? "")) return true;
    if (!inRange(actual.reps, plan.reps, plan.repsTo)) return true;
    if (!inRange(actual.weight, plan.weight, plan.weightTo)) return true;
    if (plan.weight != null && (plan.unit ?? null) !== (actual.unit ?? null))
      return true;
    if (!inRange(actual.seconds, plan.seconds, plan.secondsTo)) return true;
    return false;
  });
}

export function liveSets(block: Block): WorkoutSet[] {
  return block.sets
    .filter(s => !s.removed)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function liveBlocks(session: WorkoutSession): Block[] {
  return session.blocks
    .filter(b => !b.removed)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export type LogOptions = {
  /** Add "(planned …)" where a done set differs from the plan. */
  showPlanDifferences?: boolean;
  /** For "Elapsed so far" while the workout is still going. */
  now?: Date;
};

function setLine(
  set: WorkoutSet,
  n: number,
  finished: boolean,
  opts: LogOptions
): string {
  const planned = set.plan ? coreOf(set.plan) : "";
  let text: string;
  if (set.status === "done" && set.actual) {
    text = formatParts(set.actual, { unknownReps: true });
    if (set.warmup) text += " (warm-up)";
    if (opts.showPlanDifferences !== false && differsFromPlan(set))
      text += ` (planned ${planned})`;
  } else if (set.status === "skipped") {
    text = planned ? `Skipped (planned ${planned})` : "Skipped";
  } else {
    const label = finished ? "Not done" : "Not done yet";
    text = planned ? `${label} (planned ${planned})` : label;
  }
  if (set.note.trim()) text += ` - ${set.note.trim()}`;
  return `${n}. ${text}`;
}

/** "1 hr 43 mins 25 seconds", the way the notes write it. */
export function formatLongDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const bits: string[] = [];
  if (h) bits.push(`${h} hr`);
  if (m) bits.push(`${m} ${m === 1 ? "min" : "mins"}`);
  if (s || bits.length === 0)
    bits.push(`${s} ${s === 1 ? "second" : "seconds"}`);
  return bits.join(" ");
}

/** "Tue, Dec 15, 2026" from a YYYY-MM-DD key, without time-zone drift. */
export function formatDay(dateKey: string): string {
  const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateKey;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function elapsedMs(session: WorkoutSession, now: Date): number | null {
  if (!session.startedAt) return null;
  const start = Date.parse(session.startedAt);
  const end = session.finishedAt
    ? Date.parse(session.finishedAt)
    : now.getTime();
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.max(0, end - start)
    : null;
}

export function blockLog(
  block: Block,
  finished: boolean,
  opts: LogOptions = {}
): string {
  const lines: string[] = [];
  const name = block.replaces
    ? `${block.name} (instead of ${block.replaces})`
    : block.name;
  lines.push(`${name}:`);
  const sets = liveSets(block);
  const touched = sets.some(s => s.status !== "pending");
  if (finished && sets.length > 0 && !touched) {
    const planned = sets
      .map(s => (s.plan ? coreOf(s.plan) : ""))
      .filter(Boolean);
    const same = planned.length > 1 && planned.every(p => p === planned[0]);
    const summary = same
      ? `${planned.length} sets of ${planned[0]}`
      : planned.join("; ");
    lines.push(planned.length ? `Not done (planned ${summary})` : "Not done");
  } else if (sets.length === 0) {
    lines.push(finished ? "Not done" : "No sets yet");
  } else {
    sets.forEach((set, i) => lines.push(setLine(set, i + 1, finished, opts)));
  }
  if (block.note.trim()) lines.push(`Note: ${block.note.trim()}`);
  return lines.join("\n");
}

/** The whole workout as plain text, ready to paste into a training chat. */
export function sessionLog(
  session: WorkoutSession,
  opts: LogOptions = {}
): string {
  const finished = session.status === "finished";
  const out: string[] = [];
  out.push(session.title.trim() || "Workout");
  out.push(formatDay(session.date));
  if (session.status !== "finished")
    out.push(session.startedAt ? "(in progress)" : "(not started)");
  for (const block of liveBlocks(session)) {
    out.push("");
    out.push(blockLog(block, finished, opts));
  }
  const tail: string[] = [];
  if (session.note.trim()) tail.push(`Notes: ${session.note.trim()}`);
  const ms = elapsedMs(session, opts.now ?? new Date());
  if (ms != null)
    tail.push(
      finished
        ? `Total time: ${formatLongDuration(ms)}`
        : `Elapsed so far: ${formatLongDuration(ms)}`
    );
  if (tail.length) out.push("", ...tail);
  return out.join("\n");
}

/** Several workouts, oldest first, for a chat that's choosing weights. */
export function sessionsLog(
  sessions: WorkoutSession[],
  opts: LogOptions = {}
): string {
  return [...sessions]
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.startedAt ?? a.createdAt).localeCompare(b.startedAt ?? b.createdAt)
    )
    .map(s => sessionLog(s, opts))
    .join("\n\n---\n\n");
}
