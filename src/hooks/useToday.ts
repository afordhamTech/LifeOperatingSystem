import { useEffect, useState } from "react";
import { toDateKey } from "@/lib/date-helpers";

function msUntilNextLocalMidnight(now = new Date()): number {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return Math.max(1_000, next.getTime() - now.getTime());
}

/**
 * Today's local calendar date (YYYY-MM-DD), refreshed at local midnight and
 * whenever the tab becomes visible again, so a page left open overnight
 * doesn't keep yesterday's "today" (spec §14.3).
 */
export function useToday(): string {
  const [today, setToday] = useState(() => toDateKey());
  useEffect(() => {
    const refresh = () => setToday(toDateKey());
    const timeout = window.setTimeout(refresh, msUntilNextLocalMidnight() + 1_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [today]);
  return today;
}
