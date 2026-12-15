import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { fileOpener } from "@/components/school/materials";
import { schoolFolder } from "@/lib/school/browser";
import type { SchoolSnapshot, SchoolStore } from "@/lib/school/store";

let wired = false;
let lastFocusRead = 0;

// Read the folder again when the page comes back into view, so files added
// in Finder show up without a button. At most every 30 seconds.
function wireRefresh() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const kick = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastFocusRead < 30_000) return;
    lastFocusRead = Date.now();
    void schoolFolder.refresh();
  };
  window.addEventListener("focus", kick);
  document.addEventListener("visibilitychange", kick);
}

export function useSchoolFolder() {
  useEffect(() => {
    void schoolFolder.start();
    wireRefresh();
  }, []);
  const snapshot = useSyncExternalStore(schoolFolder.subscribe, schoolFolder.getSnapshot, schoolFolder.getSnapshot);
  return { snapshot, folder: schoolFolder };
}

/**
 * Opens folder files from clicks. When the folder is open for this visit only
 * (browsers without folder access), pages open in this tab, where the folder is.
 */
export function useSchoolFileOpener(snapshot: SchoolSnapshot, folder: SchoolStore) {
  const navigate = useNavigate();
  const sameTab = snapshot.sourceKind === "this-visit";
  return useMemo(
    () =>
      fileOpener(
        folder,
        sameTab
          ? (href: string) => {
              void navigate(href);
            }
          : undefined,
      ),
    [folder, navigate, sameTab],
  );
}
