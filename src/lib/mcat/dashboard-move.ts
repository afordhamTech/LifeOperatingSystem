// The one-line MCAT suggestion on the Daily OS dashboard. It keeps the legacy
// cross-domain rules (heavy academic load or poor sleep override the plan)
// and otherwise mirrors the MCAT page's Today command, so both pages agree.
import { createDefaultMcatFoundationState, getMcatDailyNextMove, type McatFoundationState } from "@/lib/mcat/foundation";
import type { McatControlCenterSnapshot, McatControlCenterStatus } from "@/lib/mcat/types";

export type McatDashboardMove = { title: string; detail: string; topic: string };

export function getMcatDashboardMove(
  snapshot: McatControlCenterSnapshot | null,
  context: { academicRisk: number; sleepReadiness: number },
  status: McatControlCenterStatus = "ready",
): McatDashboardMove {
  if (!snapshot) {
    // Don't stand in a made-up "no sessions yet" move for data that is
    // still loading or failed to load.
    if (status === "loading") return { title: "Loading your MCAT plan…", detail: "", topic: "MCAT" };
    if (status === "error") {
      return { title: "MCAT plan didn't load", detail: "Open MCAT to try again.", topic: "MCAT" };
    }
    return getMcatDailyNextMove(createDefaultMcatFoundationState(), context);
  }

  const state: McatFoundationState = {
    stage: "Foundation Builder",
    topics: snapshot.topics,
    sessions: snapshot.sessions,
    errors: snapshot.errors,
    carsEntries: snapshot.carsEntries,
    updatedAt: snapshot.asOfDate,
  };
  const gated = getMcatDailyNextMove(state, context);
  const lowSleep = context.sleepReadiness > 0 && context.sleepReadiness < 5;
  if (context.academicRisk >= 8 || lowSleep) return gated;

  const command = snapshot.today.command;
  const plan = snapshot.planState;
  const minutes = command.estimatedMinutes ? ` (${command.estimatedMinutes} min)` : "";
  return {
    title: command.dayLabel ? `${command.primaryAction}: ${command.label}` : command.label,
    // After time away, the way back is one tap on the MCAT page, not a count
    // of missed days.
    detail:
      plan.status === "active" && plan.isStale && snapshot.pickUp
        ? "Pick up your plan from today on the MCAT page."
        : `${command.guidance}${minutes}`,
    topic: command.topic ?? snapshot.weakTopics[0]?.title ?? gated.topic,
  };
}
