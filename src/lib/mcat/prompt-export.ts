// MCAT context for the AI planning export and the copyable tutor / weekly
// review prompts (spec §7 #7, §14.7). Everything is derived from the same
// snapshot the page renders, so the export can never disagree with the page.
import { getWeekStartDateKey } from "@/lib/date-helpers";
import type { McatTopic } from "@/lib/mcat/foundation";
import { topicIdForOccurrence } from "@/lib/mcat/topic-map";
import type { McatControlCenterSnapshot, McatControlCenterStatus } from "@/lib/mcat/types";

export const MCAT_CONTEXT_UNAVAILABLE =
  "MCAT context unavailable — plan data failed to load; do not assume MCAT status.";

export type McatPromptBlockInput = {
  snapshot: McatControlCenterSnapshot | null;
  status: McatControlCenterStatus;
  failedQueries: string[];
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function countBy(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([value, n]) => `${value} ×${n}`)
    .join(", ");
}

function weekKey(dateKey: string): string {
  return getWeekStartDateKey(new Date(`${dateKey}T00:00:00`));
}

export function buildMcatPromptBlock(input: McatPromptBlockInput): string | undefined {
  if (input.status === "error") return MCAT_CONTEXT_UNAVAILABLE;
  const { snapshot } = input;
  if (!snapshot) return undefined;

  const p = snapshot.planState;
  const w = snapshot.weeklyProgress;
  const c = snapshot.today.command;
  const lines: string[] = [];

  if (!p.seeded) {
    lines.push("MCAT: Phase 0 plan not started yet.");
  } else if (p.status === "complete") {
    lines.push(`MCAT: Phase 0 complete (${p.daysCompleted} of 70 days done, ${p.daysSkipped} skipped).`);
  } else {
    lines.push(
      `MCAT: Phase 0 day ${p.dayIndex ?? "?"}/70 (week ${p.weekIndex ?? "?"}), ${p.daysCompleted} done, ` +
        `${plural(p.daysBehind, "day")} behind.` +
        (p.isStale ? " The MCAT page can lay the remaining days out again from today; finished days stay." : ""),
    );
  }
  lines.push(`This week: ${w.minutesDone}/${w.minutesTarget} min, ${w.daysCompleted}/${w.daysScheduled} plan days done.`);
  lines.push(`Today: ${c.label} — ${c.primaryAction}${c.dayLabel ? ` (${c.dayLabel})` : ""}.`);
  lines.push(`Overdue: ${snapshot.overdue.length}. Needs logging: ${snapshot.needsLogging.length}.`);
  if (snapshot.weakTopics.length) lines.push(`Weak topics: ${snapshot.weakTopics.map((t) => t.title).join(", ")}.`);
  if (snapshot.recentErrors.length) {
    lines.push(
      `Recent unresolved errors: ${snapshot.recentErrors.length} (${countBy(snapshot.recentErrors.map((e) => e.type))}).`,
    );
  }
  lines.push(`Accuracy this week: ${w.questionsThisWeek > 0 ? `${w.accuracyThisWeek}%` : "no questions yet"}.`);

  let block = lines.join("\n");
  if (input.status === "partial" && input.failedQueries.length) {
    block += `\n(partial: ${input.failedQueries.join(", ")} unavailable — figures may be incomplete.)`;
  } else if (input.status === "stale") {
    block += "\n(stale: showing cached MCAT data — the latest refresh did not complete.)";
  }
  return block;
}

/** The legacy weekly-review prompt, filled with this week's real numbers. */
export function fillMcatWeeklyReviewPrompt(snapshot: McatControlCenterSnapshot): string {
  const thisWeek = weekKey(snapshot.asOfDate);
  const sessions = snapshot.sessions.filter((s) => weekKey(s.date) === thisWeek);
  const cars = snapshot.carsEntries.filter((e) => weekKey(e.date) === thisWeek);
  const errors = snapshot.errors.filter((e) => weekKey(e.date) === thisWeek);
  const titleById = new Map(snapshot.topics.map((t) => [t.id, t.title]));
  const studied = [...new Set(sessions.map((s) => titleById.get(s.topicId) ?? s.topicId))];
  const reviewed = snapshot.topics.filter((t) => t.lastReviewed && weekKey(t.lastReviewed) === thisWeek);
  const retests = snapshot.topics.filter((t) => t.lastRetested && weekKey(t.lastRetested) === thisWeek);
  const correct = sessions.reduce((n, s) => n + s.questionsCorrect, 0) + cars.reduce((n, e) => n + e.questionsCorrect, 0);
  const w = snapshot.weeklyProgress;
  const p = snapshot.planState;
  const mistakes = countBy([...sessions.flatMap((s) => s.mistakeTypes), ...errors.map((e) => e.type)]);

  return [
    "Here is my MCAT Foundation OS weekly data:",
    "",
    `Plan position: ${p.seeded ? `Phase 0 day ${p.dayIndex ?? "—"} of 70, ${plural(p.daysBehind, "day")} behind` : "plan not started"}`,
    `Plan days this week: ${w.daysCompleted} of ${w.daysScheduled} done, ${w.daysSkipped} skipped`,
    `Topics studied: ${studied.join(", ") || "none"}`,
    `Sessions completed: ${sessions.length}`,
    `Minutes studied: ${w.minutesDone} of ${w.minutesTarget} target`,
    `Questions attempted: ${w.questionsThisWeek}`,
    `Questions correct: ${correct}`,
    `Accuracy: ${w.questionsThisWeek > 0 ? `${w.accuracyThisWeek}%` : "no questions yet"}`,
    `Mistake types: ${mistakes || "none logged"}`,
    `CARS passages: ${cars.reduce((n, e) => n + e.passages, 0)}`,
    `Flashcards made: ${sessions.reduce((n, s) => n + s.flashcardsMade, 0)}`,
    `Retests completed: ${retests.length}`,
    `Topics reviewed: ${reviewed.map((t) => t.title).join(", ") || "none"}`,
    `Topics still weak: ${snapshot.weakTopics.map((t) => t.title).join(", ") || "none flagged"}`,
    `Overdue plan days: ${snapshot.overdue.length}. Needs logging: ${snapshot.needsLogging.length}.`,
    "",
    "Analyze my week.",
    "Find the highest leverage bottleneck.",
    "Tell me what to study next week.",
    "Tell me what to ignore.",
    "Create a 5 to 7 hour MCAT foundation schedule.",
  ].join("\n");
}

function tutorTopic(snapshot: McatControlCenterSnapshot, topicId: string | null | undefined): McatTopic | null {
  const byId = (id: string | null | undefined) => (id ? snapshot.topics.find((t) => t.id === id) ?? null : null);
  const occurrence = snapshot.today.occurrence;
  return (
    byId(topicId) ??
    (occurrence ? byId(topicIdForOccurrence(occurrence, snapshot.topics)) : null) ??
    snapshot.weakTopics[0] ??
    null
  );
}

/** The legacy tutor prompt, filled for one topic (default: today's plan topic). */
export function fillMcatTutorPrompt(snapshot: McatControlCenterSnapshot, topicId?: string | null): string {
  const topic = tutorTopic(snapshot, topicId);
  const latest = topic
    ? snapshot.sessions.filter((s) => s.topicId === topic.id).sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined;
  const confidence = (value: number | null | undefined) => (value == null ? "not recorded" : `${value}/10`);

  return [
    "You are my MCAT foundation tutor.",
    "",
    "I am a rising sophomore after freshman year. I have taken mostly General Chemistry and some intro psychology or science material. Do not assume I know Organic Chemistry, Physics, Biochemistry, or advanced Biology yet.",
    "",
    `Today's topic: ${topic?.title ?? snapshot.today.command.topic ?? "my choice — suggest one"}`,
    `Current status: ${topic?.status ?? "unknown"}`,
    `Priority label: ${topic?.priorityLabel ?? "unknown"}`,
    `Questions attempted: ${topic?.questionsAttempted ?? 0}`,
    `Questions correct: ${topic?.questionsCorrect ?? 0}`,
    `Mistake types: ${latest?.mistakeTypes.length ? latest.mistakeTypes.join(", ") : "none logged"}`,
    // No longer asked for; older sessions may still have it.
    ...(latest?.confidenceBefore != null ? [`Confidence before: ${confidence(latest.confidenceBefore)}`] : []),
    `Confidence after: ${confidence(latest?.confidenceAfter)}`,
    `Notes: ${latest?.notes?.trim() || "none"}`,
    "",
    "Teach this topic using active learning.",
    "",
    "Rules:",
    "1. Explain the concept simply first.",
    "2. Build the deeper mechanism.",
    "3. Show formulas only when needed.",
    "4. Ask me questions one at a time.",
    "5. Wait for my answer before moving on.",
    "6. Correct my reasoning.",
    "7. Separate never learned from forgotten from concept gap from reasoning error.",
    "8. End with 5 flashcards in Front::Back format.",
    "9. Give me one dashboard entry suggestion.",
  ].join("\n");
}
