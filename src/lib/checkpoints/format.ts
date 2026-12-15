// Plain-text views of checkpoints. Shared by the app and the Cloudflare
// worker, so this file imports nothing and touches no browser APIs.

export type CheckpointForAI = { thread: string; body: string; saved_at: string };

function isoMinute(date: Date): string {
  return date.toISOString().slice(0, 16).replace("T", " ");
}

/** "today", "3 hours ago", "1 day ago", "12 days ago". */
export function describeAge(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function quote(body: string): string {
  return body
    .trim()
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

/**
 * What the private read-only link returns: the newest checkpoint per thread,
 * newest thread first, each quoted so its edges are unambiguous to a reader.
 */
export function formatCheckpointsForAI(items: readonly CheckpointForAI[], now: Date): string {
  const lines = [
    "# My latest checkpoints (read-only)",
    "",
    "Each entry is my own note about where I stopped, saved in Life OS. Continue from the entry for the thread we're working on.",
    `Fetched ${isoMinute(now)} UTC.`,
    "",
  ];
  if (items.length === 0) {
    lines.push("No checkpoints are saved yet.");
    return `${lines.join("\n")}\n`;
  }
  const ordered = [...items].sort((a, b) => b.saved_at.localeCompare(a.saved_at));
  for (const item of ordered) {
    const saved = new Date(item.saved_at);
    const when = Number.isNaN(saved.getTime())
      ? "Saved at an unknown time."
      : `Saved ${isoMinute(saved)} UTC (${describeAge(saved, now)}).`;
    lines.push(`## ${item.thread}`, when, "", quote(item.body), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** The message that opens a new chat on a checkpoint, in the owner's voice. */
export function resumeMessage(item: CheckpointForAI, savedLabel: string): string {
  return `Continue from where I left off on ${item.thread}. This is my checkpoint from ${savedLabel}, in my own words:\n\n${item.body.trim()}`;
}
