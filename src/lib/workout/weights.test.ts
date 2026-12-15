import { describe, expect, test } from "vitest";
import { liveBlocks, liveSets } from "./format";
import { exerciseHistory } from "./history";
import { nameSimilarity } from "./names";
import {
  actualFromPlan,
  confirmSet,
  createSession,
  finishSession,
} from "./session";
import { testClock } from "./test-clock";
import { applyWeights, proposeWeights, retarget } from "./weights";

const PLAN = `Day #14

Incline Dumbbell Press
1. 5 (warm-up)
2. 8
3. 8
4. 8

Seated cable row - 3 x 12

Arm finisher
1. (Curl) 15 + (Pushdown) 15
2. (Curl) 15 + (Pushdown) 15

Face pulls - 3 x 15`;

describe("weights pasted separately", () => {
  test("lines them up by name and set, shows them before applying", () => {
    const clock = testClock();
    const s = createSession({ planText: PLAN, date: "2026-12-16", clock });
    const proposals = proposeWeights(
      s,
      `Inclined DB Press: warm-up 45 lbs, then 25 lbs
Seated Cable Rows: 175 lbs
Arm finisher
1. (Curl) 70 lbs + (Pushdown) 65 lbs
Leg extension: 100 lbs`
    );
    const [press, rows, arms, legs] = proposals;
    expect(press.blockId).toBe(liveBlocks(s)[0].id);
    expect(press.changes.map(c => c.to)).toEqual([
      "45 lbs",
      "25 lbs",
      "25 lbs",
      "25 lbs",
    ]);
    expect(rows.changes).toHaveLength(3);
    expect(arms.changes.map(c => c.to)).toEqual([
      "70 lbs",
      "70 lbs",
      "65 lbs",
      "65 lbs",
    ]);
    expect(legs).toMatchObject({ blockId: null, changes: [] });

    // Nothing changes until applied.
    expect(liveSets(liveBlocks(s)[0])[1].plan![0].weight).toBeNull();
    const applied = applyWeights(s, proposals, "the weights text", clock);
    const after = liveBlocks(applied);
    expect(after[0].sets.map(set => set.plan![0].weight)).toEqual([
      45, 25, 25, 25,
    ]);
    expect(after[1].sets[0].plan![0]).toMatchObject({
      weight: 175,
      unit: "lb",
      reps: 12,
    });
    expect(after[3].sets[0].plan![0].weight).toBeNull(); // face pulls: no weight given
    expect(applied.weightsText).toBe("the weights text");
    expect(
      after.flatMap(b => b.sets).every(set => set.status === "pending")
    ).toBe(true);
  });

  test("ambiguous counts are flagged instead of guessed, and can be pointed elsewhere by hand", () => {
    const s = createSession({
      planText: PLAN,
      date: "2026-12-16",
      clock: testClock(),
    });
    const [press] = proposeWeights(s, "Incline DB Press\n1. 25 lbs\n2. 30 lbs");
    expect(press.changes).toEqual([]);
    expect(press.problem).toMatch(/2 working weights for 3 working sets/);
    const [legs] = proposeWeights(s, "Leg extension: 100 lbs");
    const moved = retarget(s, legs, liveBlocks(s)[3].id);
    expect(moved.changes.map(c => c.to)).toEqual([
      "100 lbs",
      "100 lbs",
      "100 lbs",
    ]);
  });
});

describe("names and exercise history", () => {
  test("the same exercise written differently matches; different ones don't", () => {
    expect(nameSimilarity("Inclined DB Press", "Incline dumbbell press")).toBe(
      1
    );
    expect(nameSimilarity("Pull-Ups", "pullups")).toBe(1);
    expect(
      nameSimilarity("Calf Raises", "Seated calf raise")
    ).toBeGreaterThanOrEqual(0.6);
    expect(nameSimilarity("Incline DB Press", "Seated cable row")).toBeLessThan(
      0.3
    );
  });

  test("copies the recent times one exercise was done, oldest first", () => {
    const clock = testClock();
    const done = (date: string, reps: number) => {
      let s = createSession({
        planText: `Day ${date}\n\nIncline DB Press\n1. ${reps} x 25 lbs\n\nPull-Ups\n1. 6`,
        date,
        clock,
      });
      const press = liveBlocks(s)[0];
      const set = liveSets(press)[0];
      s = confirmSet(
        s,
        { blockId: press.id, setId: set.id },
        actualFromPlan(set.plan!),
        clock
      );
      return finishSession(s, clock);
    };
    const text = exerciseHistory(
      [done("2026-12-10", 8), done("2026-12-13", 9)],
      "inclined dumbbell press"
    );
    expect(text).toBe(`inclined dumbbell press, the last 2 times (oldest first):

Day 2026-12-10 (Thu, Dec 10, 2026)
Incline DB Press:
1. 8 x 25 lbs

Day 2026-12-13 (Sun, Dec 13, 2026)
Incline DB Press:
1. 9 x 25 lbs`);
    expect(exerciseHistory([done("2026-12-10", 8)], "Pull-Ups")).toBeNull(); // planned but not done
  });
});
