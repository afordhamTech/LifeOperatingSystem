// The real account side of the checkpoint store (Supabase), and the one
// store the app shares.
import { supabase } from "@/lib/supabase-client";
import { createCheckpointStore, type AccountRow, type CheckpointRemote } from "./store";
import type { Checkpoint } from "./types";

const COLUMNS = "id, thread, body, source, saved_at, updated_at, archived_at";

const remote: CheckpointRemote | null = supabase
  ? {
      async fetchRecent(limit) {
        const { data, error } = await supabase!
          .from("life_checkpoints")
          .select(COLUMNS)
          .order("saved_at", { ascending: false })
          .limit(limit);
        if (error) throw error;
        return (data ?? []) as Checkpoint[];
      },
      async upsert(rows: AccountRow[]) {
        const { error } = await supabase!.from("life_checkpoints").upsert(rows, { onConflict: "id" });
        if (error) throw error;
      },
      async remove(ids) {
        const { error } = await supabase!.from("life_checkpoints").delete().in("id", ids);
        if (error) throw error;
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

export const checkpointStore = createCheckpointStore({
  remote,
  storage: browserStorage(),
  isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
});
