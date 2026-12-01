import { useState } from "react";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfidenceField, NumberField } from "@/components/mcat/primitives";
import type { McatLogSessionInput } from "@/lib/mcat/actions";
import { CARS_ERROR_TYPES, MCAT_ERROR_TYPES, isCarsTopic, type McatTopic } from "@/lib/mcat/foundation";
import { formatDayLabel } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

export type McatLogRequest = {
  occurrenceId: string | null;
  /** null = the plan day maps to no single topic; the user must choose. */
  topicId: string | null;
  minutes: number;
  source: "timer" | "plan" | "manual";
  planTitle?: string | null;
  /** The minutes came from the day's timer rather than the plan estimate. */
  minutesFromTimer?: boolean;
  /** The timer the minutes came from (its startedAt): logging clears that timer only. */
  timerStartedAt?: number | null;
  /** A plan-day session counts toward the day it was finished. */
  studyDate?: string;
  today?: string;
};

/** Log a study session (spec §9 #8). A plan-day log links the session to the day. */
export function LogSessionDialog({
  request,
  topics,
  onClose,
  onSubmit,
}: {
  request: McatLogRequest | null;
  topics: McatTopic[];
  onClose: () => void;
  onSubmit: (input: McatLogSessionInput) => Promise<void>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        {request ? (
          <LogSessionForm
            key={`${request.occurrenceId ?? "adhoc"}-${request.source}-${request.minutes}`}
            request={request}
            topics={topics}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function LogSessionForm({
  request,
  topics,
  onClose,
  onSubmit,
}: {
  request: McatLogRequest;
  topics: McatTopic[];
  onClose: () => void;
  onSubmit: (input: McatLogSessionInput) => Promise<void>;
}) {
  const [topicId, setTopicId] = useState(request.topicId ?? "");
  const [minutes, setMinutes] = useState(request.minutes);
  const [attempted, setAttempted] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [flashcards, setFlashcards] = useState(0);
  const [confidenceBefore, setConfidenceBefore] = useState<number | null>(null);
  const [confidenceAfter, setConfidenceAfter] = useState<number | null>(null);
  const [mistakes, setMistakes] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const topic = topics.find((t) => t.id === topicId) ?? null;
  const choices: readonly string[] = isCarsTopic(topic) ? CARS_ERROR_TYPES : MCAT_ERROR_TYPES;
  const finishedEarlier = Boolean(request.studyDate && request.today && request.studyDate < request.today);
  const description =
    request.source === "timer"
      ? `Pre-filled from your ${request.minutes}-minute timer.`
      : request.source === "plan"
        ? `Results for ${request.planTitle ?? "this plan day"}${finishedEarlier ? `, finished ${formatDayLabel(request.studyDate as string)}. It counts toward that day` : ""}.` +
          (request.minutesFromTimer ? ` Minutes are from your timer.` : "") +
          " Logging it updates the topic and your stats."
        : "Capture the session so the queue can recalibrate.";

  const submit = async () => {
    if (!topic) return;
    setSaving(true);
    try {
      await onSubmit({
        topicId: topic.id,
        occurrenceId: request.occurrenceId,
        minutes,
        questionsAttempted: attempted,
        questionsCorrect: Math.min(correct, attempted),
        confidenceBefore,
        confidenceAfter,
        mistakeTypes: mistakes.filter((m) => choices.includes(m)),
        notes: notes.trim(),
        flashcardsMade: flashcards,
        fromTimer: request.source === "timer",
        timerStartedAt: request.timerStartedAt ?? null,
      });
      onClose();
    } catch {
      // The hook already showed the error; keep the dialog open with the input.
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{request.source === "plan" ? "Log results" : "Log session"}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <label className="block text-[10px] uppercase tracking-wider text-muted-foreground">
          Topic
          <select className="input-dark mt-1 w-full" value={topicId} onChange={(e) => setTopicId(e.target.value)}>
            {!topicId ? <option value="">Choose the topic you studied…</option> : null}
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberField label="Minutes" value={minutes} onChange={setMinutes} />
          <NumberField label="Attempted" value={attempted} onChange={setAttempted} />
          <NumberField label="Correct" value={correct} onChange={setCorrect} />
          <NumberField label="Flashcards" value={flashcards} onChange={setFlashcards} />
        </div>
        {correct > attempted ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">Correct can't exceed attempted; it will be saved as {attempted}.</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <ConfidenceField label="Confidence before" value={confidenceBefore} onChange={setConfidenceBefore} />
          <ConfidenceField label="Confidence after" value={confidenceAfter} onChange={setConfidenceAfter} />
        </div>
        <div>
          <div className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            Mistake types {isCarsTopic(topic) ? "(CARS)" : "(MCAT)"}
          </div>
          <div className="flex flex-wrap gap-2">
            {choices.map((t) => {
              const active = mistakes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMistakes((c) => (c.includes(t) ? c.filter((x) => x !== t) : [...c, t]))}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors",
                    active ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>
        <textarea
          className="input-dark min-h-20 w-full"
          placeholder="What happened in this session?"
          aria-label="Notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          {request.source === "plan" ? "Log later" : "Cancel"}
        </button>
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!topic || saving}>
          <Check size={15} className="mr-1.5" />
          {saving ? "Saving…" : "Log session"}
        </button>
      </DialogFooter>
    </>
  );
}
