import { describe, expect, test } from "vitest";
import { AI_PLAN, DAY12_LOG } from "./fixtures/day12";
import { cleanLine, parseWorkout, readSetLine } from "./parse";
import { part } from "./types";

describe("readSetLine (one set, log style)", () => {
  test("reps x weight with the unit", () => {
    expect(readSetLine("12 x 155 lbs")?.parts).toEqual([
      part({ reps: 12, weight: 155, unit: "lb" }),
    ]);
  });

  test("keeps tempo and 1.5 reps as written, and RIR apart", () => {
    const set = readSetLine("7 x 25 lbs (1.5 reps) + 1 RIR")!;
    expect(set.parts).toEqual([
      part({ reps: 7, weight: 25, unit: "lb", tags: ["1.5 reps"], rir: "1" }),
    ]);
    expect(readSetLine("8 x 25 lbs (2 up, 3 down)")!.parts[0].tags).toEqual([
      "2 up, 3 down",
    ]);
  });

  test("reps alone (bodyweight) stays without a weight", () => {
    expect(readSetLine("6")?.parts).toEqual([part({ reps: 6 })]);
  });

  test("unilateral and superset parts keep their labels and their own numbers", () => {
    const sides = readSetLine(
      "(Right) 15 x 15 lbs + (Left) 20 x 15 lbs + (delt) 12 x 30 lbs"
    )!.parts;
    expect(sides.map(p => [p.label, p.reps, p.weight])).toEqual([
      ["Right", 15, 15],
      ["Left", 20, 15],
      ["delt", 12, 30],
    ]);
    const pair = readSetLine(
      "(Curl) 15 x 70 lbs + (Pushdown) 15 x 65 lbs"
    )!.parts;
    expect(pair.map(p => p.label)).toEqual(["Curl", "Pushdown"]);
  });

  test("unknown machine resistance is kept, not treated as zero or added", () => {
    const [p] = readSetLine("15 x 270 lbs + machine weight unknown")!.parts;
    expect(p.weight).toBe(270);
    expect(p.addons).toEqual(["machine weight unknown"]);
  });

  test("a number with no unit keeps no unit", () => {
    expect(readSetLine("8 x 25")!.parts[0]).toMatchObject({
      reps: 8,
      weight: 25,
      unit: null,
    });
  });

  test("weight first when the unit says so", () => {
    expect(readSetLine("25 lb x 8")!.parts[0]).toMatchObject({
      reps: 8,
      weight: 25,
      unit: "lb",
    });
  });

  test("cardio by time, with distance", () => {
    expect(readSetLine("12:30")!.parts[0].seconds).toBe(750);
    expect(readSetLine("10 min")!.parts[0].seconds).toBe(600);
    expect(readSetLine("2000 m in 8:10")!.parts[0]).toMatchObject({
      distance: "2000 m",
      seconds: 490,
    });
  });

  test("bodyweight plus added load is one part", () => {
    expect(readSetLine("8 x BW + 25 lbs")!.parts).toEqual([
      part({ reps: 8, bodyweight: true, weight: 25, unit: "lb" }),
    ]);
  });

  test("not a set", () => {
    expect(readSetLine("Keep elbows tucked")).toBeNull();
  });
});

describe("parseWorkout: the Day #12 log", () => {
  const parsed = parseWorkout(DAY12_LOG);

  test("title, exercise order and set counts", () => {
    expect(parsed.title).toBe("Day #12");
    expect(parsed.blocks.map(b => [b.name, b.sets.length])).toEqual([
      ["Inclined DB Press", 5],
      ["Pull-Ups", 5],
      ["Seated Cable Rows", 3],
      ["Lateral raises x delt cable fly", 3],
      ["Arm finisher", 3],
      ["Calf Raises", 2],
      ["Tibialis raises", 2],
    ]);
    expect(parsed.blocks.every(b => b.problems.length === 0)).toBe(true);
  });

  test("the total time line is kept, not turned into an exercise", () => {
    expect(parsed.guidance).toEqual(["Total time: ~1 hr 43 mins 25 seconds"]);
  });

  test("every set keeps its original line", () => {
    expect(parsed.blocks[0].sets[4].source).toBe(
      "5. 7 x 25 lbs (1.5 reps) + 1 RIR"
    );
  });
});

describe("parseWorkout: an AI plan", () => {
  const parsed = parseWorkout(AI_PLAN);
  const byName = (name: string) => parsed.blocks.find(b => b.name === name)!;

  test("title and the workout-wide notes", () => {
    expect(parsed.title).toBe("Day 13 - Upper (Push focus)");
    expect(parsed.guidance).toEqual([
      "Warm-up: 5 min easy row, band pull-aparts.",
      "Rest 2-3 min on presses, 60-90 s on accessories.",
    ]);
  });

  test("sets x rep range @ weight, with the warm-up first and the last set's technique", () => {
    const press = byName("Incline DB Press");
    expect(press.sets.map(s => s.warmup)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(press.sets[0].parts![0]).toMatchObject({
      reps: 5,
      weight: 45,
      unit: "lb",
    });
    expect(press.sets[1].parts![0]).toMatchObject({
      reps: 8,
      repsTo: 10,
      weight: 25,
      unit: "lb",
      rir: "1-2",
    });
    expect(press.sets[1].parts![0].tags).toEqual([
      "tempo 3-1-1",
      "per dumbbell",
    ]);
    expect(press.sets[4].parts![0].tags).toContain("1.5 reps");
    expect(press.sets[3].parts![0].tags).not.toContain("1.5 reps");
  });

  test("AMRAP stays unknown reps, bodyweight is marked", () => {
    const pulls = byName("Pull-Ups");
    expect(pulls.sets).toHaveLength(5);
    expect(pulls.sets[0].parts![0]).toMatchObject({
      reps: null,
      bodyweight: true,
      tags: ["AMRAP"],
    });
  });

  test("rest goes to the exercise's guidance", () => {
    expect(byName("Seated Cable Row").guidance).toEqual(["Rest 90 s"]);
  });

  test("an inline superset becomes one exercise with labelled parts", () => {
    const ss = byName("Lateral Raise + Rear Delt Cable Fly");
    expect(ss.sets).toHaveLength(3);
    expect(ss.sets[0].parts!.map(p => [p.label, p.reps, p.weight])).toEqual([
      ["Lateral Raise", 15, 15],
      ["Rear Delt Cable Fly", 12, 30],
    ]);
  });

  test("a superset header with members on the next lines uses the stated rounds", () => {
    const arms = byName("Arm finisher (superset, 3 rounds)");
    expect(arms.sets).toHaveLength(3);
    expect(arms.sets[2].parts!.map(p => p.label)).toEqual([
      "Cable Curl",
      "Triceps Pushdown",
    ]);
  });

  test("cardio is time, and order is kept", () => {
    expect(parsed.blocks.map(b => b.name)).toEqual([
      "Incline DB Press",
      "Pull-Ups",
      "Seated Cable Row",
      "Lateral Raise + Rear Delt Cable Fly",
      "Arm finisher (superset, 3 rounds)",
      "Calf Raise",
      "Tibialis Raise",
      "Row erg",
    ]);
    expect(byName("Row erg").sets[0].parts![0]).toMatchObject({
      seconds: 600,
      tags: ["easy"],
    });
  });
});

describe("parseWorkout: other shapes", () => {
  test("a markdown table", () => {
    const parsed = parseWorkout(`Here's today's session:

| Exercise | Sets | Reps | Weight | Rest | Notes |
|---|---|---|---|---|---|
| Incline DB Press | 4 | 8-10 | 25 lb | 2 min | 3 s down |
| Pull-ups | 5 | AMRAP | BW | 2 min | |
| Plank | 3 | 45 s | — | 60 s | |`);
    expect(parsed.guidance).toEqual(["Here's today's session:"]);
    expect(parsed.blocks.map(b => [b.name, b.sets.length])).toEqual([
      ["Incline DB Press", 4],
      ["Pull-ups", 5],
      ["Plank", 3],
    ]);
    expect(parsed.blocks[0].sets[0].parts![0]).toMatchObject({
      reps: 8,
      repsTo: 10,
      weight: 25,
      unit: "lb",
    });
    expect(parsed.blocks[2].sets[0].parts![0].seconds).toBe(45);
  });

  test("short lines, a unitless weight, rep lists and to-failure sets", () => {
    const parsed = parseWorkout(`Push day
Bench press 3x5 225
Dips 3 sets to failure
Lateral raises 12, 10, 8 reps @ 20 lb
Treadmill incline walk 20 min`);
    expect(parsed.title).toBe("Push day");
    const [bench, dips, laterals, walk] = parsed.blocks;
    expect(bench.sets).toHaveLength(3);
    expect(bench.sets[0].parts![0]).toMatchObject({
      reps: 5,
      weight: 225,
      unit: null,
    });
    expect(dips.sets[0].parts![0]).toMatchObject({
      reps: null,
      tags: ["to failure"],
    });
    expect(laterals.name).toBe("Lateral raises");
    expect(laterals.sets.map(s => s.parts![0].reps)).toEqual([12, 10, 8]);
    expect(walk.sets[0].parts![0].seconds).toBe(1200);
  });

  test("A1/A2 pairs become one superset", () => {
    const parsed = parseWorkout(`A1. Cable Curl 3 x 12 @ 60 lb
A2. Rope Pushdown 3 x 12 @ 70 lb
B. Face Pull - 3 x 15 @ 40 lb`);
    expect(parsed.blocks.map(b => [b.name, b.sets.length])).toEqual([
      ["Cable Curl + Rope Pushdown", 3],
      ["Face Pull", 3],
    ]);
  });

  test("the suggested format: guidance lines under the name, then sets", () => {
    const parsed = parseWorkout(`Day #13

Incline DB Press
Tempo 2 up, 3 down. Rest 2 min.
1. 5 x 45 lbs (warm-up)
2. 8 x 25 lbs`);
    expect(parsed.title).toBe("Day #13");
    expect(parsed.blocks[0].guidance).toEqual([
      "Tempo 2 up, 3 down. Rest 2 min.",
    ]);
    expect(parsed.blocks[0].sets.map(s => s.warmup)).toEqual([true, false]);
  });

  test("a missing set count is flagged, not invented", () => {
    const parsed = parseWorkout("Face pulls: 15 x 40 lbs");
    expect(parsed.blocks[0].sets).toHaveLength(1);
    expect(parsed.blocks[0].problems[0]).toMatch(
      /number of sets wasn't stated/
    );
  });

  test("an unreadable set line is kept with a note, not dropped", () => {
    const parsed = parseWorkout(`Row
1. 10 min
2. 5 x ???`);
    const sets = parsed.blocks[0].sets;
    expect(sets).toHaveLength(2);
    expect(sets[1].parts).toBeNull();
    expect(sets[1].source).toBe("2. 5 x ???");
    expect(parsed.blocks[0].problems[0]).toMatch(/Couldn't read set 2/);
  });

  test("weight TBD stays without a weight", () => {
    const parsed = parseWorkout("Leg press - 3 x 12 (weight TBD)");
    expect(parsed.blocks[0].sets[0].parts![0]).toMatchObject({
      reps: 12,
      weight: null,
      tags: ["weight TBD"],
    });
  });

  test("lines it doesn't understand become guidance on the exercise", () => {
    const parsed = parseWorkout(`Squat
Keep the bar over mid-foot
1. 5 x 135 lbs`);
    expect(parsed.blocks[0].guidance).toEqual(["Keep the bar over mid-foot"]);
  });

  test("empty and junk input don't throw", () => {
    expect(parseWorkout("").blocks).toEqual([]);
    expect(() => parseWorkout("!!!\n|||\n---\n1.\n@@@ x x x")).not.toThrow();
  });

  test("cleanLine strips markdown and normalises symbols", () => {
    expect(cleanLine("  - **Incline DB Press** — 4 × 8–10  ")).toBe(
      "Incline DB Press - 4 x 8-10"
    );
  });
});
