import type { McatWeeklyProgress } from "@/lib/mcat/types";
import { describeMcatWeek } from "@/lib/mcat/weekly-line";

/** This calendar week in one plain line (spec §9 #5). */
export function WeeklyProgressCard({ weekly }: { weekly: McatWeeklyProgress }) {
  return (
    <section className="card-surface p-4">
      <h2 className="text-sm font-semibold text-foreground">This week</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {describeMcatWeek(weekly)}
      </p>
    </section>
  );
}
