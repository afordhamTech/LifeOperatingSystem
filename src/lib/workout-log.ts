// What the Workout page records: exercises with sets, reps and weight, the
// minutes, and your own words. The workout type, the 1-10 session ratings
// (RPE, energy, soreness, pain) and the training readiness score were removed
// in the field audit. Old rows keep what they stored, and saving over one
// leaves those columns untouched.
import type { WorkoutLogRow } from "@/lib/supabase-types";

/** One exercise as stored in workout_logs.exercises. Old rows always have weight and rpe. */
export type Exercise = {
  name: string;
  sets: number;
  reps: number;
  weight?: number | null;
  rpe?: number | null;
};

/** The add-an-exercise inputs, as typed. Blank weight or RPE means not recorded. */
export type ExerciseDraft = {
  name: string;
  sets: string;
  reps: string;
  weight: string;
  rpe: string;
};

export const EMPTY_EXERCISE_DRAFT: ExerciseDraft = {
  name: "",
  sets: "",
  reps: "",
  weight: "",
  rpe: "",
};

export type WorkoutEntry = {
  /** Raw input; "" means not recorded. */
  durationMinutes: string;
  notes: string;
};

export const EMPTY_WORKOUT_ENTRY: WorkoutEntry = {
  durationMinutes: "",
  notes: "",
};

/** Suggestions for the exercise name box; anything else can be typed. */
export const COMMON_EXERCISES = [
  "Squat",
  "Bench Press",
  "Deadlift",
  "Overhead Press",
  "Barbell Row",
  "Pull-up",
  "Dip",
  "Lunge",
  "Romanian Deadlift",
  "Leg Press",
];

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** The exercises stored on a row, skipping anything that isn't one. */
export function rowExercises(
  row: Pick<WorkoutLogRow, "exercises"> | null
): Exercise[] {
  if (!row || !Array.isArray(row.exercises)) return [];
  const exercises: Exercise[] = [];
  for (const item of row.exercises as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    const name = typeof value.name === "string" ? value.name.trim() : "";
    if (!name) continue;
    exercises.push({
      name,
      sets: finiteNumber(value.sets) ?? 0,
      reps: finiteNumber(value.reps) ?? 0,
      weight: finiteNumber(value.weight),
      rpe: finiteNumber(value.rpe),
    });
  }
  return exercises;
}

function wholePositive(value: string): number | null {
  const n = Number(value.trim());
  return value.trim() !== "" && Number.isInteger(n) && n > 0 ? n : null;
}

/** Why the exercise can't be added yet, or null when it can. */
export function exerciseDraftProblem(draft: ExerciseDraft): string | null {
  if (!draft.name.trim()) return "Name the exercise first.";
  if (wholePositive(draft.sets) == null || wholePositive(draft.reps) == null) {
    return `Enter the sets and reps for ${draft.name.trim()}.`;
  }
  const weight = draft.weight.trim();
  if (weight && !(Number(weight) >= 0))
    return "Weight should be a number of pounds.";
  const rpe = draft.rpe.trim();
  if (rpe && !(Number(rpe) >= 1 && Number(rpe) <= 10))
    return "RPE should be from 1 to 10.";
  return null;
}

/** Only call when exerciseDraftProblem returned null. */
export function exerciseFromDraft(draft: ExerciseDraft): Exercise {
  const weight = draft.weight.trim();
  const rpe = draft.rpe.trim();
  return {
    name: draft.name.trim(),
    sets: Number(draft.sets),
    reps: Number(draft.reps),
    weight: weight ? Number(weight) : null,
    rpe: rpe ? Number(rpe) : null,
  };
}

/** The most recent time this exercise was logged in `rows`, by name (any case). */
export function findPreviousExercise(
  rows: WorkoutLogRow[],
  name: string
): { exercise: Exercise; date: string } | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  const newestFirst = [...rows].sort((a, b) =>
    String(b.date).localeCompare(String(a.date))
  );
  for (const row of newestFirst) {
    const match = rowExercises(row).find(
      exercise => exercise.name.toLowerCase() === wanted
    );
    if (match) return { exercise: match, date: row.date };
  }
  return null;
}

/**
 * The draft for `name`, with sets, reps and weight from the last time it was
 * logged. RPE is left blank: last time's effort isn't today's.
 */
export function draftForName(
  name: string,
  previous: Exercise | null
): ExerciseDraft {
  if (!previous) return { ...EMPTY_EXERCISE_DRAFT, name };
  return {
    name,
    sets: previous.sets > 0 ? String(previous.sets) : "",
    reps: previous.reps > 0 ? String(previous.reps) : "",
    weight: previous.weight != null ? String(previous.weight) : "",
    rpe: "",
  };
}

/** Exercise names to suggest: the common ones plus any logged before, without repeats. */
export function exerciseNameSuggestions(rows: WorkoutLogRow[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const name of [
    ...COMMON_EXERCISES,
    ...rows.flatMap(row => rowExercises(row).map(e => e.name)),
  ]) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

/** "Squat 3×5 @ 225 lb · RPE 8" */
export function describeExercise(exercise: Exercise): string {
  let text = `${exercise.name} ${exercise.sets}×${exercise.reps}`;
  if (exercise.weight) text += ` @ ${exercise.weight} lb`;
  if (exercise.rpe != null) text += ` · RPE ${exercise.rpe}`;
  return text;
}

export function workoutEntryFromRow(row: WorkoutLogRow): WorkoutEntry {
  return {
    durationMinutes:
      row.duration_minutes == null ? "" : String(row.duration_minutes),
    notes: row.notes ?? "",
  };
}

/** Why the session can't be saved yet, or null when it can. */
export function workoutEntryProblem(
  entry: WorkoutEntry,
  exercises: Exercise[]
): string | null {
  const minutes = entry.durationMinutes.trim();
  if (minutes && !(Number(minutes) > 0))
    return "Minutes should be a number, like 45.";
  if (exercises.length === 0 && !minutes && !entry.notes.trim()) {
    return "Add an exercise, the minutes or a note first.";
  }
  return null;
}

/**
 * The columns the Workout page writes. Columns it no longer asks about
 * (workout_type, rpe, energy, soreness, pain, training_readiness) are left
 * out, so saving over an old row keeps what that row already had.
 */
export function workoutPayload(
  entry: WorkoutEntry,
  exercises: Exercise[],
  dateKey: string
) {
  const minutes = entry.durationMinutes.trim();
  return {
    date: dateKey,
    exercises,
    duration_minutes: minutes ? Math.round(Number(minutes)) : null,
    notes: entry.notes.trim() || null,
  };
}

/** "Strength · 60 min · Squat 3×5 @ 225 lb, Bench Press 3×5 @ 185 lb" (type only on old rows). */
export function describeWorkout(row: WorkoutLogRow): string {
  const parts: string[] = [];
  if (row.workout_type) parts.push(row.workout_type);
  if (row.duration_minutes) parts.push(`${row.duration_minutes} min`);
  const exercises = rowExercises(row);
  if (exercises.length) {
    parts.push(
      exercises
        .map(exercise => describeExercise({ ...exercise, rpe: null }))
        .join(", ")
    );
  }
  return parts.length ? parts.join(" · ") : "Logged";
}

/** One line about the sessions in `rows`. Days with nothing logged are not counted as rest days. */
export function summarizeWorkoutWeek(rows: WorkoutLogRow[]): string {
  if (rows.length === 0) return "No sessions logged in the last 7 days.";
  const sessions = rows.length === 1 ? "1 session" : `${rows.length} sessions`;
  const minutes = rows.reduce(
    (sum, row) => sum + (finiteNumber(row.duration_minutes) ?? 0),
    0
  );
  return minutes > 0
    ? `${sessions} logged, ${minutes} min in all.`
    : `${sessions} logged.`;
}
