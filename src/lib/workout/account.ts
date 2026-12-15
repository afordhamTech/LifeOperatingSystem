// The account side of the workout store (Supabase table workout_sessions),
// and the one store the app shares.
import { supabase } from "@/lib/supabase-client";
import { elapsedMs } from "./format";
import {
  createWorkoutStore,
  type RemoteRow,
  type WorkoutRemote,
} from "./store";
import type { WorkoutSession } from "./types";

const TABLE = "workout_sessions";
const TIMEOUT_MS = 12_000;

/** Gives up on a request that hangs (a gym basement), so the page can say so. */
function withTimeout<T>(
  run: (signal: AbortSignal) => PromiseLike<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  return Promise.resolve(run(controller.signal))
    .catch((error: unknown) => {
      if (controller.signal.aborted) throw new Error("The account timed out.");
      throw error;
    })
    .finally(() => clearTimeout(timer));
}

/** The searchable columns beside the full document in body. */
export function rowFor(userId: string, session: WorkoutSession, rev: number) {
  const ms =
    session.status === "finished" ? elapsedMs(session, new Date()) : null;
  return {
    id: session.id,
    user_id: userId,
    date: session.date,
    title: session.title || null,
    status: session.status,
    started_at: session.startedAt,
    finished_at: session.finishedAt,
    duration_min: ms != null ? Math.round(ms / 60_000) : null,
    notes: session.note.trim() || null,
    plan_text: session.planText,
    body: session,
    rev,
    deleted_at: session.deletedAt,
  };
}

const remote: WorkoutRemote | null = supabase
  ? {
      async fetchRecent(limit) {
        const { data, error } = await withTimeout(signal =>
          supabase!
            .from(TABLE)
            .select("id, rev, body")
            .gt("rev", 0)
            .order("date", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(limit)
            .abortSignal(signal)
        );
        if (error) throw error;
        return (data ?? []) as RemoteRow[];
      },
      async fetchOne(id) {
        const { data, error } = await withTimeout(signal =>
          supabase!
            .from(TABLE)
            .select("id, rev, body")
            .eq("id", id)
            .abortSignal(signal)
            .maybeSingle()
        );
        if (error) throw error;
        return (data as RemoteRow | null) ?? null;
      },
      async insert(userId, session, rev) {
        const { data, error } = await withTimeout(signal =>
          supabase!
            .from(TABLE)
            .upsert(rowFor(userId, session, rev), {
              onConflict: "id",
              ignoreDuplicates: true,
            })
            .select("id")
            .abortSignal(signal)
        );
        if (error) throw error;
        return (data ?? []).length > 0;
      },
      async update(userId, session, expectedRev, nextRev) {
        const { data, error } = await withTimeout(signal =>
          supabase!
            .from(TABLE)
            .update(rowFor(userId, session, nextRev))
            .eq("id", session.id)
            .eq("rev", expectedRev)
            .select("id")
            .abortSignal(signal)
        );
        if (error) throw error;
        return (data ?? []).length > 0;
      },
    }
  : null;

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const workoutStore = createWorkoutStore({
  remote,
  storage: browserStorage(),
  isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
});
