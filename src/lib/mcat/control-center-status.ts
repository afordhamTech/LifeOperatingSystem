// Data status for the control center query (spec §14.7): a failed query is
// never presented as a clean snapshot.
import type { McatControlCenterStatus } from "@/lib/mcat/types";

export type McatStatusInput = {
  hasUser: boolean;
  isPending: boolean;
  /** The query (critical data: plan instance, occurrences, topics) failed. */
  isError: boolean;
  hasData: boolean;
  /** Non-critical datasets (sessions, errors, CARS, tasks) that failed. */
  failedNonCritical: string[];
};

export function deriveMcatStatus(input: McatStatusInput): McatControlCenterStatus {
  if (!input.hasUser) return "unauthenticated";
  if (input.isError) return input.hasData ? "stale" : "error";
  if (input.isPending && !input.hasData) return "loading";
  if (input.failedNonCritical.length > 0) return "partial";
  return "ready";
}
