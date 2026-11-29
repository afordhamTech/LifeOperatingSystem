import { describe, expect, test } from "vitest";
import { getSeedMcatTopics, type McatSession } from "./foundation";
import { getMcatInsights } from "./insights";
import { getMcatControlCenterSnapshot } from "./snapshot";

function session(over: Partial<McatSession>): McatSession {
  return {
    id: "s", date: "2026-06-03", topicId: getSeedMcatTopics()[0].id, minutes: 30, questionsAttempted: 10,
    questionsCorrect: 7, confidenceBefore: null, confidenceAfter: null, mistakeTypes: ["Concept gap"], notes: "",
    flashcardsMade: 0, occurrenceId: null, ...over,
  };
}

const snapshot = getMcatControlCenterSnapshot({
  today: "2026-06-03",
  topics: getSeedMcatTopics(),
  sessions: [session({ id: "today" }), session({ id: "earlier", date: "2026-05-20", minutes: 50 })],
  errors: [],
  carsEntries: [{ id: "c", date: "2026-06-03", passages: 2, questionsAttempted: 10, questionsCorrect: 8, errorTypes: [], minutes: 20 }],
  planInstance: null,
  occurrences: [],
  tasks: [],
  hasActiveSession: false,
});

describe("getMcatInsights", () => {
  const insights = getMcatInsights(snapshot);

  test("today's log and minutes use the snapshot's date", () => {
    expect(insights.todaySessions.map((s) => s.id)).toEqual(["today"]);
    expect(insights.todayCars).toHaveLength(1);
    expect(insights.todayMinutes).toBe(50);
  });

  test("chart series cover 14 days and 6 weeks; mistakes are counted", () => {
    expect(insights.dailySeries).toHaveLength(14);
    expect(insights.dailySeries.at(-1)?.date).toBe("2026-06-03");
    expect(insights.weeklyAccuracy).toHaveLength(6);
    expect(insights.mistakeBreakdown).toEqual([{ type: "Concept gap", count: 2 }]);
  });

  test("the retest queue leaves out topics delayed until coursework", () => {
    expect(insights.retestQueue.length).toBeGreaterThan(0);
    expect(insights.retestQueue.every(({ topic }) => topic.priorityLabel !== "Delay Until Coursework")).toBe(true);
  });

  test("CARS accuracy is reported", () => {
    expect(insights.carsAccuracy).toBe("80%");
  });

  test("CARS passages are counted per Monday-start week for the last 6 weeks", () => {
    expect(insights.carsPassagesPerWeek).toHaveLength(6);
    expect(insights.carsPassagesPerWeek.at(-1)).toEqual({ weekStart: "2026-06-01", passages: 2 });
    expect(insights.carsPassagesPerWeek[0].weekStart).toBe("2026-04-27");
  });
});
