import { Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Metric } from "@/components/mcat/primitives";
import { MCAT_TOPIC_STATUSES, type McatSrsRating, type McatTopicStatus } from "@/lib/mcat/foundation";
import type { McatControlCenterSnapshot } from "@/lib/mcat/types";
import { SRS_LABELS, formatAccuracy, priorityClass, statusBadge } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

/** One topic's progress, sessions, and errors (ported from the legacy page). */
export function TopicDetailDialog({
  topicId,
  snapshot,
  onClose,
  onStartSession,
  onReview,
  onSetStatus,
  timerActive = false,
}: {
  topicId: string | null;
  snapshot: McatControlCenterSnapshot;
  onClose: () => void;
  /** With a timer already going, this moves that timer to the topic instead. */
  onStartSession: (topicId: string) => void;
  timerActive?: boolean;
  onReview: (topicId: string, rating: McatSrsRating) => void;
  onSetStatus: (topicId: string, status: McatTopicStatus) => void;
}) {
  const topic = topicId ? snapshot.topics.find((t) => t.id === topicId) ?? null : null;
  const sessions = topic ? snapshot.sessions.filter((s) => s.topicId === topic.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const errors = topic ? snapshot.errors.filter((e) => e.topicId === topic.id).sort((a, b) => b.date.localeCompare(a.date)) : [];

  return (
    <Dialog open={topic !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        {topic ? (
          <>
            <DialogHeader>
              <DialogTitle>{topic.title}</DialogTitle>
              <DialogDescription>{topic.unit}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full border px-2.5 py-1 text-xs", priorityClass(topic.priorityLabel))}>{topic.priorityLabel}</span>
                <span className={cn("rounded-full border px-2.5 py-1 text-xs", statusBadge(topic.status))}>{topic.status}</span>
                <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground">Weakness {topic.weakness.toFixed(1)}</span>
                <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground">
                  Last reviewed {topic.lastReviewed ?? "never"}
                </span>
                {topic.nextReviewDate ? (
                  <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground">Next review {topic.nextReviewDate}</span>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Metric label="Accuracy" value={formatAccuracy(topic.questionsCorrect, topic.questionsAttempted)} />
                <Metric label="Questions" value={String(topic.questionsAttempted)} />
                <Metric label="Sessions" value={String(sessions.length)} />
                <Metric label="Errors" value={String(errors.length)} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => onStartSession(topic.id)}>
                  <Play size={13} className="mr-1.5" />
                  {timerActive ? "Switch timer to this topic" : "Start session"}
                </button>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Spaced-repetition review">
                  {([1, 2, 3, 4] as const).map((rating) => (
                    <button key={rating} type="button" className="btn-secondary px-2 py-1.5 text-xs" onClick={() => onReview(topic.id, rating)}>
                      {rating}-{SRS_LABELS[rating]}
                    </button>
                  ))}
                </div>
                <select
                  className="input-dark h-9 w-[200px] text-xs"
                  aria-label="Topic status"
                  value={topic.status}
                  onChange={(e) => onSetStatus(topic.id, e.target.value as McatTopicStatus)}
                >
                  {MCAT_TOPIC_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recent sessions</div>
                  {sessions.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">No sessions on this topic yet.</div>
                  ) : (
                    <div className="max-h-[220px] space-y-2 overflow-auto pr-1">
                      {sessions.slice(0, 10).map((s) => (
                        <div key={s.id} className="rounded-lg border border-border bg-card p-2.5 text-xs">
                          <div className="font-mono-data text-foreground">{s.date}</div>
                          <div className="mt-0.5 text-muted-foreground">
                            {s.minutes} min · {formatAccuracy(s.questionsCorrect, s.questionsAttempted)} · {s.questionsAttempted}Q
                          </div>
                          {s.notes ? <div className="mt-1 text-foreground/80">{s.notes}</div> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recent errors</div>
                  {errors.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">No errors logged on this topic.</div>
                  ) : (
                    <div className="max-h-[220px] space-y-2 overflow-auto pr-1">
                      {errors.slice(0, 10).map((e) => (
                        <div key={e.id} className={cn("rounded-lg border p-2.5 text-xs", e.resolved ? "border-emerald-500/25 bg-emerald-500/5" : "border-border bg-card")}>
                          <div className="font-semibold text-foreground">{e.type}</div>
                          <div className="mt-0.5 font-mono-data text-muted-foreground">{e.date}</div>
                          {e.note ? <div className="mt-1 text-foreground/80">{e.note}</div> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
