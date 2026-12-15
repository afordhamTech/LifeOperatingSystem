import { describe, expect, it } from "vitest";
import type { McatWeeklyProgress } from "@/lib/mcat/types";
import { describeMcatWeek } from "@/lib/mcat/weekly-line";

const week = (over: Partial<McatWeeklyProgress>): McatWeeklyProgress => ({
  weekIndex: null,
  daysScheduled: 0,
  daysCompleted: 0,
  daysSkipped: 0,
  minutesDone: 0,
  minutesTarget: 0,
  adherencePct: 0,
  accuracyThisWeek: 0,
  sessionsThisWeek: 0,
  questionsThisWeek: 0,
  ...over,
});

describe("describeMcatWeek", () => {
  it("says what was done and logged, with no target or percentage of one", () => {
    const text = describeMcatWeek(
      week({
        weekIndex: 3,
        daysScheduled: 5,
        daysCompleted: 2,
        daysSkipped: 1,
        minutesDone: 95,
        minutesTarget: 360,
        adherencePct: 26,
        sessionsThisWeek: 2,
        questionsThisWeek: 40,
        accuracyThisWeek: 78,
      })
    );
    expect(text).toBe(
      "Plan week 3: 2 of 5 plan days done, 1 skipped. Logged: 2 sessions, 95 min, 40 questions at 78%."
    );
    expect(text).not.toMatch(/360|26%|target/);
  });

  it("is plain when nothing is scheduled or logged", () => {
    expect(describeMcatWeek(week({}))).toBe("Nothing logged yet.");
    expect(
      describeMcatWeek(week({ daysScheduled: 1, sessionsThisWeek: 1 }))
    ).toBe("0 of 1 plan day done. Logged: 1 session.");
  });
});
