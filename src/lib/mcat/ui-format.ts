// Display helpers shared by the MCAT components (ported from the legacy page).
import type { McatPriorityLabel, McatTopicStatus } from "@/lib/mcat/foundation";

export { formatAccuracy } from "@/lib/mcat/insights";

export function priorityClass(label: McatPriorityLabel): string {
  if (label === "Study Now") return "bg-primary/10 text-primary border-primary/25";
  if (label === "CARS Always Available") return "bg-violet-500/10 text-violet-600 border-violet-500/25 dark:text-violet-300";
  if (label === "Preview Lightly") return "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300";
  return "bg-muted text-muted-foreground border-border";
}

export function statusBadge(status: McatTopicStatus): string {
  if (status === "MCAT ready" || status === "Practice ready") return "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300";
  if (status === "Stable" || status === "Practiced") return "bg-primary/10 text-primary border-primary/25";
  if (status === "Reviewed" || status === "Learning now") return "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300";
  return "bg-muted text-muted-foreground border-border";
}

export function formatHms(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => v.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "Jun 5" style label for a YYYY-MM-DD date (local, no UTC shift). */
export function formatDayLabel(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? dateKey
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function pluralize(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
