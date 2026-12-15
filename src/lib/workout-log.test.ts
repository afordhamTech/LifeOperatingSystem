import { describe, expect, it } from "vitest";
import type { WorkoutLogRow } from "@/lib/supabase-types";
import {
  EMPTY_EXERCISE_DRAFT,
  EMPTY_WORKOUT_ENTRY,
  describeExercise,
  describeWorkout,
  draftForName,
  exerciseDraftProblem,
  exerciseFromDraft,
  exerciseNameSuggestions,
  findPreviousExercise,
  rowExercises,
  summarizeWorkoutWeek,
  workoutEntryFromRow,
  workoutEntryProblem,
  workoutPayload,
} from "@/lib/workout-log";

function row(overrides: Partial<WorkoutLogRow>): WorkoutLogRow {
  return {
    id: "row",
    user_id: "user",
    date: "2026-12-15",
    workout_type: null,
    exercises: [],
    duration_minutes: null,
    rpe: null,
    soreness: null,
    pain: null,
    energy: null,
    training_readiness: 0,
    notes: null,
    created_at: "2026-12-15T13:00:00Z",
    updated_at: "2026-12-15T13:00:00Z",
    ...overrides,
  };
}

describe("exercises", () => {
  it("needs a name, sets and reps; weight and RPE are optional", () => {
    expect(exerciseDraftProblem(EMPTY_EXERCISE_DRAFT)).toMatch(
      /Name the exercise/
    );
    expect(
      exerciseDraftProblem({
        ...EMPTY_EXERCISE_DRAFT,
        name: "Squat",
        sets: "3",
      })
    ).toMatch(/sets and reps for Squat/);
    expect(
      exerciseDraftProblem({
        ...EMPTY_EXERCISE_DRAFT,
        name: "Pull-up",
        sets: "3",
        reps: "8",
      })
    ).toBeNull();
    expect(
      exerciseDraftProblem({
        name: "Squat",
        sets: "3",
        reps: "5",
        weight: "-10",
        rpe: "",
      })
    ).toMatch(/Weight/);
    expect(
      exerciseDraftProblem({
        name: "Squat",
        sets: "3",
        reps: "5",
        weight: "",
        rpe: "11",
      })
    ).toMatch(/RPE/);
    expect(
      exerciseDraftProblem({
        name: "Squat",
        sets: "2.5",
        reps: "5",
        weight: "",
        rpe: "",
      })
    ).not.toBeNull();
  });

  it("stores blank weight and RPE as not recorded", () => {
    expect(
      exerciseFromDraft({
        name: " Pull-up ",
        sets: "3",
        reps: "8",
        weight: "",
        rpe: "",
      })
    ).toEqual({
      name: "Pull-up",
      sets: 3,
      reps: 8,
      weight: null,
      rpe: null,
    });
    expect(
      exerciseFromDraft({
        name: "Squat",
        sets: "3",
        reps: "5",
        weight: "225",
        rpe: "8",
      })
    ).toEqual({
      name: "Squat",
      sets: 3,
      reps: 5,
      weight: 225,
      rpe: 8,
    });
  });

  it("reads old rows and skips anything that isn't an exercise", () => {
    const old = row({
      exercises: [
        { name: "Squat", sets: 3, reps: 5, weight: 225, rpe: 7 },
        null,
        { sets: 3 },
        "Bench",
        { name: "Dip", sets: "3", reps: "10", weight: 0 },
      ],
    });
    expect(rowExercises(old)).toEqual([
      { name: "Squat", sets: 3, reps: 5, weight: 225, rpe: 7 },
      { name: "Dip", sets: 3, reps: 10, weight: 0, rpe: null },
    ]);
    expect(rowExercises(row({ exercises: null }))).toEqual([]);
    expect(rowExercises(null)).toEqual([]);
  });

  it("fills sets, reps and weight from the last time, but not RPE", () => {
    const rows = [
      row({
        date: "2026-11-20",
        exercises: [{ name: "Squat", sets: 5, reps: 5, weight: 205, rpe: 7 }],
      }),
      row({
        date: "2026-12-08",
        exercises: [{ name: "squat", sets: 3, reps: 5, weight: 215, rpe: 9 }],
      }),
    ];
    const previous = findPreviousExercise(rows, "SQUAT");
    expect(previous?.date).toBe("2026-12-08");
    expect(draftForName("Squat", previous?.exercise ?? null)).toEqual({
      name: "Squat",
      sets: "3",
      reps: "5",
      weight: "215",
      rpe: "",
    });
    expect(findPreviousExercise(rows, "Deadlift")).toBeNull();
    expect(draftForName("Deadlift", null)).toEqual({
      ...EMPTY_EXERCISE_DRAFT,
      name: "Deadlift",
    });
  });

  it("suggests common names plus ones logged before, without repeats", () => {
    const names = exerciseNameSuggestions([
      row({
        exercises: [
          { name: "squat", sets: 3, reps: 5 },
          { name: "Trap Bar Jump", sets: 4, reps: 3 },
        ],
      }),
    ]);
    expect(names.filter(name => name.toLowerCase() === "squat")).toEqual([
      "Squat",
    ]);
    expect(names).toContain("Trap Bar Jump");
  });

  it("describes an exercise in one line", () => {
    expect(
      describeExercise({ name: "Squat", sets: 3, reps: 5, weight: 225, rpe: 8 })
    ).toBe("Squat 3×5 @ 225 lb · RPE 8");
    expect(
      describeExercise({
        name: "Pull-up",
        sets: 3,
        reps: 8,
        weight: null,
        rpe: null,
      })
    ).toBe("Pull-up 3×8");
  });
});

describe("workout session", () => {
  it("needs at least one thing before saving", () => {
    expect(workoutEntryProblem(EMPTY_WORKOUT_ENTRY, [])).toMatch(
      /exercise, the minutes or a note/
    );
    expect(
      workoutEntryProblem({ durationMinutes: "45", notes: "" }, [])
    ).toBeNull();
    expect(
      workoutEntryProblem({ durationMinutes: "", notes: "Long walk" }, [])
    ).toBeNull();
    expect(
      workoutEntryProblem({ durationMinutes: "0", notes: "x" }, [])
    ).toMatch(/Minutes/);
  });

  it("writes no type, ratings or readiness, so saving over an old row keeps them", () => {
    const payload = workoutPayload(
      { durationMinutes: "50", notes: "  Felt strong  " },
      [{ name: "Squat", sets: 3, reps: 5, weight: 225, rpe: null }],
      "2026-12-15"
    );
    expect(payload).toEqual({
      date: "2026-12-15",
      exercises: [{ name: "Squat", sets: 3, reps: 5, weight: 225, rpe: null }],
      duration_minutes: 50,
      notes: "Felt strong",
    });
    for (const removed of [
      "workout_type",
      "rpe",
      "energy",
      "soreness",
      "pain",
      "training_readiness",
    ]) {
      expect(payload).not.toHaveProperty(removed);
    }
    expect(
      workoutPayload(EMPTY_WORKOUT_ENTRY, [], "2026-12-15").duration_minutes
    ).toBeNull();
  });

  it("loads a saved row back without inventing values", () => {
    expect(
      workoutEntryFromRow(row({ duration_minutes: 60, notes: "Hills" }))
    ).toEqual({
      durationMinutes: "60",
      notes: "Hills",
    });
    expect(workoutEntryFromRow(row({}))).toEqual(EMPTY_WORKOUT_ENTRY);
  });

  it("describes a session, with the type only where an old row has one", () => {
    expect(
      describeWorkout(
        row({
          workout_type: "Strength",
          duration_minutes: 60,
          exercises: [
            { name: "Squat", sets: 3, reps: 5, weight: 225, rpe: 8 },
            { name: "Pull-up", sets: 3, reps: 8, weight: 0, rpe: 7 },
          ],
        })
      )
    ).toBe("Strength · 60 min · Squat 3×5 @ 225 lb, Pull-up 3×8");
    expect(describeWorkout(row({ duration_minutes: 45 }))).toBe("45 min");
    expect(describeWorkout(row({}))).toBe("Logged");
  });

  it("counts logged sessions without treating missing days as rest", () => {
    expect(summarizeWorkoutWeek([])).toBe(
      "No sessions logged in the last 7 days."
    );
    expect(
      summarizeWorkoutWeek([
        row({ duration_minutes: 60 }),
        row({ duration_minutes: 45 }),
      ])
    ).toBe("2 sessions logged, 105 min in all.");
    expect(summarizeWorkoutWeek([row({})])).toBe("1 session logged.");
  });
});
