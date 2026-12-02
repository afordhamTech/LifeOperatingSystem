// Instant-resume mirror of the running timer. The durable store is
// mcat_foundation_states.active_session (spec §3 decision 6); this copy only
// lets a reload paint the timer before the network answers. Storage is
// injectable so the module is testable outside a browser.
import { normalizeActiveMcatSession, type ActiveMcatSession } from "@/lib/mcat/foundation";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const MIRROR_KEY = "lifeee:mcat-active-session:v2";
// The legacy page kept the running timer here; read it once so a timer that
// was running at cutover still resumes instantly.
const LEGACY_KEY = "lifeee:mcat-active-session:v1";

function browserStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null; // storage disabled (e.g. some private modes)
  }
}

function parse(raw: string | null): ActiveMcatSession | null {
  if (!raw) return null;
  try {
    return normalizeActiveMcatSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function readActiveSessionMirror(storage: StorageLike | null = browserStorage()): ActiveMcatSession | null {
  if (!storage) return null;
  return parse(storage.getItem(MIRROR_KEY)) ?? parse(storage.getItem(LEGACY_KEY));
}

export function writeActiveSessionMirror(
  session: ActiveMcatSession | null,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(LEGACY_KEY);
    if (session) storage.setItem(MIRROR_KEY, JSON.stringify(session));
    else storage.removeItem(MIRROR_KEY);
  } catch {
    // Quota or privacy errors only cost instant resume; Supabase is durable.
  }
}
