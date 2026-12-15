import { describe, expect, test } from "vitest";
import { AI_PLAN, DAY12_LOG } from "./fixtures/day12";
import { liveBlocks, liveSets, sessionLog } from "./format";
import {
  actualFromPlan,
  addBlock,
  addSet,
  confirmSet,
  createSession,
  finishSession,
  isDetermined,
  moveBlock,
  nextPending,
  renameBlock,
  reopenSet,
  restoreSet,
  skipRest,
  skipSet,
  splitSides,
  startingValues,
} from "./session";
import { testClock } from "./test-clock";
import type { WorkoutSession } from "./types";

function doEverythingAsPlanned(
  session: WorkoutSession,
  clock: ReturnType<typeof testClock>
) {
  let s = session;
  for (const block of liveBlocks(s)) {
    for (const set of liveSets(block)) {
      clock.advance(60);
      s = confirmSet(
        s,
        { blockId: block.id, setId: set.id },
        actualFromPlan(set.plan!),
        clock
      );
    }
  }
  return s;
}

describe("a workout from the Day #12 log", () => {
  test("an imported plan has nothing done", () => {
    const s = createSession({
      planText: DAY12_LOG,
      date: "2026-12-15",
      clock: testClock(),
    });
    expect(s.status).toBe("planned");
    expect(s.startedAt).toBeNull();
    expect(
      liveBlocks(s)
        .flatMap(b => b.sets)
        .every(set => set.status === "pending" && set.actual === null)
    ).toBe(true);
    expect(sessionLog(s)).toContain("1. Not done yet (planned 5 x 45 lbs)");
  });

  test("done as planned, the log reads back as the original notes", () => {
    const clock = testClock();
    let s = createSession({ planText: DAY12_LOG, date: "2026-12-10", clock });
    s = doEverythingAsPlanned(s, clock);
    // RIR is reported, not planned: add it the way it was reported.
    const press = liveBlocks(s)[0];
    const last = liveSets(press)[4];
    s = confirmSet(
      s,
      { blockId: press.id, setId: last.id },
      [{ ...last.actual![0], rir: "1" }],
      clock
    );
    s = finishSession(
      s,
      clock,
      new Date(
        Date.parse(s.startedAt!) + (1 * 3600 + 43 * 60 + 25) * 1000
      ).toISOString()
    );
    expect(sessionLog(s)).toBe(`Day #12
Thu, Dec 10, 2026

Inclined DB Press:
1. 5 x 45 lbs
2. 8 x 25 lbs (2 up, 3 down)
3. 8 x 25 lbs (2 up, 3 down)
4. 7 x 25 lbs (1.5 reps)
5. 7 x 25 lbs (1.5 reps) + 1 RIR

Pull-Ups:
1. 6
2. 5
3. 5
4. 5
5. 4

Seated Cable Rows:
1. 12 x 155 lbs
2. 12 x 175 lbs
3. 12 x 175 lbs

Lateral raises x delt cable fly:
1. (Right) 15 x 15 lbs + (Left) 20 x 15 lbs + (delt) 12 x 30 lbs
2. (Right) 15 x 15 lbs + (Left) 19 x 15 lbs + (Delt) 9 x 30 lbs
3. (Right) 13 x 15 lbs + (Left) 15 x 15 lbs + (Delt) 11 x 20 lbs

Arm finisher:
1. (Curl) 15 x 70 lbs + (Pushdown) 15 x 65 lbs
2. (Curl) 14 x 70 lbs + (Pushdown) 15 x 75 lbs
3. (Curl) 15 x 60 lbs + (Pushdown) 13 x 85 lbs

Calf Raises:
1. 15 x 270 lbs + machine weight unknown
2. 15 x 270 lbs + machine weight unknown

Tibialis raises:
1. 28 x 40 lbs
2. 15 x 40 lbs

Total time: 1 hr 43 mins 25 seconds`);
  });
});

describe("training through an AI plan", () => {
  const start = () => {
    const clock = testClock();
    return {
      clock,
      s: createSession({ planText: AI_PLAN, date: "2026-12-15", clock }),
    };
  };

  test("a planned range or AMRAP can't be confirmed blind; a fixed set can", () => {
    const { s } = start();
    const [press, pulls, rows] = liveBlocks(s);
    expect(isDetermined(liveSets(press)[0].plan)).toBe(true); // warm-up 5 x 45
    expect(isDetermined(liveSets(press)[1].plan)).toBe(false); // 8-10
    expect(isDetermined(liveSets(pulls)[0].plan)).toBe(false); // AMRAP
    expect(isDetermined(liveSets(rows)[0].plan)).toBe(true);
  });

  test("confirming starts the timer; targets aren't copied as actual effort", () => {
    const { s, clock } = start();
    const press = liveBlocks(s)[0];
    const set = liveSets(press)[1];
    const actual = actualFromPlan(set.plan!).map(p => ({
      ...p,
      reps: 9,
      repsTo: null,
    }));
    const next = confirmSet(
      s,
      { blockId: press.id, setId: set.id },
      actual,
      clock
    );
    expect(next.status).toBe("active");
    expect(next.startedAt).toBe(clock.iso());
    const done = liveSets(liveBlocks(next)[0])[1];
    expect(done.actual![0]).toMatchObject({
      reps: 9,
      weight: 25,
      rir: null,
      tags: ["tempo 3-1-1", "per dumbbell"],
    });
    expect(nextPending(next)!.set.id).toBe(liveSets(press)[0].id);
  });

  test("correct, skip, undo, add a set, substitute and reorder", () => {
    const { s: s0, clock } = start();
    let s = s0;
    const rows = liveBlocks(s)[2];
    const [r1, r2, r3] = liveSets(rows);
    const pos = (id: string) => ({ blockId: rows.id, setId: id });
    s = confirmSet(s, pos(r1.id), [{ ...r1.plan![0], reps: 10 }], clock);
    s = skipSet(s, pos(r2.id), clock);
    const before = liveSets(liveBlocks(s)[2])[2];
    s = confirmSet(s, pos(r3.id), actualFromPlan(r3.plan!), clock);
    s = restoreSet(s, rows.id, before, clock); // undo the accidental confirm
    expect(liveSets(liveBlocks(s)[2])[2].status).toBe("pending");
    const added = addSet(s, rows.id, clock);
    s = added.session;
    const extra = liveSets(liveBlocks(s)[2])[3];
    expect(startingValues(liveBlocks(s)[2], extra)![0]).toMatchObject({
      reps: 10,
      weight: 175,
    });
    s = renameBlock(s, rows.id, "Chest-supported row", clock);
    s = moveBlock(s, rows.id, -1, clock);
    expect(
      liveBlocks(s)
        .map(b => b.name)
        .slice(0, 3)
    ).toEqual(["Incline DB Press", "Chest-supported row", "Pull-Ups"]);
    const log = sessionLog(finishSession(s, clock));
    expect(log).toContain(`Chest-supported row (instead of Seated Cable Row):
1. 10 x 175 lbs (planned 12 x 175 lbs)
2. Skipped (planned 12 x 175 lbs)
3. Not done (planned 12 x 175 lbs)
4. Not done`);
  });

  test("a reopened set no longer counts", () => {
    const { s: s0, clock } = start();
    const rows = liveBlocks(s0)[2];
    const set = liveSets(rows)[0];
    let s = confirmSet(
      s0,
      { blockId: rows.id, setId: set.id },
      actualFromPlan(set.plan!),
      clock
    );
    s = reopenSet(s, { blockId: rows.id, setId: set.id }, clock);
    expect(liveSets(liveBlocks(s)[2])[0]).toMatchObject({
      status: "pending",
      actual: null,
    });
  });

  test("finishing early: untouched exercises say not done, nothing is filled in", () => {
    const { s: s0, clock } = start();
    let s = s0;
    const press = liveBlocks(s)[0];
    const warm = liveSets(press)[0];
    s = confirmSet(
      s,
      { blockId: press.id, setId: warm.id },
      actualFromPlan(warm.plan!),
      clock
    );
    s = skipRest(s, press.id, clock);
    clock.advance(1500);
    s = finishSession(s, clock);
    const log = sessionLog(s);
    expect(log).toContain(
      "Incline DB Press:\n1. 5 x 45 lbs (warm-up)\n2. Skipped (planned 8-10 x 25 lbs)"
    );
    expect(log).toContain(
      "Tibialis Raise:\nNot done (planned 2 sets of 20 x 40 lbs)"
    );
    expect(log).toContain("Pull-Ups:\nNot done (planned 5 sets of AMRAP)");
    expect(log).toContain("Total time: 25 mins");
  });

  test("adding an exercise mid-workout, and splitting left from right", () => {
    const { s: s0, clock } = start();
    const { session, blockId } = addBlock(
      s0,
      "Hip thrust",
      "3 x 10 @ 135 lbs",
      clock
    );
    const block = session.blocks.find(b => b.id === blockId)!;
    expect(liveSets(block)).toHaveLength(3);
    expect(block.problems).toEqual([]);
    const sides = splitSides(actualFromPlan(liveSets(block)[0].plan!));
    expect(sides.map(p => p.label)).toEqual(["Right", "Left"]);
  });
});
