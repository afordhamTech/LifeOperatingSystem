import type { McatWeeklyProgress } from "@/lib/mcat/types";
import { pluralize } from "@/lib/mcat/ui-format";

/**
 * This calendar week in plain words: the plan days, then what was logged.
 * No minute target or percentage of it: time logged isn't preparation, and a
 * day without a log isn't a day without study.
 */
export function describeMcatWeek(week: McatWeeklyProgress): string {
  const sentences: string[] = [];
  if (week.daysScheduled > 0) {
    let plan = `${week.daysCompleted} of ${pluralize(week.daysScheduled, "plan day")} done`;
    if (week.daysSkipped > 0) plan += `, ${week.daysSkipped} skipped`;
    sentences.push(
      week.weekIndex
        ? `Plan week ${week.weekIndex}: ${plan}.`
        : `${plan[0].toUpperCase()}${plan.slice(1)}.`
    );
  }
  const logged: string[] = [];
  if (week.sessionsThisWeek > 0)
    logged.push(pluralize(week.sessionsThisWeek, "session"));
  if (week.minutesDone > 0) logged.push(`${week.minutesDone} min`);
  if (week.questionsThisWeek > 0) {
    logged.push(
      `${pluralize(week.questionsThisWeek, "question")} at ${week.accuracyThisWeek}%`
    );
  }
  sentences.push(
    logged.length ? `Logged: ${logged.join(", ")}.` : "Nothing logged yet."
  );
  return sentences.join(" ");
}
