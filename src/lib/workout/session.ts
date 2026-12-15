// Building a workout from pasted text and changing it while training. Every
// change returns a new session and stamps what it touched, so two devices'
// copies can be merged without losing either side's sets.
import {
  parseWorkout,
  readSetLine,
  type ParsedBlock,
  type ParsedWorkout,
} from "./parse";
import { liveBlocks, liveSets } from "./format";
import type { Block, Part, WorkoutSession, WorkoutSet } from "./types";

export type Clock = {
  /** Milliseconds; strictly increasing on this device. */
  stamp(): number;
  iso(): string;
  id(): string;
};

let lastStamp = 0;

export const systemClock: Clock = {
  stamp() {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return lastStamp;
  },
  iso() {
    return new Date().toISOString();
  },
  id() {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    )
      return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  },
};

function clonePart(p: Part): Part {
  return { ...p, tags: [...p.tags], addons: [...p.addons] };
}

export function cloneParts(parts: Part[] | null): Part[] | null {
  return parts ? parts.map(clonePart) : null;
}

function blockFromParsed(
  parsed: ParsedBlock,
  order: number,
  clock: Clock
): Block {
  const u = clock.stamp();
  return {
    id: clock.id(),
    name: parsed.name,
    replaces: null,
    sets: parsed.sets.map((set, i) => ({
      id: clock.id(),
      warmup: set.warmup,
      plan: cloneParts(set.parts),
      actual: null,
      status: "pending",
      note: "",
      doneAt: null,
      source: set.source,
      order: i,
      u,
    })),
    guidance: [...parsed.guidance],
    source: parsed.source.join("\n").trim(),
    problems: [...parsed.problems],
    note: "",
    order,
    u,
  };
}

export function createSession(input: {
  planText: string;
  date: string;
  clock?: Clock;
  parsed?: ParsedWorkout;
}): WorkoutSession {
  const clock = input.clock ?? systemClock;
  const parsed = input.parsed ?? parseWorkout(input.planText);
  return {
    v: 1,
    id: clock.id(),
    title: parsed.title,
    date: input.date,
    status: "planned",
    startedAt: null,
    finishedAt: null,
    planText: input.planText,
    weightsText: "",
    guidance: [...parsed.guidance],
    note: "",
    blocks: parsed.blocks.map((block, i) => blockFromParsed(block, i, clock)),
    createdAt: clock.iso(),
    u: clock.stamp(),
    deletedAt: null,
  };
}

// ---------------------------------------------------------------------------
// Reading

export type Position = { blockId: string; setId: string };

export function findSet(
  session: WorkoutSession,
  pos: Position
): { block: Block; set: WorkoutSet } | null {
  const block = session.blocks.find(b => b.id === pos.blockId);
  const set = block?.sets.find(s => s.id === pos.setId);
  return block && set ? { block, set } : null;
}

/** The next set to do: the first pending one, in order. */
export function nextPending(
  session: WorkoutSession
): { block: Block; set: WorkoutSet } | null {
  for (const block of liveBlocks(session)) {
    for (const set of liveSets(block)) {
      if (set.status === "pending") return { block, set };
    }
  }
  return null;
}

export function counts(session: WorkoutSession): {
  done: number;
  skipped: number;
  pending: number;
} {
  let done = 0;
  let skipped = 0;
  let pending = 0;
  for (const block of liveBlocks(session)) {
    for (const set of liveSets(block)) {
      if (set.status === "done") done++;
      else if (set.status === "skipped") skipped++;
      else pending++;
    }
  }
  return { done, skipped, pending };
}

/** When the last set was confirmed (for "since last set"). */
export function lastDoneAt(session: WorkoutSession): string | null {
  let latest: string | null = null;
  for (const block of session.blocks) {
    for (const set of block.sets) {
      if (
        !set.removed &&
        set.status === "done" &&
        set.doneAt &&
        (!latest || set.doneAt > latest)
      )
        latest = set.doneAt;
    }
  }
  return latest;
}

/**
 * Can this set be confirmed with one tap? Only when the plan pins every
 * number: a range, AMRAP or a missing rep count needs the real number.
 */
export function isDetermined(parts: Part[] | null): boolean {
  if (!parts || parts.length === 0) return false;
  return parts.every(
    p =>
      p.repsTo == null &&
      p.weightTo == null &&
      p.secondsTo == null &&
      (p.reps != null || p.seconds != null || p.distance != null)
  );
}

/**
 * What "done as planned" records. Targets (RIR, RPE) aren't copied: they're
 * reported, not planned. Ranges stay ranges, so they can't be confirmed blind.
 */
export function actualFromPlan(plan: Part[]): Part[] {
  return plan.map(p => ({
    ...clonePart(p),
    rir: null,
    rpe: null,
    tags: p.tags.filter(tag => !/\btbd\b/i.test(tag)),
  }));
}

/** The values to start from when confirming `set`: its plan, or the set before it. */
export function startingValues(block: Block, set: WorkoutSet): Part[] | null {
  if (set.actual) return cloneParts(set.actual);
  if (set.plan && set.plan.length) return actualFromPlan(set.plan);
  const sets = liveSets(block);
  const index = sets.findIndex(s => s.id === set.id);
  // Another set like the last one done; failing that, like the last one planned.
  for (let i = index - 1; i >= 0; i--) {
    const before = sets[i];
    if (before.actual)
      return cloneParts(before.actual)!.map(p => ({
        ...p,
        rir: null,
        rpe: null,
      }));
  }
  for (let i = index - 1; i >= 0; i--) {
    const before = sets[i];
    if (before.plan) return actualFromPlan(before.plan);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Changes

function mapBlock(
  session: WorkoutSession,
  blockId: string,
  fn: (block: Block) => Block
): WorkoutSession {
  return {
    ...session,
    blocks: session.blocks.map(b => (b.id === blockId ? fn(b) : b)),
  };
}

function mapSet(
  session: WorkoutSession,
  pos: Position,
  fn: (set: WorkoutSet) => WorkoutSet
): WorkoutSession {
  return mapBlock(session, pos.blockId, block => ({
    ...block,
    sets: block.sets.map(s => (s.id === pos.setId ? fn(s) : s)),
  }));
}

/** Starting is when the timer starts; it never moves once set unless asked. */
export function startSession(
  session: WorkoutSession,
  clock: Clock = systemClock,
  at?: string
): WorkoutSession {
  if (session.status !== "planned" && session.startedAt) return session;
  return {
    ...session,
    status: "active",
    startedAt: session.startedAt ?? at ?? clock.iso(),
    finishedAt: null,
    u: clock.stamp(),
  };
}

export function confirmSet(
  session: WorkoutSession,
  pos: Position,
  actual: Part[],
  clock: Clock = systemClock
): WorkoutSession {
  const started =
    session.status === "planned" ? startSession(session, clock) : session;
  const u = clock.stamp();
  return mapSet(started, pos, set => ({
    ...set,
    status: "done",
    actual: cloneParts(actual),
    doneAt: set.status === "done" && set.doneAt ? set.doneAt : clock.iso(),
    u,
  }));
}

export function skipSet(
  session: WorkoutSession,
  pos: Position,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapSet(session, pos, set => ({
    ...set,
    status: "skipped",
    actual: null,
    doneAt: null,
    u,
  }));
}

/** Back to not done: the undo for a confirm or a skip. */
export function reopenSet(
  session: WorkoutSession,
  pos: Position,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapSet(session, pos, set => ({
    ...set,
    status: "pending",
    actual: null,
    doneAt: null,
    u,
  }));
}

/** Puts a set back exactly as it was (undo), as a new change. */
export function restoreSet(
  session: WorkoutSession,
  blockId: string,
  previous: WorkoutSet,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapBlock(session, blockId, block => ({
    ...block,
    sets: block.sets.some(s => s.id === previous.id)
      ? block.sets.map(s => (s.id === previous.id ? { ...previous, u } : s))
      : [...block.sets, { ...previous, u }],
  }));
}

/**
 * Puts an exercise back as it was (undo for a set or exercise change). Sets
 * added since are removed. Everything restored is stamped as a new change.
 */
export function restoreBlock(
  session: WorkoutSession,
  previous: Block,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  const current = session.blocks.find(b => b.id === previous.id);
  const known = new Set(previous.sets.map(s => s.id));
  const sets = [
    ...previous.sets.map(s => ({ ...s, u })),
    ...(current?.sets
      .filter(s => !known.has(s.id))
      .map(s => ({ ...s, removed: true, u })) ?? []),
  ];
  const restored = { ...previous, sets, u };
  return {
    ...session,
    blocks: current
      ? session.blocks.map(b => (b.id === previous.id ? restored : b))
      : [...session.blocks, restored],
  };
}

/** Reads the whole workout again from edited text. Only before anything is done. */
export function replacePlan(
  session: WorkoutSession,
  planText: string,
  clock: Clock = systemClock
): WorkoutSession {
  const fresh = createSession({ planText, date: session.date, clock });
  const u = clock.stamp();
  return {
    ...session,
    title: fresh.title || session.title,
    planText,
    guidance: fresh.guidance,
    blocks: [
      ...session.blocks.map(b => ({ ...b, removed: true, u })),
      ...fresh.blocks.map(b => ({ ...b, u })),
    ],
    u,
  };
}

export function setNote(
  session: WorkoutSession,
  pos: Position,
  note: string,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapSet(session, pos, set => ({ ...set, note, u }));
}

/** Another set after the last one, to do now; it starts from the set before it. */
export function addSet(
  session: WorkoutSession,
  blockId: string,
  clock: Clock = systemClock
): { session: WorkoutSession; setId: string } {
  const id = clock.id();
  const u = clock.stamp();
  const next = mapBlock(session, blockId, block => {
    const order = block.sets.reduce((max, s) => Math.max(max, s.order), -1) + 1;
    return {
      ...block,
      sets: [
        ...block.sets,
        {
          id,
          warmup: false,
          plan: null,
          actual: null,
          status: "pending",
          note: "",
          doneAt: null,
          source: null,
          order,
          u,
        },
      ],
    };
  });
  return { session: next, setId: id };
}

export function removeSet(
  session: WorkoutSession,
  pos: Position,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapSet(session, pos, set => ({ ...set, removed: true, u }));
}

/** Skips every set of the exercise that isn't done yet. */
export function skipRest(
  session: WorkoutSession,
  blockId: string,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapBlock(session, blockId, block => ({
    ...block,
    sets: block.sets.map(s =>
      s.status === "pending" && !s.removed ? { ...s, status: "skipped", u } : s
    ),
  }));
}

/** A different exercise in this slot. The planned one is remembered. */
export function renameBlock(
  session: WorkoutSession,
  blockId: string,
  name: string,
  clock: Clock = systemClock
): WorkoutSession {
  const clean = name.trim();
  if (!clean) return session;
  const u = clock.stamp();
  return mapBlock(session, blockId, block => {
    if (block.name === clean) return block;
    const original = block.replaces ?? block.name;
    return {
      ...block,
      name: clean,
      replaces: original === clean ? null : original,
      u,
    };
  });
}

export function setBlockNote(
  session: WorkoutSession,
  blockId: string,
  note: string,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapBlock(session, blockId, block => ({ ...block, note, u }));
}

export function removeBlock(
  session: WorkoutSession,
  blockId: string,
  clock: Clock = systemClock
): WorkoutSession {
  const u = clock.stamp();
  return mapBlock(session, blockId, block => ({ ...block, removed: true, u }));
}

export function moveBlock(
  session: WorkoutSession,
  blockId: string,
  delta: -1 | 1,
  clock: Clock = systemClock
): WorkoutSession {
  const blocks = liveBlocks(session);
  const index = blocks.findIndex(b => b.id === blockId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= blocks.length) return session;
  const reordered = [...blocks];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
  const u = clock.stamp();
  const orders = new Map(reordered.map((b, i) => [b.id, i]));
  return {
    ...session,
    blocks: session.blocks.map(b =>
      orders.has(b.id) && orders.get(b.id) !== b.order
        ? { ...b, order: orders.get(b.id)!, u }
        : b
    ),
  };
}

/**
 * Adds an exercise at the end. `setsText` is optional and read like a plan:
 * "3 x 10 @ 50 lbs" or a log line "10 x 50 lbs".
 */
export function addBlock(
  session: WorkoutSession,
  name: string,
  setsText: string,
  clock: Clock = systemClock
): { session: WorkoutSession; blockId: string } {
  const text = setsText.trim();
  let parsedBlock: ParsedBlock = {
    name: name.trim(),
    sets: [],
    guidance: [],
    source: [],
    problems: [],
  };
  if (text) {
    const asPlan = parseWorkout(`${name.trim()}\n${text}`).blocks[0];
    const asSet = readSetLine(text);
    if (asPlan && asPlan.sets.length > 0 && asPlan.sets.every(s => s.parts))
      parsedBlock = { ...asPlan, name: name.trim() };
    else if (asSet)
      parsedBlock.sets = [
        { warmup: asSet.warmup, parts: asSet.parts, source: text },
      ];
    parsedBlock.source = [name.trim(), text];
  }
  if (parsedBlock.sets.length === 0)
    parsedBlock.sets = [{ warmup: false, parts: null, source: null }];
  const order =
    session.blocks.reduce((max, b) => Math.max(max, b.order), -1) + 1;
  const block = blockFromParsed(
    {
      ...parsedBlock,
      problems: parsedBlock.problems.filter(p => !/wasn't stated/.test(p)),
    },
    order,
    clock
  );
  block.sets = block.sets.map(s => (s.plan ? s : { ...s, source: null }));
  return {
    session: { ...session, blocks: [...session.blocks, block] },
    blockId: block.id,
  };
}

/**
 * Re-reads one exercise from corrected text. Only sets that haven't been
 * touched are replaced; done and skipped sets stay.
 */
export function reparseBlock(
  session: WorkoutSession,
  blockId: string,
  text: string,
  clock: Clock = systemClock
): WorkoutSession {
  const parsed = parseWorkout(text);
  const first = parsed.blocks[0];
  if (!first) return session;
  const fresh = blockFromParsed(first, 0, clock);
  const u = clock.stamp();
  return mapBlock(session, blockId, block => {
    const kept = block.sets.filter(s => s.status !== "pending" && !s.removed);
    const dropped = block.sets
      .filter(s => s.status === "pending" && !s.removed)
      .map(s => ({ ...s, removed: true, u }));
    const startOrder = kept.reduce((max, s) => Math.max(max, s.order), -1) + 1;
    return {
      ...block,
      name: block.replaces ? block.name : first.name || block.name,
      guidance: first.guidance,
      source: text.trim(),
      problems: first.problems,
      sets: [
        ...block.sets.filter(s => s.status !== "pending" || s.removed),
        ...dropped,
        ...fresh.sets
          .slice(kept.length)
          .map((s, i) => ({ ...s, order: startOrder + i, u })),
      ],
      u,
    };
  });
}

export function finishSession(
  session: WorkoutSession,
  clock: Clock = systemClock,
  at?: string
): WorkoutSession {
  const finishedAt = at ?? clock.iso();
  return {
    ...session,
    status: "finished",
    startedAt: session.startedAt ?? null,
    finishedAt: session.startedAt ? finishedAt : null,
    u: clock.stamp(),
  };
}

/** Back to training after finishing by mistake. The timer keeps its start. */
export function resumeSession(
  session: WorkoutSession,
  clock: Clock = systemClock
): WorkoutSession {
  return {
    ...session,
    status: session.startedAt ? "active" : "planned",
    finishedAt: null,
    u: clock.stamp(),
  };
}

export function updateSession(
  session: WorkoutSession,
  patch: Partial<
    Pick<
      WorkoutSession,
      "title" | "note" | "startedAt" | "finishedAt" | "weightsText"
    >
  >,
  clock: Clock = systemClock
): WorkoutSession {
  return { ...session, ...patch, u: clock.stamp() };
}

export function discardSession(
  session: WorkoutSession,
  clock: Clock = systemClock
): WorkoutSession {
  return { ...session, deletedAt: clock.iso(), u: clock.stamp() };
}

/** Splits a one-part set into Right and Left with the same numbers. */
export function splitSides(parts: Part[]): Part[] {
  if (parts.length !== 1 || parts[0].label) return parts;
  const [p] = parts;
  return [
    { ...clonePart(p), label: "Right" },
    { ...clonePart(p), label: "Left" },
  ];
}
