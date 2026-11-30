// Display helpers shared by the MCAT components (ported from the legacy page).
import type { McatPriorityLabel, McatTopic, McatTopicStatus } from "@/lib/mcat/foundation";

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

export const MCAT_CHART_COLORS = ["#6b87ae", "#9a7bbd", "#c39a4e", "#6a9a74", "#c97a73", "#8c8478", "#5d6d7e"];

/** Copy text, falling back to a hidden textarea where the Clipboard API is blocked. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
  }
}

/** Why a topic is worth studying now (ported from the legacy page). */
export function topicRecommendationReason(topic: McatTopic | null): string {
  if (!topic) return "Start with one foundation topic so the study queue has real data.";
  if (topic.title === "Acid base chemistry") return "Acid-base chemistry supports buffers, titrations, and equilibrium.";
  if (topic.priorityLabel === "CARS Always Available") return "CARS improves through frequent passages and exact miss classification.";
  if (topic.flashcardsDue > 0) return `${topic.flashcardsDue} flashcards are due, so review will pay off quickly.`;
  if (!topic.lastReviewed) return "This topic has not been revisited yet, so it needs a first clean pass.";
  if (topic.weakness >= 7) return "It is still a weak foundation topic and can unlock related passages.";
  return `${topic.unit} is useful enough to keep warm.`;
}

export const SRS_LABELS: Record<1 | 2 | 3 | 4, string> = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
