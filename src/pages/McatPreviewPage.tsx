// Dev-only preview of the MCAT control center with sample data (route
// /mcat/preview, registered only when import.meta.env.DEV). Nothing is saved.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { McatControlCenterView } from "@/components/mcat/McatControlCenterView";
import type { UseMcatControlCenter } from "@/hooks/useMcatControlCenter";
import { toDateKey } from "@/lib/date-helpers";
import { createMcatActions, type McatLogPrefill } from "@/lib/mcat/actions";
import { MCAT_PREVIEW_SCENARIOS, buildMcatPreviewSnapshot, type McatPreviewScenario } from "@/lib/mcat/fixtures";
import type { ActiveMcatSession } from "@/lib/mcat/foundation";
import type { McatControlCenterStatus } from "@/lib/mcat/types";

const STATUS_SCENARIOS = {
  "signed-out": { label: "Signed out", status: "unauthenticated" },
  loading: { label: "Loading", status: "loading" },
  "load-error": { label: "Load error", status: "error" },
  partial: { label: "Partly loaded", status: "partial" },
} as const satisfies Record<string, { label: string; status: McatControlCenterStatus }>;

type Scenario = McatPreviewScenario | keyof typeof STATUS_SCENARIOS;

const saved = async () => {
  toast.info("Preview only. Nothing was saved.");
};

export default function McatPreviewPage() {
  const [scenario, setScenario] = useState<Scenario>("stale");
  const [timer, setTimer] = useState<ActiveMcatSession | null>(null);
  const today = toDateKey();
  const snapshot = useMemo(
    () => buildMcatPreviewSnapshot(scenario in MCAT_PREVIEW_SCENARIOS ? (scenario as McatPreviewScenario) : scenario === "partial" ? "on-track" : "stale", today),
    [scenario, today],
  );
  const statusScenario = scenario in STATUS_SCENARIOS ? STATUS_SCENARIOS[scenario as keyof typeof STATUS_SCENARIOS] : null;
  const status: McatControlCenterStatus = statusScenario?.status ?? "ready";
  const shownSnapshot = status === "unauthenticated" || status === "loading" || status === "error" ? null : snapshot;

  const timerActions = () =>
    createMcatActions({ userId: "preview", today, snapshot, planInstance: null, timer: { get: () => timer, set: setTimer }, now: Date.now });

  const mcat: UseMcatControlCenter = {
    status,
    snapshot: shownSnapshot,
    failedQueries: status === "partial" ? ["CARS entries"] : [],
    errorMessage: status === "error" ? "Database is not reachable" : null,
    planInstance: null,
    hasSupabaseConfig: true,
    userId: status === "unauthenticated" ? null : "preview",
    today,
    queryKey: ["mcat-control-center", "preview"] as const,
    refetch: saved,
    activeSession: timer,
    ready: shownSnapshot !== null,
    seedPlan: saved,
    restartPlan: saved,
    startOccurrence: saved,
    markDone: async (): Promise<McatLogPrefill | null> => {
      await saved();
      return null;
    },
    skipOccurrence: saved,
    moveOccurrence: saved,
    pickUpFromToday: saved,
    dismissLogging: saved,
    logSession: saved,
    addError: saved,
    resolveError: saved,
    addCarsEntry: saved,
    reviewTopic: saved,
    setTopicStatus: saved,
    deleteSession: saved,
    deleteCarsEntry: saved,
    deleteError: saved,
    startTimer: (topicId, occurrenceId = null) => timerActions().startTimer(topicId, occurrenceId),
    startTopicSession: (topicId) => void timerActions().startTopicSession(topicId),
    pauseTimer: () => timerActions().pauseTimer(),
    resumeTimer: () => timerActions().resumeTimer(),
    stopTimer: () => timerActions().stopTimer(),
    cancelTimer: () => timerActions().cancelTimer(),
    setTimerTopic: (topicId) => timerActions().setTimerTopic(topicId),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-xs">
        <span className="font-semibold text-primary">MCAT preview (dev only) · sample data · nothing saves</span>
        <label className="ml-auto flex items-center gap-2 text-muted-foreground">
          Scenario
          <select className="input-dark h-8 text-xs" value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}>
            {Object.entries(MCAT_PREVIEW_SCENARIOS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
            {Object.entries(STATUS_SCENARIOS).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <McatControlCenterView key={scenario} mcat={mcat} />
    </div>
  );
}
