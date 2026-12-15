import { useEffect, useSyncExternalStore } from "react";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { workoutStore } from "@/lib/workout/account";

let wired = false;

// One set of listeners for the app: sync when the page comes back into view
// or the network returns, every 30 s while it's open, and pick up changes
// made in another tab.
function wireBrowserTriggers() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const kick = () => {
    if (document.visibilityState === "visible") void workoutStore.sync();
  };
  window.addEventListener("focus", kick);
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("storage", event => {
    if (event.key === workoutStore.deviceKey()) workoutStore.reloadFromDevice();
  });
  window.setInterval(kick, 30_000);
}

export function useWorkouts() {
  const { userId, isLoading } = useSupabaseSession();

  useEffect(() => {
    wireBrowserTriggers();
  }, []);

  useEffect(() => {
    if (!isLoading) workoutStore.setOwner(userId ?? null);
  }, [userId, isLoading]);

  const snapshot = useSyncExternalStore(
    workoutStore.subscribe,
    workoutStore.getSnapshot,
    workoutStore.getSnapshot
  );
  return {
    snapshot,
    store: workoutStore,
    userId: userId ?? null,
    sessionLoading: isLoading,
  };
}
