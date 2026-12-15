import { useEffect, useSyncExternalStore } from "react";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { checkpointStore } from "@/lib/checkpoints/account";

let wired = false;

// One set of listeners for the whole app: sync when the page comes back into
// view or the network returns, every minute while it's open, and pick up
// saves made in another tab.
function wireBrowserTriggers() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const kick = () => {
    if (document.visibilityState === "visible") void checkpointStore.sync();
  };
  window.addEventListener("focus", kick);
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("storage", (event) => {
    if (event.key === checkpointStore.deviceKey()) checkpointStore.reloadFromDevice();
  });
  window.setInterval(kick, 60_000);
}

export function useCheckpoints() {
  const { userId, isLoading } = useSupabaseSession();

  useEffect(() => {
    wireBrowserTriggers();
  }, []);

  useEffect(() => {
    if (!isLoading) checkpointStore.setOwner(userId ?? null);
  }, [userId, isLoading]);

  const snapshot = useSyncExternalStore(checkpointStore.subscribe, checkpointStore.getSnapshot, checkpointStore.getSnapshot);
  return { snapshot, store: checkpointStore, userId: userId ?? null, sessionLoading: isLoading };
}
