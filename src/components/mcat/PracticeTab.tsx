import { useState } from "react";
import { AlertCircle, BookOpenCheck, CheckCircle2, Circle, Plus, Trash2 } from "lucide-react";
import {
  CARS_ERROR_TYPES,
  MCAT_ERROR_TYPES,
  type AnyMcatErrorType,
  type McatErrorLog,
  type McatSession,
  type McatTopic,
} from "@/lib/mcat/foundation";
import { formatAccuracy } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

/** Every logged session plus the error log (ported from the legacy page). */
export function PracticeTab({
  topics,
  sessions,
  errors,
  defaultTopicId,
  onSelectTopic,
  onLogSession,
  onDeleteSession,
  onAddError,
  onResolveError,
  onDeleteError,
}: {
  topics: McatTopic[];
  sessions: McatSession[];
  errors: McatErrorLog[];
  defaultTopicId: string | null;
  onSelectTopic: (topicId: string) => void;
  onLogSession: () => void;
  onDeleteSession: (sessionId: string) => void;
  onAddError: (input: { topicId: string; type: string; note: string }) => Promise<void>;
  onResolveError: (errorId: string, resolved: boolean) => void;
  onDeleteError: (errorId: string) => void;
}) {
  const sortedTopics = [...topics].sort((a, b) => a.title.localeCompare(b.title));
  const [topicId, setTopicId] = useState(defaultTopicId ?? sortedTopics[0]?.id ?? "");
  const [type, setType] = useState<AnyMcatErrorType>(MCAT_ERROR_TYPES[0]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const titleById = new Map(topics.map((t) => [t.id, t.title]));

  const addError = async () => {
    setSaving(true);
    try {
      await onAddError({ topicId, type, note: note.trim() });
      setNote("");
    } catch {
      // The hook already showed the error; keep the note.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="card-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpenCheck size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">All sessions</h2>
          </div>
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={onLogSession}>
            <Plus size={13} className="mr-1" />
            Log session
          </button>
        </div>
        {sessions.length === 0 ? (
          <div className="empty-state">No sessions yet. Use the timer on Today or click "Log session".</div>
        ) : (
          <div className="max-h-[480px] space-y-2 overflow-auto pr-1">
            {sessions.map((session) => (
              <div key={session.id} className="rounded-lg border border-border bg-card p-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <button type="button" className="text-left" onClick={() => onSelectTopic(session.topicId)}>
                    <div className="text-sm font-semibold text-foreground">{titleById.get(session.topicId) ?? "Unknown topic"}</div>
                    <div className="mt-0.5 text-muted-foreground">
                      {session.date} · {session.minutes} min · {formatAccuracy(session.questionsCorrect, session.questionsAttempted)} · {session.questionsAttempted}Q
                    </div>
                  </button>
                  <button type="button" className="text-muted-foreground hover:text-rose-600" onClick={() => onDeleteSession(session.id)} aria-label="Delete session">
                    <Trash2 size={14} />
                  </button>
                </div>
                {session.mistakeTypes.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {session.mistakeTypes.map((t) => (
                      <span key={t} className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                        {t}
                      </span>
                    ))}
                  </div>
                ) : null}
                {session.notes ? <div className="mt-2 text-muted-foreground">{session.notes}</div> : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <AlertCircle size={16} className="text-amber-600" />
          <h2 className="text-sm font-semibold text-foreground">Error log</h2>
        </div>
        <div className="space-y-3">
          <select className="input-dark w-full" aria-label="Topic" value={topicId} onChange={(event) => setTopicId(event.target.value)}>
            {sortedTopics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <select className="input-dark w-full" aria-label="Error type" value={type} onChange={(event) => setType(event.target.value as AnyMcatErrorType)}>
            <optgroup label="MCAT">
              {MCAT_ERROR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </optgroup>
            <optgroup label="CARS">
              {CARS_ERROR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </optgroup>
          </select>
          <textarea
            className="input-dark min-h-20 w-full"
            placeholder="Write the exact miss or gap."
            aria-label="What went wrong"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <button type="button" className="btn-secondary flex w-full items-center justify-center gap-2" onClick={() => void addError()} disabled={saving || !topicId}>
            <Plus size={15} />
            {saving ? "Saving…" : "Add error"}
          </button>
          <p className="text-[11px] text-muted-foreground">Logging an error raises that topic's weakness and retest urgency.</p>
        </div>

        <div className="mt-4 max-h-[280px] space-y-2 overflow-auto pr-1">
          {errors.length === 0 ? (
            <div className="empty-state">No errors logged. Classify each miss when it happens.</div>
          ) : (
            errors.map((error) => (
              <div
                key={error.id}
                className={cn("rounded-lg border p-3 text-xs", error.resolved ? "border-emerald-500/25 bg-emerald-500/5" : "border-border bg-card")}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResolveError(error.id, !error.resolved)}
                      aria-label={error.resolved ? "Mark unresolved" : "Mark resolved"}
                      className={cn("transition-colors", error.resolved ? "text-emerald-600" : "text-muted-foreground hover:text-emerald-600")}
                    >
                      {error.resolved ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                    </button>
                    <span className="font-semibold text-foreground">{error.type}</span>
                  </div>
                  <button type="button" className="text-muted-foreground hover:text-rose-600" onClick={() => onDeleteError(error.id)} aria-label="Delete error">
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="mt-1 text-muted-foreground">
                  <button type="button" onClick={() => onSelectTopic(error.topicId)} className="underline-offset-2 hover:underline">
                    {titleById.get(error.topicId) ?? "Unknown topic"}
                  </button>{" "}
                  · {error.date}
                </div>
                {error.note ? <div className="mt-1 text-foreground/80">{error.note}</div> : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
