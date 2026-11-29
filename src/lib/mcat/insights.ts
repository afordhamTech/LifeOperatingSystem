// Presentation-level analytics for the page (charts, queues, today's log),
// derived from the snapshot with the existing pure Foundation OS helpers.
// The snapshot stays the source; this only reshapes it for display.
import {
  getDailyMinutes,
  getDailyMinutesSeries,
  getHighLeverageQueue,
  getMcatSummary,
  getMistakeBreakdown,
  getWeeklyAccuracySeries,
  type McatFoundationState,
} from "@/lib/mcat/foundation";
import type { McatControlCenterSnapshot } from "@/lib/mcat/types";

export function formatAccuracy(correct: number, attempted: number): string {
  return attempted > 0 ? `${Math.round((correct / attempted) * 100)}%` : "—";
}

function foundationState(snapshot: McatControlCenterSnapshot): McatFoundationState {
  return {
    stage: "Foundation Builder",
    topics: snapshot.topics,
    sessions: snapshot.sessions,
    errors: snapshot.errors,
    carsEntries: snapshot.carsEntries,
    updatedAt: snapshot.asOfDate,
  };
}

export function getMcatInsights(snapshot: McatControlCenterSnapshot) {
  const state = foundationState(snapshot);
  const today = new Date(`${snapshot.asOfDate}T12:00:00`);
  const summary = getMcatSummary(state, today);
  const carsAttempted = snapshot.carsEntries.reduce((n, e) => n + e.questionsAttempted, 0);
  const carsCorrect = snapshot.carsEntries.reduce((n, e) => n + e.questionsCorrect, 0);

  return {
    summary,
    todaySessions: snapshot.sessions.filter((s) => s.date === snapshot.asOfDate),
    todayCars: snapshot.carsEntries.filter((e) => e.date === snapshot.asOfDate),
    todayMinutes: getDailyMinutes(state, snapshot.asOfDate),
    dailySeries: getDailyMinutesSeries(state, 14, today),
    weeklyAccuracy: getWeeklyAccuracySeries(state, 6, today),
    mistakeBreakdown: getMistakeBreakdown(state, 30, today),
    reviewQueue: getHighLeverageQueue(state, today).slice(0, 8),
    retestQueue: [...summary.scoredTopics]
      .filter(({ topic }) => topic.priorityLabel !== "Delay Until Coursework")
      .sort((a, b) => b.retestPriority - a.retestPriority)
      .slice(0, 8),
    carsAccuracy: formatAccuracy(carsCorrect, carsAttempted),
  };
}

export type McatInsights = ReturnType<typeof getMcatInsights>;
