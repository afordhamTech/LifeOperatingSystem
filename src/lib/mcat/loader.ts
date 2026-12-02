// Loads everything the snapshot needs (spec §8, §14.7). Critical data — the
// plan instance, its days, and the topic merge base — rejects the load on
// failure; analytics and tasks are reported as failed and replaced with empty
// lists. Plan days whose linked task was finished in the Daily OS are marked
// done and re-read (spec §15.4). No React here.
import { MCAT_PHASE_0_TEMPLATE_KEY } from "@/lib/mcat/phase-0-template";
import { findOccurrencesToReconcile } from "@/lib/mcat/reconcile";
import {
  fetchActiveMcatPlanInstance,
  fetchMcatCarsEntries,
  fetchMcatErrors,
  fetchMcatPlanOccurrences,
  fetchMcatSessions,
  fetchMcatTasks,
  fetchMcatTopics,
  rpcMarkDone,
} from "@/lib/mcat/repository";
import type { McatSnapshotInput } from "@/lib/mcat/types";

export type McatRawData = {
  input: Omit<McatSnapshotInput, "today" | "hasActiveSession">;
  failedNonCritical: string[];
};

export async function loadMcatRawData(userId: string): Promise<McatRawData> {
  const failed: string[] = [];
  const optional = async <T>(label: string, promise: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await promise;
    } catch {
      failed.push(label);
      return fallback;
    }
  };

  const [planInstance, topics, sessions, errors, carsEntries, tasks] = await Promise.all([
    fetchActiveMcatPlanInstance(userId, MCAT_PHASE_0_TEMPLATE_KEY),
    fetchMcatTopics(userId),
    optional("sessions", fetchMcatSessions(userId), []),
    optional("errors", fetchMcatErrors(userId), []),
    optional("CARS entries", fetchMcatCarsEntries(userId), []),
    optional("tasks", fetchMcatTasks(userId), []),
  ]);

  let occurrences = planInstance ? await fetchMcatPlanOccurrences(userId, planInstance.id) : [];

  const pending = planInstance ? findOccurrencesToReconcile(occurrences, tasks) : [];
  if (planInstance && pending.length > 0) {
    const results = await Promise.allSettled(pending.map((r) => rpcMarkDone(r.occurrenceId, r.completedAt)));
    if (results.some((r) => r.status === "rejected")) failed.push("reconciliation");
    if (results.some((r) => r.status === "fulfilled")) {
      occurrences = await fetchMcatPlanOccurrences(userId, planInstance.id);
    }
  }

  return {
    input: { planInstance, occurrences, topics, sessions, errors, carsEntries, tasks },
    failedNonCritical: failed,
  };
}
