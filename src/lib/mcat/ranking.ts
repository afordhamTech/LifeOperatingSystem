// Deterministic orderings for weak topics and recent errors (spec §14.6).
// A final unique key makes each order total, so results never reshuffle.
import type { McatErrorLog, McatTopic } from "@/lib/mcat/foundation";

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compareText(a, b);
}

export function rankWeakTopics(topics: McatTopic[], limit: number): McatTopic[] {
  return [...topics]
    .sort(
      (a, b) =>
        b.weakness - a.weakness ||
        b.retestUrgency - a.retestUrgency ||
        compareNullsLast(a.nextReviewDate, b.nextReviewDate) ||
        compareText(a.id, b.id),
    )
    .slice(0, limit);
}

export function rankRecentErrors(errors: McatErrorLog[], limit: number): McatErrorLog[] {
  return errors
    .filter((error) => !error.resolved)
    .sort(
      (a, b) =>
        compareText(b.date, a.date) ||
        compareText(b.createdAt ?? "", a.createdAt ?? "") ||
        compareText(a.id, b.id),
    )
    .slice(0, limit);
}
