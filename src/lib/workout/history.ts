// Earlier workouts as text for a training chat: the last few sessions, or
// every recent time one exercise was done.
import { blockLog, formatDay, liveBlocks } from "./format";
import { nameSimilarity } from "./names";
import type { WorkoutSession } from "./types";

export const SAME_EXERCISE = 0.6;

/** Every exercise name in these workouts, most recent first, without near-repeats. */
export function exerciseNames(sessions: WorkoutSession[]): string[] {
  const names: string[] = [];
  for (const session of sessions) {
    for (const block of liveBlocks(session)) {
      if (!names.some(n => nameSimilarity(n, block.name) >= 0.99))
        names.push(block.name);
    }
  }
  return names;
}

/**
 * The recent times an exercise was done, oldest first, each with the
 * workout's title and date. Null when it wasn't found.
 */
export function exerciseHistory(
  sessions: WorkoutSession[],
  name: string,
  limit = 5
): string | null {
  const hits: string[] = [];
  const newestFirst = [...sessions].sort((a, b) =>
    b.date.localeCompare(a.date)
  );
  for (const session of newestFirst) {
    if (session.status !== "finished") continue;
    const blocks = liveBlocks(session).filter(
      block =>
        nameSimilarity(block.name, name) >= SAME_EXERCISE ||
        (block.replaces != null &&
          nameSimilarity(block.replaces, name) >= SAME_EXERCISE)
    );
    for (const block of blocks) {
      if (block.sets.every(s => s.removed || s.status === "pending")) continue;
      hits.push(
        `${session.title.trim() || "Workout"} (${formatDay(session.date)})\n${blockLog(block, true)}`
      );
    }
    if (hits.length >= limit) break;
  }
  if (hits.length === 0) return null;
  const count =
    hits.length === 1 ? "the last time" : `the last ${hits.length} times`;
  return [
    `${name}, ${count} (oldest first):`,
    ...hits.slice(0, limit).reverse(),
  ].join("\n\n");
}
