import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { SyncBadge } from "@/components/SyncBadge";
import type { WorkoutLogRow } from "@/lib/supabase-types";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { useToday } from "@/hooks/useToday";
import { runSupabasePersistence } from "@/lib/persistence-runner";
import {
  fetchWorkoutLog,
  fetchWorkoutLogs,
  upsertWorkoutLog,
} from "@/lib/lifeee-persistence";
import { PageDecisionHeader } from "@/components/ui-kit";
import { dateKeyDaysBefore, formatDateKeyLabel } from "@/lib/date-label";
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
  type Exercise,
  type ExerciseDraft,
  type WorkoutEntry,
} from "@/lib/workout-log";

/** How far back "last time" looks for an exercise's sets, reps and weight. */
const LOOKBACK_DAYS = 56;

const labelClass = "mb-1 block text-xs text-[#6f685f]";

export default function WorkoutPage() {
  const today = useToday();
  const {
    hasSupabaseConfig,
    isLoading: sessionLoading,
    userId,
  } = useSupabaseSession();
  const [entry, setEntry] = useState<WorkoutEntry>(EMPTY_WORKOUT_ENTRY);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [draft, setDraft] = useState<ExerciseDraft>(EMPTY_EXERCISE_DRAFT);
  // True while the draft's numbers came from "last time" and haven't been edited.
  const [draftAutoFilled, setDraftAutoFilled] = useState(false);
  const [recent, setRecent] = useState<WorkoutLogRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remoteLoadedRef = useRef(false);
  const { syncStatus, setSyncStatus } = useSyncStatus("local");

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (sessionLoading) {
        setIsLoading(true);
        setSyncStatus("waiting");
        return;
      }

      if (!hasSupabaseConfig || !userId) {
        if (!active) return;
        remoteLoadedRef.current = false;
        setIsLoading(false);
        setNotice(
          hasSupabaseConfig
            ? "Not signed in. Sign in to save; nothing on this page is kept until then."
            : "Sign-in is unavailable right now, so nothing on this page can be saved."
        );
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return;
      }

      setIsLoading(true);
      setError(null);
      setNotice(null);
      setSyncStatus("loading");

      try {
        const [todayWorkout, recentRows] = await Promise.all([
          fetchWorkoutLog(userId, today),
          fetchWorkoutLogs(
            userId,
            dateKeyDaysBefore(today, LOOKBACK_DAYS - 1),
            today
          ),
        ]);

        if (!active) return;

        setEntry(
          todayWorkout ? workoutEntryFromRow(todayWorkout) : EMPTY_WORKOUT_ENTRY
        );
        setExercises(todayWorkout ? rowExercises(todayWorkout) : []);
        setRecent(recentRows);
        remoteLoadedRef.current = true;
        setIsLoading(false);
        setSyncStatus(todayWorkout ? "saved" : "local");
      } catch (loadError) {
        if (!active) return;
        remoteLoadedRef.current = false;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load workout logs."
        );
        setIsLoading(false);
        setSyncStatus("error");
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [hasSupabaseConfig, sessionLoading, setSyncStatus, today, userId]);

  const earlier = recent.filter(row => row.date < today);
  const previous = findPreviousExercise(earlier, draft.name);
  const suggestions = exerciseNameSuggestions(recent);
  const weekStart = dateKeyDaysBefore(today, 6);
  const week = recent.filter(row => row.date >= weekStart);
  const weekNewestFirst = [...week].sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  const updateEntry = (patch: Partial<WorkoutEntry>) =>
    setEntry(current => ({ ...current, ...patch }));

  const changeExerciseName = (name: string) => {
    const numbersBlank =
      !draft.sets && !draft.reps && !draft.weight && !draft.rpe;
    if (numbersBlank || draftAutoFilled) {
      const last = findPreviousExercise(earlier, name)?.exercise ?? null;
      setDraft(draftForName(name, last));
      setDraftAutoFilled(last != null);
    } else {
      setDraft(current => ({ ...current, name }));
    }
  };

  const changeDraftNumber = (patch: Partial<ExerciseDraft>) => {
    setDraft(current => ({ ...current, ...patch }));
    setDraftAutoFilled(false);
  };

  const handleAddExercise = () => {
    const problem = exerciseDraftProblem(draft);
    if (problem) {
      setNotice(problem);
      return;
    }
    setExercises(current => [...current, exerciseFromDraft(draft)]);
    setDraft(EMPTY_EXERCISE_DRAFT);
    setDraftAutoFilled(false);
    setNotice(null);
  };

  const removeExercise = (index: number) => {
    setExercises(current => current.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    // An exercise typed in but not added yet is saved with the rest.
    let list = exercises;
    if (draft.name.trim()) {
      const problem = exerciseDraftProblem(draft);
      if (problem) {
        setNotice(`${problem} Or clear the exercise box to save without it.`);
        return;
      }
      list = [...exercises, exerciseFromDraft(draft)];
    }

    const problem = workoutEntryProblem(entry, list);
    if (problem) {
      setNotice(problem);
      return;
    }

    if (!userId) {
      setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
      setNotice(
        hasSupabaseConfig
          ? "Needs sign-in. This is not saved yet."
          : "Sign-in is unavailable, so this can't be saved."
      );
      return;
    }

    setIsSaving(true);
    setError(null);
    setNotice(null);
    setSyncStatus("saving");

    const result = await runSupabasePersistence({
      hasSupabaseConfig,
      userId,
      hasLoadedRemote: remoteLoadedRef.current,
      operation: () =>
        upsertWorkoutLog(userId, workoutPayload(entry, list, today)),
    });

    if (result.ok) {
      setExercises(list);
      setDraft(EMPTY_EXERCISE_DRAFT);
      setDraftAutoFilled(false);
      if (result.data) {
        const saved = result.data as WorkoutLogRow;
        setRecent(current => [
          ...current.filter(row => row.date !== today),
          saved,
        ]);
      }
      setNotice("Saved.");
      setSyncStatus(result.status);
    } else {
      setError(result.error);
      setSyncStatus(result.status);
    }

    setIsSaving(false);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageDecisionHeader
        title="Workout"
        question="What you did today. Log as much or as little as you like."
      >
        <SyncBadge status={syncStatus} />
      </PageDecisionHeader>

      <section className="card-surface p-5">
        <h2 className="mb-4 text-sm font-semibold text-[#25313c]">Today</h2>

        {error ? (
          <p className="mb-4 rounded border border-[#c97a73]/30 bg-[#c97a73]/10 px-3 py-2 text-xs text-[#c97a73]">
            {error}
          </p>
        ) : null}

        {notice ? (
          <p className="mb-4 rounded border border-[#ddd4c6] bg-[#fdfaf4] px-3 py-2 text-xs text-[#6f685f]">
            {notice}
          </p>
        ) : null}

        <h3 className="text-xs font-medium text-[#25313c]">
          Exercises (optional)
        </h3>
        {exercises.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {exercises.map((exercise, index) => (
              <li
                key={`${exercise.name}-${index}`}
                className="flex items-center justify-between gap-3 rounded bg-[#f0ebe2] px-3 py-2"
              >
                <span className="text-sm text-[#25313c]">
                  {describeExercise(exercise)}
                </span>
                <button
                  type="button"
                  onClick={() => removeExercise(index)}
                  aria-label={`Remove ${exercise.name}`}
                  className="text-[#8c8478] transition-colors hover:text-[#c97a73]"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="mt-3 grid grid-cols-4 gap-2">
          <div className="col-span-4">
            <label htmlFor="exercise-name" className={labelClass}>
              Exercise
            </label>
            <input
              id="exercise-name"
              type="text"
              list="exercise-names"
              autoComplete="off"
              placeholder="Squat, pull-up, anything"
              value={draft.name}
              onChange={e => changeExerciseName(e.target.value)}
              className="input-dark w-full"
            />
            <datalist id="exercise-names">
              {suggestions.map(name => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="exercise-sets" className={labelClass}>
              Sets
            </label>
            <input
              id="exercise-sets"
              type="number"
              min={1}
              inputMode="numeric"
              value={draft.sets}
              onChange={e => changeDraftNumber({ sets: e.target.value })}
              className="input-dark w-full"
            />
          </div>
          <div>
            <label htmlFor="exercise-reps" className={labelClass}>
              Reps
            </label>
            <input
              id="exercise-reps"
              type="number"
              min={1}
              inputMode="numeric"
              value={draft.reps}
              onChange={e => changeDraftNumber({ reps: e.target.value })}
              className="input-dark w-full"
            />
          </div>
          <div>
            <label htmlFor="exercise-weight" className={labelClass}>
              Weight, lb
            </label>
            <input
              id="exercise-weight"
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={draft.weight}
              onChange={e => changeDraftNumber({ weight: e.target.value })}
              className="input-dark w-full"
            />
          </div>
          <div>
            <label htmlFor="exercise-rpe" className={labelClass}>
              RPE
            </label>
            <input
              id="exercise-rpe"
              type="number"
              min={1}
              max={10}
              step="0.5"
              inputMode="decimal"
              value={draft.rpe}
              onChange={e => changeDraftNumber({ rpe: e.target.value })}
              className="input-dark w-full"
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#8c8478]">
            {previous
              ? `Last time, ${formatDateKeyLabel(previous.date)}: ${describeExercise({ ...previous.exercise, rpe: null })}`
              : "Weight and RPE are optional."}
          </p>
          <button
            type="button"
            onClick={handleAddExercise}
            className="inline-flex items-center gap-1 rounded border border-[#ddd4c6] px-3 py-1.5 text-xs text-[#25313c] hover:bg-[#f7f3ed]"
          >
            <Plus size={12} />
            Add exercise
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="workout-minutes" className={labelClass}>
              Minutes (optional)
            </label>
            <input
              id="workout-minutes"
              type="number"
              min={1}
              inputMode="numeric"
              value={entry.durationMinutes}
              onChange={e => updateEntry({ durationMinutes: e.target.value })}
              className="input-dark w-full"
            />
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="workout-notes" className={labelClass}>
            Notes (optional)
          </label>
          <textarea
            id="workout-notes"
            className="input-dark h-20 w-full resize-none"
            placeholder="What you did and how it went, like a long run or a knee that hurt on jumps"
            value={entry.notes}
            onChange={e => updateEntry({ notes: e.target.value })}
          />
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="btn-primary mt-4 inline-flex w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isSaving || isLoading || sessionLoading}
        >
          {isSaving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Save size={14} />
          )}
          {isSaving ? "Saving..." : "Save"}
        </button>
      </section>

      <section className="card-surface p-5">
        <h2 className="text-sm font-semibold text-[#25313c]">Last 7 days</h2>
        <p className="mt-1 text-sm text-[#6f685f]">
          {summarizeWorkoutWeek(week)}
        </p>
        {weekNewestFirst.length > 0 ? (
          <ul className="mt-3 divide-y divide-[#e3d8c9]">
            {weekNewestFirst.map(row => (
              <li key={row.id} className="py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm text-[#25313c]">
                    {formatDateKeyLabel(row.date)}
                  </span>
                  <span className="text-xs text-[#6f685f]">
                    {describeWorkout(row)}
                  </span>
                </div>
                {row.notes ? (
                  <p className="mt-0.5 text-xs text-[#8c8478]">{row.notes}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
