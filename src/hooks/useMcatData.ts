import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useToday } from "@/hooks/useToday";
import { deriveMcatStatus } from "@/lib/mcat/control-center-status";
import { loadMcatRawData } from "@/lib/mcat/loader";
import { getMcatControlCenterSnapshot } from "@/lib/mcat/snapshot";
import type { McatControlCenterSnapshot, McatControlCenterStatus } from "@/lib/mcat/types";

export const MCAT_QUERY_ROOT = "mcat-control-center";

export function mcatQueryKey(userId: string | null) {
  return [MCAT_QUERY_ROOT, userId] as const;
}

export type UseMcatDataOptions = {
  /** The page refetches on focus; the app-wide AI export does not (spec §15.8). */
  refetchOnWindowFocus?: boolean;
  /**
   * Refetch on this interval while the tab is visible. The page sets it while
   * a plan day's timer runs, so a day finished on another device stops the
   * clock within a minute instead of at the next focus or action.
   */
  refetchInterval?: number | false;
  hasActiveSession?: boolean;
};

/**
 * The one MCAT query and the snapshot built from it. The page and the AI
 * export both read through here, so they share one cache and cannot diverge
 * (spec §5.4).
 */
export function useMcatData(options: UseMcatDataOptions = {}) {
  const { userId, isLoading: sessionLoading, hasSupabaseConfig } = useSupabaseSession();
  const today = useToday();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => mcatQueryKey(userId), [userId]);

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    queryFn: () => loadMcatRawData(userId as string),
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: options.refetchOnWindowFocus ?? true,
    refetchInterval: options.refetchInterval ?? false,
  });

  const hasActiveSession = options.hasActiveSession ?? false;
  const snapshot = useMemo<McatControlCenterSnapshot | null>(
    () => (query.data ? getMcatControlCenterSnapshot({ ...query.data.input, today, hasActiveSession }) : null),
    [query.data, today, hasActiveSession],
  );

  const status: McatControlCenterStatus = sessionLoading
    ? "loading"
    : deriveMcatStatus({
        hasUser: Boolean(userId),
        isPending: query.isPending,
        isError: query.isError,
        hasData: query.data !== undefined,
        failedNonCritical: query.data?.failedNonCritical ?? [],
      });

  const refetch = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  return {
    status,
    snapshot,
    failedQueries: query.data?.failedNonCritical ?? [],
    errorMessage: query.error instanceof Error ? query.error.message : null,
    planInstance: query.data?.input.planInstance ?? null,
    hasSupabaseConfig,
    userId,
    today,
    queryKey,
    refetch,
  };
}
