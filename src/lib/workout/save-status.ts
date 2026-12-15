import type { WorkoutSnapshot } from "./store";

/** Where this workout is stored right now, stated plainly. */
export function saveStatusText(
  snapshot: WorkoutSnapshot,
  sessionId: string | null
): { text: string; tone: "ok" | "wait" | "warn" | "bad" } {
  if (snapshot.deviceWriteFailed)
    return { text: "Not saved on this device. Copy the log now.", tone: "bad" };
  if (!snapshot.owner)
    return { text: "Saved on this device only (signed out)", tone: "warn" };
  const pending = sessionId
    ? snapshot.pendingIds.includes(sessionId)
    : snapshot.pendingIds.length > 0;
  if (!pending && snapshot.storage === "account")
    return { text: "Saved to your account", tone: "ok" };
  if (snapshot.storage === "checking")
    return {
      text: pending
        ? "Saved on this device, sending…"
        : "Checking your account…",
      tone: "wait",
    };
  if (!pending) {
    if (snapshot.storage === "offline")
      return { text: "Saved on this device · offline", tone: "wait" };
    return { text: "Saved on this device", tone: "wait" };
  }
  switch (snapshot.storage) {
    case "offline":
      return {
        text: "Saved on this device · sends when you're back online",
        tone: "wait",
      };
    case "no-table":
      return {
        text: "Saved on this device only · account storage isn't switched on yet",
        tone: "warn",
      };
    case "error":
      return {
        text: "Saved on this device · the account refused it, retrying",
        tone: "warn",
      };
    default:
      return { text: "Saved on this device, sending…", tone: "wait" };
  }
}
