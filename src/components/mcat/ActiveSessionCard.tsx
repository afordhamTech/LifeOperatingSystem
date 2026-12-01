import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, Pause, Play, Square, X } from "lucide-react";
import { CollapsibleSection } from "@/components/ui-kit";
import { activeSessionElapsedMs, type ActiveMcatSession, type McatTopic } from "@/lib/mcat/foundation";
import { formatHms, priorityClass } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

/** The finished plan day a timer still waits on (see timerFinishedDay). */
export type McatTimerFinishedDay = {
  title: string;
  /** False once the day has a session (logged on another device). */
  canLog: boolean;
  /** When the clock stopped because the day was finished elsewhere; null if it was paused. */
  stopsAt: number | null;
};

type Props = {
  activeSession: ActiveMcatSession | null;
  /** Set when the timer is on a finished day: it only waits to be logged or discarded. */
  finishedDay?: McatTimerFinishedDay | null;
  topics: McatTopic[];
  defaultTopicId: string | null;
  onStart: (topicId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onCancel: () => void;
  onChangeTopic: (topicId: string) => void;
  /** Log results for the finished day the timer is on. */
  onLogFinishedDay?: () => void;
};

/** The running study timer (spec §3 decision 6, §15.6). */
export function ActiveSessionCard(props: Props) {
  if (!props.activeSession) {
    return <IdleStartCard key={props.defaultTopicId ?? "none"} topics={props.topics} defaultTopicId={props.defaultTopicId} onStart={props.onStart} />;
  }
  if (props.finishedDay) {
    return (
      <FinishedDayTimerCard
        activeSession={props.activeSession}
        finishedDay={props.finishedDay}
        topics={props.topics}
        onLog={props.onLogFinishedDay}
        onLogAdHoc={props.onStop}
        onCancel={props.onCancel}
      />
    );
  }
  return <RunningSessionCard {...props} activeSession={props.activeSession} />;
}

/**
 * A timer kept on a finished day (Mark done, then "log later", or a day
 * finished in the Daily OS). Its minutes are final, so it offers only Log
 * results and Discard: resuming it or changing its topic would fold new study
 * into that day's log. If the day was logged meanwhile (on another device, or
 * from Needs logging on a page that didn't have this timer), that log most
 * likely counts these minutes already, so Discard comes first. Log separately
 * is there for study the log left out.
 */
function FinishedDayTimerCard({
  activeSession,
  finishedDay,
  topics,
  onLog,
  onLogAdHoc,
  onCancel,
}: {
  activeSession: ActiveMcatSession;
  finishedDay: McatTimerFinishedDay;
  topics: McatTopic[];
  onLog?: () => void;
  onLogAdHoc: () => void;
  onCancel: () => void;
}) {
  // A paused timer's minutes are banked; a running one stopped when its day
  // was finished (stopsAt). Its clock doesn't tick, so no interval here.
  const [shownAt] = useState(() => Date.now());
  const elapsed = activeSessionElapsedMs(activeSession, finishedDay.stopsAt ?? shownAt);
  const topic = topics.find((t) => t.id === activeSession.topicId) ?? null;
  return (
    <div className="card-elevated p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300">
          <CheckCircle2 size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {finishedDay.canLog ? "Finished · waiting to be logged" : "Finished · already logged"}
          </div>
          <div className="mt-1 text-base font-semibold text-foreground">{finishedDay.title}</div>
          <div className="mt-1.5 text-xs text-muted-foreground">
            {topic ? `${topic.title} · ` : ""}
            {finishedDay.canLog
              ? "Your timer's minutes are kept for this day's log."
              : "This day already has a log, which most likely counts these minutes. Discard the timer, or log its minutes separately only if they were extra study."}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="font-mono-data text-3xl font-semibold tabular-nums text-foreground" aria-live="off">
            {formatHms(elapsed)}
          </div>
          {finishedDay.canLog ? (
            <div className="flex items-center gap-2">
              {onLog ? (
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onLog}>
                  <ClipboardCheck size={13} className="mr-1" />
                  Log results
                </button>
              ) : (
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onLogAdHoc}>
                  <Square size={13} className="mr-1" />
                  Log session
                </button>
              )}
              <button
                type="button"
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-rose-600"
                onClick={onCancel}
                aria-label="Discard this timer"
                title="Discard without logging"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onLogAdHoc}>
                <Square size={13} className="mr-1" />
                Log separately
              </button>
              <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onCancel} title="Discard without logging">
                <X size={13} className="mr-1" />
                Discard
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RunningSessionCard({
  activeSession,
  topics,
  onPause,
  onResume,
  onStop,
  onCancel,
  onChangeTopic,
}: Props & { activeSession: ActiveMcatSession }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!activeSession.isRunning) return;
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [activeSession.isRunning]);
  const elapsed = activeSessionElapsedMs(activeSession, Math.max(now, activeSession.lastResumedAt ?? 0));
  const topic = topics.find((t) => t.id === activeSession.topicId) ?? null;

  return (
    <div className="card-elevated p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={cn(
            "flex h-12 w-12 items-center justify-center rounded-xl",
            activeSession.isRunning
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300",
          )}
        >
          {activeSession.isRunning ? <Play size={20} /> : <Pause size={20} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {activeSession.isRunning ? "In session" : "Paused"}
          </div>
          <div className="mt-1 text-base font-semibold text-foreground">{topic?.title ?? "Choose a topic below"}</div>
          {topic ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className={cn("rounded-full border px-2 py-0.5", priorityClass(topic.priorityLabel))}>{topic.priorityLabel}</span>
              <span>{topic.unit}</span>
            </div>
          ) : null}
          <CollapsibleSection title="Change topic" className="mt-3" defaultOpen={!topic}>
            <label htmlFor="mcat-active-topic-picker" className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
              Topic
            </label>
            <select
              id="mcat-active-topic-picker"
              className="input-dark w-full max-w-md text-sm"
              value={activeSession.topicId}
              onChange={(e) => onChangeTopic(e.target.value)}
            >
              {!topic ? <option value="">Choose a topic…</option> : null}
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </CollapsibleSection>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="font-mono-data text-3xl font-semibold tabular-nums text-foreground" aria-live="off">
            {formatHms(elapsed)}
          </div>
          <div className="flex items-center gap-2">
            {activeSession.isRunning ? (
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onPause}>
                <Pause size={13} className="mr-1" />
                Pause
              </button>
            ) : (
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onResume}>
                <Play size={13} className="mr-1" />
                Resume
              </button>
            )}
            <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onStop}>
              <Square size={13} className="mr-1" />
              Stop &amp; log
            </button>
            <button
              type="button"
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-rose-600"
              onClick={onCancel}
              aria-label="Discard this session"
              title="Discard without logging"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function IdleStartCard({
  topics,
  defaultTopicId,
  onStart,
}: {
  topics: McatTopic[];
  defaultTopicId: string | null;
  onStart: (topicId: string) => void;
}) {
  const recommended = topics.find((t) => t.id === defaultTopicId) ?? null;
  // The picker hides "Delay Until Coursework" topics, except the recommended
  // one: hiding it would show one topic while Study now starts another.
  const studyable = topics.filter((t) => t.priorityLabel !== "Delay Until Coursework" || t.id === recommended?.id);
  const [pickerTopicId, setPickerTopicId] = useState(recommended?.id ?? studyable[0]?.id ?? "");
  return (
    <div className="card-elevated p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Play size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-foreground">Start a focused session</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {recommended
              ? `Recommended: ${recommended.title}. Start the timer and log it when you're done.`
              : "Pick a topic, start the timer, and log it when you're done."}
          </p>
        </div>
        <button type="button" className="btn-primary whitespace-nowrap" onClick={() => onStart(pickerTopicId)} disabled={!pickerTopicId}>
          <Play size={15} className="mr-1.5" />
          Study now
        </button>
      </div>
      <CollapsibleSection title="Choose a different topic" className="mt-3">
        <label htmlFor="mcat-topic-picker" className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
          Topic
        </label>
        <select id="mcat-topic-picker" className="input-dark w-full" value={pickerTopicId} onChange={(e) => setPickerTopicId(e.target.value)}>
          {studyable.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </CollapsibleSection>
    </div>
  );
}
