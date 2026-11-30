import { BookOpenCheck, CalendarClock, Plus, Target, Trash2 } from "lucide-react";
import type { McatSrsRating, McatTopic } from "@/lib/mcat/foundation";
import type { McatInsights } from "@/lib/mcat/insights";
import { SRS_LABELS, formatAccuracy, priorityClass, topicRecommendationReason } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

/** The Today tab's study panels: review queue, today's log, retest queue. */
export function StudyPanels({
  topics,
  insights,
  onSelectTopic,
  onLogSession,
  onDeleteSession,
  onDeleteCarsEntry,
  onReview,
}: {
  topics: McatTopic[];
  insights: McatInsights;
  onSelectTopic: (topicId: string) => void;
  onLogSession: () => void;
  onDeleteSession: (sessionId: string) => void;
  onDeleteCarsEntry: (entryId: string) => void;
  onReview: (topicId: string, rating: McatSrsRating) => void;
}) {
  const titleById = new Map(topics.map((t) => [t.id, t.title]));
  const nothingToday = insights.todaySessions.length === 0 && insights.todayCars.length === 0;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <Target size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Review queue</h2>
          </div>
          <div className="space-y-2">
            {insights.reviewQueue.slice(0, 4).map(({ topic, leverage }) => (
              <button
                key={topic.id}
                type="button"
                onClick={() => onSelectTopic(topic.id)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:bg-muted/60"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">{topic.title}</div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">{topicRecommendationReason(topic)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", priorityClass(topic.priorityLabel))}>{topic.priorityLabel}</span>
                  <span className="text-xs text-muted-foreground">Leverage {leverage.toFixed(2)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="card-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpenCheck size={16} className="text-primary" />
              <h2 className="text-sm font-semibold text-foreground">Today's log</h2>
            </div>
            <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={onLogSession}>
              <Plus size={13} className="mr-1" />
              Log session
            </button>
          </div>
          {nothingToday ? (
            <div className="empty-state">Nothing logged yet today. Start the timer above or log a session manually.</div>
          ) : (
            <div className="space-y-2">
              {insights.todaySessions.map((session) => (
                <div key={session.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">{titleById.get(session.topicId) ?? "Unknown topic"}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {session.minutes} min · {formatAccuracy(session.questionsCorrect, session.questionsAttempted)} · {session.questionsAttempted}Q
                      {session.occurrenceId ? " · plan day" : ""}
                    </div>
                  </div>
                  <button type="button" className="text-muted-foreground hover:text-rose-600" onClick={() => onDeleteSession(session.id)} aria-label="Delete session">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {insights.todayCars.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      CARS · {entry.passages} passage{entry.passages === 1 ? "" : "s"}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {entry.minutes} min · {formatAccuracy(entry.questionsCorrect, entry.questionsAttempted)}
                    </div>
                  </div>
                  <button type="button" className="text-muted-foreground hover:text-rose-600" onClick={() => onDeleteCarsEntry(entry.id)} aria-label="Delete CARS entry">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <CalendarClock size={16} className="text-primary" />
          <h2 className="text-sm font-semibold text-foreground">Retest queue</h2>
        </div>
        {insights.retestQueue.length === 0 ? (
          <div className="empty-state">Nothing to retest yet. Log a few sessions and retest priorities will fill in.</div>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {insights.retestQueue.slice(0, 6).map(({ topic, retestPriority }) => (
              <div key={topic.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                <button type="button" className="min-w-0 text-left" onClick={() => onSelectTopic(topic.id)}>
                  <div className="truncate text-sm font-semibold text-foreground">{topic.title}</div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {retestPriority >= 7 ? "Needs reinforcement" : "Keep warm"} ·{" "}
                    {topic.lastReviewed ? `last revisited ${topic.lastReviewed}` : "never revisited"}
                  </div>
                </button>
                <div className="flex flex-wrap justify-end gap-1">
                  {([1, 2, 3, 4] as const).map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      className="rounded-md border border-border bg-muted/40 px-2 py-1 text-[10px] text-foreground hover:bg-muted"
                      onClick={() => onReview(topic.id, rating)}
                    >
                      {rating}-{SRS_LABELS[rating]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
