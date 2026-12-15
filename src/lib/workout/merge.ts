// Merging two copies of the same workout (this phone's and the account's).
// Each set, each exercise and the workout's own fields keep the newer
// version by their change stamp, so a set confirmed on one device and a note
// added on another both survive. A discard sticks.
import type { Block, WorkoutSession, WorkoutSet } from "./types";

function newer<T extends { u: number }>(a: T, b: T): T {
  if (a.u !== b.u) return a.u > b.u ? a : b;
  // Same stamp, different content: pick one the same way on every device.
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function unionById<T extends { id: string }>(
  a: T[],
  b: T[],
  pick: (x: T, y: T) => T
): T[] {
  const byId = new Map<string, T>();
  for (const item of a) byId.set(item.id, item);
  for (const item of b) {
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? pick(existing, item) : item);
  }
  return [...byId.values()];
}

function mergeBlock(a: Block, b: Block): Block {
  const winner = newer(a, b);
  const sets = unionById<WorkoutSet>(a.sets, b.sets, newer);
  return { ...winner, sets };
}

export function mergeSessions(
  a: WorkoutSession,
  b: WorkoutSession
): WorkoutSession {
  const meta = newer(a, b);
  const deletedAt =
    [a.deletedAt, b.deletedAt].filter((d): d is string => !!d).sort()[0] ??
    null;
  return {
    ...meta,
    deletedAt,
    blocks: unionById<Block>(a.blocks, b.blocks, mergeBlock),
  };
}

/** A stable text for comparing two copies (order of arrays doesn't matter). */
export function fingerprint(session: WorkoutSession): string {
  const blocks = [...session.blocks]
    .sort((x, y) => x.id.localeCompare(y.id))
    .map(block => ({
      ...block,
      sets: [...block.sets].sort((x, y) => x.id.localeCompare(y.id)),
    }));
  return JSON.stringify({ ...session, blocks });
}
