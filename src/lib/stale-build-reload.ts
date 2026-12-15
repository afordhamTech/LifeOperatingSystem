/**
 * After a deploy, a tab that was already open still asks for the old build's
 * page files, which no longer exist. Opening another page then fails to load.
 * Reloading picks up the new build. This reloads once on that failure, and
 * not again within a short window, so a real outage shows an error instead
 * of reloading forever.
 */

const RELOAD_KEY = "lifeee.staleBuildReloadAt";
const RETRY_WINDOW_MS = 30_000;

type ReloadStorage = Pick<Storage, "getItem" | "setItem">;

export function shouldReloadForStaleBuild(
  storage: ReloadStorage | null,
  now = Date.now()
): boolean {
  if (!storage) return false;
  try {
    const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
    if (Number.isFinite(last) && now - last < RETRY_WINDOW_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** True for the errors browsers give when a page file can't be loaded. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|valid JavaScript MIME type|Unable to preload CSS/i.test(
    message
  );
}

export function installStaleBuildReload(win: Window = window) {
  win.addEventListener("vite:preloadError", event => {
    let storage: ReloadStorage | null = null;
    try {
      storage = win.sessionStorage;
    } catch {
      storage = null;
    }
    if (!shouldReloadForStaleBuild(storage)) return; // let the page's error screen show
    event.preventDefault();
    win.location.reload();
  });
}
