import { afterEach, describe, expect, test } from "vitest";
import {
  generateMcatPhase0PlanOccurrences,
  type McatPlanOccurrence,
} from "./plan";
import { planMcatPickUp } from "./pick-up";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

function plan(start: string): McatPlanOccurrence[] {
  return generateMcatPhase0PlanOccurrences(start, {
    today: start,
    planInstanceId: "plan-1",
  });
}

function day(days: McatPlanOccurrence[], index: number): McatPlanOccurrence {
  return days.find(o => o.template_day_index === index)!;
}

function update(
  days: McatPlanOccurrence[],
  indexes: number[],
  change: Partial<McatPlanOccurrence>
): McatPlanOccurrence[] {
  return days.map(o =>
    indexes.includes(o.template_day_index) ? { ...o, ...change } : o
  );
}

/** What mcat_move_occurrence does to each moved day. */
function applyMoves(
  days: McatPlanOccurrence[],
  moves: { occurrenceId: string; to: string }[]
): McatPlanOccurrence[] {
  const target = new Map(moves.map(m => [m.occurrenceId, m.to]));
  return days.map(o =>
    target.has(o.id)
      ? {
          ...o,
          planned_date: target.get(o.id)!,
          moved_from_date: o.moved_from_date ?? o.planned_date,
          status: "planned",
        }
      : o
  );
}

/** A plan seeded in early May and left: days 1 and 11-13 done in May, day 2 started Dec 2. */
function returningAfterMonths(): McatPlanOccurrence[] {
  let days = plan("2026-05-04");
  days = update(days, [1], {
    status: "completed",
    started_at: "2026-05-23T01:53:02Z",
    completed_at: "2026-05-23T01:53:10Z",
  });
  days = update(days, [11, 12, 13], {
    status: "completed",
    completed_at: "2026-05-16T19:13:00Z",
  });
  return update(days, [2], {
    status: "in_progress",
    started_at: "2026-12-02T17:11:32Z",
  });
}

describe("planMcatPickUp", () => {
  test("nothing dated before today: no offer", () => {
    expect(planMcatPickUp(plan("2026-12-15"), "2026-12-15")).toBeNull();
    expect(planMcatPickUp([], "2026-12-15")).toBeNull();
    const finished = plan("2026-05-04").map(o => ({
      ...o,
      status: "completed" as const,
      completed_at: `${o.planned_date}T20:00:00Z`,
    }));
    expect(planMcatPickUp(finished, "2026-12-15")).toBeNull();
  });

  test("returning after months: lays the days left out from today, in plan order, and leaves finished days alone", () => {
    const days = returningAfterMonths();
    const pickUp = planMcatPickUp(days, "2026-12-15")!;

    expect(pickUp.daysBehind).toBe(65);
    expect(pickUp.dayCount).toBe(66);
    expect(pickUp.next.template_day_index).toBe(2);
    expect(pickUp.nextStartedOn).toBe("2026-12-02");
    expect(pickUp.datedFrom).toBe("2026-05-05");
    expect(pickUp.startsOn).toBe("2026-12-15");
    expect(pickUp.endsOn).toBe("2027-02-18");

    expect(pickUp.moves).toHaveLength(66);
    expect(pickUp.moves.slice(0, 3)).toEqual([
      {
        occurrenceId: day(days, 2).id,
        dayIndex: 2,
        from: "2026-05-05",
        to: "2026-12-15",
      },
      {
        occurrenceId: day(days, 3).id,
        dayIndex: 3,
        from: "2026-05-06",
        to: "2026-12-16",
      },
      {
        occurrenceId: day(days, 4).id,
        dayIndex: 4,
        from: "2026-05-07",
        to: "2026-12-17",
      },
    ]);
    // Finished days 11-13 keep their place out of the layout: day 14 follows day 10.
    const byDay = new Map(pickUp.moves.map(m => [m.dayIndex, m.to]));
    expect(byDay.get(10)).toBe("2026-12-23");
    expect(byDay.get(14)).toBe("2026-12-24");
    for (const finished of [1, 11, 12, 13])
      expect(byDay.has(finished)).toBe(false);
    // One day per date, in plan order.
    const targets = pickUp.moves.map(m => m.to);
    expect(new Set(targets).size).toBe(targets.length);
    expect([...targets].sort()).toEqual(targets);
  });

  test("after the moves nothing is behind, and running it again after a partial run finishes the same layout", () => {
    const days = returningAfterMonths();
    const first = planMcatPickUp(days, "2026-12-15")!;

    expect(
      planMcatPickUp(applyMoves(days, first.moves), "2026-12-15")
    ).toBeNull();

    const partial = applyMoves(days, first.moves.slice(0, 30));
    const again = planMcatPickUp(partial, "2026-12-15")!;
    expect(again.moves).toEqual(first.moves.slice(30));
    expect(again.endsOn).toBe(first.endsOn);
  });

  test("a day already started or finished today keeps today, so the rest start tomorrow", () => {
    process.env.TZ = "America/New_York";
    const behind = plan("2026-11-01");
    // 9 PM in New York on Dec 15 is already Dec 16 in UTC.
    const finishedTonight = update(behind, [1], {
      status: "completed",
      completed_at: "2026-12-16T02:00:00Z",
    });
    const finished = planMcatPickUp(finishedTonight, "2026-12-15")!;
    expect(finished.startsOn).toBe("2026-12-16");
    expect(finished.next.template_day_index).toBe(2);

    const startedToday = update(behind, [1], {
      status: "in_progress",
      started_at: "2026-12-15T14:00:00Z",
    });
    const started = planMcatPickUp(startedToday, "2026-12-15")!;
    expect(started.startsOn).toBe("2026-12-16");
    expect(started.nextStartedOn).toBeNull();
    expect(started.moves.map(m => m.dayIndex)).not.toContain(1);
  });

  test("a day started on an earlier day starts over even when it already sits on its new date", () => {
    let days = plan("2026-12-01");
    days = update(days, [1, 2, 3, 4], {
      status: "completed",
      completed_at: "2026-12-04T20:00:00Z",
    });
    // Day 5 was moved to today and opened yesterday; day 6 is still dated Dec 6.
    days = update(days, [5], {
      status: "in_progress",
      planned_date: "2026-12-15",
      started_at: "2026-12-14T15:00:00Z",
    });
    const pickUp = planMcatPickUp(days, "2026-12-15")!;
    expect(pickUp.next.template_day_index).toBe(5);
    expect(pickUp.nextStartedOn).toBe("2026-12-14");
    expect(pickUp.moves[0]).toEqual({
      occurrenceId: day(days, 5).id,
      dayIndex: 5,
      from: "2026-12-15",
      to: "2026-12-15",
    });
    expect(pickUp.moves[1]).toMatchObject({ dayIndex: 6, to: "2026-12-16" });
  });

  test("plan order wins over the dates the days carry now", () => {
    let days = plan("2026-11-01");
    days = update(days, [3], {
      planned_date: "2026-12-30",
      moved_from_date: "2026-11-03",
    });
    const pickUp = planMcatPickUp(days, "2026-12-15")!;
    expect(pickUp.moves.slice(0, 4).map(m => [m.dayIndex, m.to])).toEqual([
      [1, "2026-12-15"],
      [2, "2026-12-16"],
      [3, "2026-12-17"],
      [4, "2026-12-18"],
    ]);
  });
});
