// Plain-text wording for checkpoints: how old one is, and the message that
// opens a new chat on it.

/** "just now", "30 minutes ago", "3 hours ago", "1 day ago", "12 days ago". */
export function describeAge(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export type ResumeItem = { thread: string; body: string };

/**
 * The message that opens a new chat on a checkpoint. It doesn't claim the
 * text is the owner's own words (it may have been copied out of a chat), and
 * it asks the next chat to treat it as notes to check, not settled facts.
 */
export function resumeMessage(item: ResumeItem, savedLabel: string): string {
  return `Continue from where I left off on ${item.thread}. Here is the checkpoint I saved ${savedLabel}. Treat it as my working notes, not as settled facts:\n\n${item.body.trim()}`;
}
