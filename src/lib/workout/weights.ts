// Weights chosen in a separate message, added to a plan that has none (or
// older ones). Nothing changes until the proposals are shown and applied, and
// a line that can't be lined up with confidence is listed, not guessed.
import { formatLoad } from "./format";
import { liveBlocks, liveSets } from "./format";
import { bestNameMatch, nameSimilarity } from "./names";
import { parseWorkout } from "./parse";
import { systemClock, type Clock } from "./session";
import type { Part, Unit, WorkoutSession } from "./types";

type Load = {
  weight: number;
  weightTo: number | null;
  unit: Unit | null;
  bodyweight: boolean;
};

export type WeightChange = {
  setId: string;
  partIndex: number;
  from: string | null;
  to: string;
  load: Load;
};

export type WeightProposal = {
  /** The exercise as the weights message names it. */
  name: string;
  source: string;
  /** The plan exercise it goes to; null when no clear match. */
  blockId: string | null;
  changes: WeightChange[];
  /** Why nothing (or only part) can be applied automatically. */
  problem: string | null;
  /** The loads read from the weights text, in order (for choosing by hand). */
  loads: { warmup: boolean; label: string | null; load: Load }[];
};

function loadText(load: Load): string {
  return (
    formatLoad({
      label: null,
      reps: null,
      repsTo: null,
      weight: load.weight,
      weightTo: load.weightTo,
      unit: load.unit,
      bodyweight: load.bodyweight,
      seconds: null,
      secondsTo: null,
      distance: null,
      tags: [],
      addons: [],
      rir: null,
      rpe: null,
    }) ?? String(load.weight)
  );
}

function partLoad(p: Part): Load | null {
  return p.weight != null
    ? {
        weight: p.weight,
        weightTo: p.weightTo,
        unit: p.unit,
        bodyweight: p.bodyweight,
      }
    : null;
}

/** Lines the weights up with one plan exercise. */
function changesFor(
  session: WorkoutSession,
  blockId: string,
  loads: WeightProposal["loads"]
): { changes: WeightChange[]; problem: string | null } {
  const block = session.blocks.find(b => b.id === blockId);
  if (!block)
    return { changes: [], problem: "That exercise isn't in the workout." };
  const sets = liveSets(block).filter(s => s.status === "pending" && s.plan);
  if (sets.length === 0)
    return {
      changes: [],
      problem: "Every set of this exercise is already done.",
    };
  const changes: WeightChange[] = [];
  const add = (setIndex: number, partIndex: number, load: Load) => {
    const set = sets[setIndex];
    const p = set?.plan?.[partIndex];
    if (!set || !p) return;
    const from = p.weight != null ? formatLoad(p) : null;
    const to = loadText(load);
    if (from === to) return;
    changes.push({ setId: set.id, partIndex, from, to, load });
  };

  const labelled = loads.some(l => l.label);
  if (labelled) {
    // Supersets: match each load to the part with the same label, set by set.
    const perLabel = new Map<string, Load[]>();
    loads.forEach(l => {
      const key = l.label ?? "";
      perLabel.set(key, [...(perLabel.get(key) ?? []), l.load]);
    });
    for (const [label, list] of perLabel) {
      const partIndex = sets[0].plan!.findIndex(
        p => p.label && nameSimilarity(p.label, label) >= 0.5
      );
      if (partIndex < 0)
        return {
          changes: [],
          problem: `Couldn't tell which part "${label}" is.`,
        };
      if (list.length === 1) sets.forEach((_, i) => add(i, partIndex, list[0]));
      else if (list.length === sets.length)
        list.forEach((load, i) => add(i, partIndex, load));
      else
        return {
          changes: [],
          problem: `${list.length} weights for ${label}, ${sets.length} sets.`,
        };
    }
    return { changes, problem: null };
  }

  if (sets.some(s => s.plan!.length > 1)) {
    return {
      changes: [],
      problem:
        "This exercise has several parts per set; set the weights on each set.",
    };
  }
  const warm = sets.map((s, i) => (s.warmup ? i : -1)).filter(i => i >= 0);
  const work = sets.map((s, i) => (!s.warmup ? i : -1)).filter(i => i >= 0);
  const warmLoads = loads.filter(l => l.warmup);
  const workLoads = loads.filter(l => !l.warmup);

  if (loads.length === sets.length && warmLoads.length === warm.length) {
    loads.forEach((l, i) => add(i, 0, l.load));
    return { changes, problem: null };
  }
  if (warmLoads.length === warm.length)
    warmLoads.forEach((l, i) => add(warm[i], 0, l.load));
  else if (warmLoads.length === 1)
    warm.forEach(i => add(i, 0, warmLoads[0].load));
  const distinct = new Set(workLoads.map(l => loadText(l.load)));
  if (workLoads.length === work.length)
    workLoads.forEach((l, i) => add(work[i], 0, l.load));
  else if (distinct.size === 1 && workLoads.length > 0)
    work.forEach(i => add(i, 0, workLoads[0].load));
  else if (workLoads.length > 0) {
    return {
      changes: [],
      problem: `${workLoads.length} working weights for ${work.length} working sets; set them by hand.`,
    };
  }
  return { changes, problem: null };
}

export function proposeWeights(
  session: WorkoutSession,
  text: string
): WeightProposal[] {
  const parsed = parseWorkout(text);
  const blocks = liveBlocks(session);
  const used = new Set<string>();
  const proposals: WeightProposal[] = [];
  const candidates = [...parsed.blocks];
  // A title line in a weights message is usually an exercise ("Incline DB Press: 25 lbs" alone).
  if (parsed.title && candidates.length === 0) return [];
  for (const wb of candidates) {
    const loads: WeightProposal["loads"] = [];
    for (const set of wb.sets) {
      for (const p of set.parts ?? []) {
        const load = partLoad(p);
        if (load) loads.push({ warmup: set.warmup, label: p.label, load });
      }
    }
    if (loads.length === 0) continue;
    const match = bestNameMatch(
      wb.name,
      blocks.filter(b => !used.has(b.id)),
      b => b.replaces ?? b.name
    );
    const source = wb.source.join("\n").trim();
    if (!match) {
      proposals.push({
        name: wb.name,
        source,
        blockId: null,
        changes: [],
        problem: "No exercise in the workout clearly matches.",
        loads,
      });
      continue;
    }
    used.add(match.id);
    const { changes, problem } = changesFor(session, match.id, loads);
    proposals.push({
      name: wb.name,
      source,
      blockId: match.id,
      changes,
      problem,
      loads,
    });
  }
  return proposals;
}

/** Re-lines a proposal up with an exercise chosen by hand. */
export function retarget(
  session: WorkoutSession,
  proposal: WeightProposal,
  blockId: string | null
): WeightProposal {
  if (!blockId)
    return { ...proposal, blockId: null, changes: [], problem: "Not used." };
  const { changes, problem } = changesFor(session, blockId, proposal.loads);
  return { ...proposal, blockId, changes, problem };
}

/** Writes the proposed weights into the plan. Planned values only; nothing is marked done. */
export function applyWeights(
  session: WorkoutSession,
  proposals: WeightProposal[],
  weightsText: string,
  clock: Clock = systemClock
): WorkoutSession {
  const byBlock = new Map<string, WeightChange[]>();
  for (const proposal of proposals) {
    if (!proposal.blockId) continue;
    byBlock.set(proposal.blockId, [
      ...(byBlock.get(proposal.blockId) ?? []),
      ...proposal.changes,
    ]);
  }
  const u = clock.stamp();
  return {
    ...session,
    weightsText: [session.weightsText, weightsText.trim()]
      .filter(Boolean)
      .join("\n\n"),
    u,
    blocks: session.blocks.map(block => {
      const changes = byBlock.get(block.id);
      if (!changes || changes.length === 0) return block;
      return {
        ...block,
        sets: block.sets.map(set => {
          const mine = changes.filter(c => c.setId === set.id);
          if (mine.length === 0 || !set.plan) return set;
          const plan = set.plan.map((p, i) => {
            const change = mine.find(c => c.partIndex === i);
            if (!change) return p;
            return {
              ...p,
              weight: change.load.weight,
              weightTo: change.load.weightTo,
              unit: change.load.unit,
              bodyweight: p.bodyweight || change.load.bodyweight,
              tags: p.tags.filter(tag => !/\btbd\b/i.test(tag)),
            };
          });
          return { ...set, plan, u };
        }),
      };
    }),
  };
}
