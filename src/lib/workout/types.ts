// A workout as Life OS keeps it: the plan exactly as pasted, the structure
// read from it, and what actually happened. Planned and actual values are
// kept apart: an imported plan says nothing about what was done.

export type Unit = "lb" | "kg";

/**
 * One measured piece of a set. A plain set has one part. A unilateral set has
 * one part per side, and a superset has one part per movement, each with its
 * label ("Right", "Curl"). Anything the source didn't state stays null.
 */
export type Part = {
  /** "Right", "Left", "Curl", "Pushdown", "Delt"; null for a plain set. */
  label: string | null;
  reps: number | null;
  /** Top of a planned range ("8-10" is reps 8, repsTo 10). */
  repsTo: number | null;
  weight: number | null;
  weightTo: number | null;
  /** Null when the source gave a number with no unit. Never guessed. */
  unit: Unit | null;
  /** "bodyweight" or "BW" was written. Added weight, if any, is in weight. */
  bodyweight: boolean;
  /** Time for cardio and holds. */
  seconds: number | null;
  secondsTo: number | null;
  /** Distance exactly as written, like "2000 m". */
  distance: string | null;
  /** Shown in parentheses: "2 up, 3 down", "1.5 reps", "tempo 3-1-1". Verbatim. */
  tags: string[];
  /** Shown after a plus: "machine weight unknown". Verbatim. */
  addons: string[];
  /** "1" or "1-2", as written. On a plan it is a target; on an actual set it was reported. */
  rir: string | null;
  rpe: string | null;
};

export type SetStatus = "pending" | "done" | "skipped";

export type WorkoutSet = {
  id: string;
  warmup: boolean;
  /** What the plan said for this set; null for a set added during the workout. */
  plan: Part[] | null;
  /** What was done; null until the set is confirmed. */
  actual: Part[] | null;
  status: SetStatus;
  note: string;
  /** When the set was confirmed (ISO). */
  doneAt: string | null;
  /** The plan line this set came from, verbatim. */
  source: string | null;
  order: number;
  /** Last change on any device (ms). The newer copy wins when devices merge. */
  u: number;
  removed?: boolean;
};

export type Block = {
  id: string;
  name: string;
  /** The planned exercise, when this one was substituted for it. */
  replaces: string | null;
  sets: WorkoutSet[];
  /** Lines about this exercise that aren't sets: tempo, rest, cues. Verbatim. */
  guidance: string[];
  /** This exercise's part of the pasted plan, verbatim. */
  source: string;
  /** What the importer couldn't read with confidence. */
  problems: string[];
  note: string;
  order: number;
  u: number;
  removed?: boolean;
};

export type SessionStatus = "planned" | "active" | "finished";

export type WorkoutSession = {
  v: 1;
  id: string;
  title: string;
  /** Local day of the workout, YYYY-MM-DD. */
  date: string;
  status: SessionStatus;
  startedAt: string | null;
  finishedAt: string | null;
  /** The pasted plan, exactly as pasted. */
  planText: string;
  /** Weights pasted separately, exactly as pasted. */
  weightsText: string;
  /** Plan lines that apply to the whole workout. Verbatim. */
  guidance: string[];
  note: string;
  blocks: Block[];
  createdAt: string;
  /** Last change to the fields above (not blocks or sets), in ms. */
  u: number;
  /** Discarded. Kept as a marker so other devices learn about it. */
  deletedAt: string | null;
};

export const EMPTY_PART: Part = {
  label: null,
  reps: null,
  repsTo: null,
  weight: null,
  weightTo: null,
  unit: null,
  bodyweight: false,
  seconds: null,
  secondsTo: null,
  distance: null,
  tags: [],
  addons: [],
  rir: null,
  rpe: null,
};

export function part(patch: Partial<Part>): Part {
  return { ...EMPTY_PART, tags: [], addons: [], ...patch };
}
