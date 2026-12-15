import { useEffect, useRef, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { SyncBadge } from "@/components/SyncBadge";
import type { SleepLogRow } from "@/lib/supabase-types";
import { dateKeyDaysBefore, formatDateKeyLabel } from "@/lib/date-label";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { useToday } from "@/hooks/useToday";
import { runSupabasePersistence } from "@/lib/persistence-runner";
import {
  fetchSleepLog,
  fetchSleepLogs,
  upsertSleepLog,
} from "@/lib/lifeee-persistence";
import { PageDecisionHeader } from "@/components/ui-kit";
import {
  EMPTY_SLEEP_ENTRY,
  describeNight,
  formatSleepHours,
  sleepEntryFromRow,
  sleepEntryHours,
  sleepEntryProblem,
  sleepEntryToPayload,
  summarizeSleepWeek,
  type SleepEntry,
} from "@/lib/sleep-log";

const labelClass = "mb-1 block text-xs text-[#6f685f]";

export default function SleepPage() {
  const today = useToday();
  const {
    hasSupabaseConfig: supabaseConfigured,
    isLoading: sessionLoading,
    userId,
  } = useSupabaseSession();
  const [entry, setEntry] = useState<SleepEntry>(EMPTY_SLEEP_ENTRY);
  const [history, setHistory] = useState<SleepLogRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remoteLoadedRef = useRef(false);
  const { syncStatus, setSyncStatus } = useSyncStatus("local");

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (sessionLoading) {
        setIsLoading(true);
        setSyncStatus("waiting");
        return;
      }

      if (!supabaseConfigured || !userId) {
        if (!active) return;
        remoteLoadedRef.current = false;
        setIsLoading(false);
        setNotice(
          supabaseConfigured
            ? "Not signed in. Sign in to save; nothing on this page is kept until then."
            : "Sign-in is unavailable right now, so nothing on this page can be saved."
        );
        setSyncStatus(supabaseConfigured ? "waiting" : "local");
        return;
      }

      setIsLoading(true);
      setError(null);
      setNotice(null);
      setSyncStatus("loading");

      try {
        const [todayRow, weekRows] = await Promise.all([
          fetchSleepLog(userId, today),
          fetchSleepLogs(userId, dateKeyDaysBefore(today, 6), today),
        ]);

        if (!active) return;

        setEntry(todayRow ? sleepEntryFromRow(todayRow) : EMPTY_SLEEP_ENTRY);
        setHistory(weekRows);
        remoteLoadedRef.current = true;
        setIsLoading(false);
        setSyncStatus(todayRow ? "saved" : "local");
      } catch (loadError) {
        if (!active) return;
        remoteLoadedRef.current = false;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load sleep logs."
        );
        setIsLoading(false);
        setSyncStatus("error");
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [sessionLoading, setSyncStatus, supabaseConfigured, today, userId]);

  const hours = sleepEntryHours(entry);
  const update = (patch: Partial<SleepEntry>) =>
    setEntry(current => ({ ...current, ...patch }));

  const handleSave = async () => {
    const problem = sleepEntryProblem(entry);
    if (problem) {
      setNotice(problem);
      return;
    }

    if (!userId) {
      setSyncStatus(supabaseConfigured ? "waiting" : "local");
      setNotice(
        supabaseConfigured
          ? "Needs sign-in. This is not saved yet."
          : "Sign-in is unavailable, so this can't be saved."
      );
      return;
    }

    setIsSaving(true);
    setError(null);
    setNotice(null);
    setSyncStatus("saving");

    const result = await runSupabasePersistence({
      hasSupabaseConfig: supabaseConfigured,
      userId,
      hasLoadedRemote: remoteLoadedRef.current,
      operation: () =>
        upsertSleepLog(userId, {
          date: today,
          ...sleepEntryToPayload(entry, today),
        }),
    });

    if (result.ok) {
      const saved = result.data;
      if (saved) {
        setEntry(sleepEntryFromRow(saved));
        // Update the list from the saved row rather than refetching it.
        setHistory(current =>
          [...current.filter(row => row.date !== saved.date), saved].sort(
            (a, b) => a.date.localeCompare(b.date)
          )
        );
      }
      setNotice("Saved.");
      setSyncStatus(result.status);
    } else {
      setError(result.error);
      setSyncStatus(result.status);
    }

    setIsSaving(false);
  };

  const nights = [...history].reverse();

  return (
    <div className="max-w-3xl space-y-6">
      <PageDecisionHeader
        title="Sleep"
        question="When you went to bed and woke up. The rest is optional."
      >
        <SyncBadge status={syncStatus} />
      </PageDecisionHeader>

      <section className="card-surface p-5">
        <h2 className="mb-4 text-sm font-semibold text-[#25313c]">
          Last night
        </h2>

        {error ? (
          <p className="mb-4 rounded border border-[#c97a73]/30 bg-[#c97a73]/10 px-3 py-2 text-xs text-[#c97a73]">
            {error}
          </p>
        ) : null}

        {notice ? (
          <p className="mb-4 rounded border border-[#ddd4c6] bg-[#fdfaf4] px-3 py-2 text-xs text-[#6f685f]">
            {notice}
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sleep-bedtime" className={labelClass}>
              Went to bed
            </label>
            <input
              id="sleep-bedtime"
              type="time"
              value={entry.bedtime}
              onChange={e => update({ bedtime: e.target.value })}
              className="input-dark w-full"
            />
          </div>
          <div>
            <label htmlFor="sleep-wake" className={labelClass}>
              Woke up
            </label>
            <input
              id="sleep-wake"
              type="time"
              value={entry.wakeTime}
              onChange={e => update({ wakeTime: e.target.value })}
              className="input-dark w-full"
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-[#6f685f]">
          {hours != null
            ? `${formatSleepHours(hours)} in bed`
            : "Enter both times to see how long you were in bed."}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sleep-nap" className={labelClass}>
              Nap, minutes (optional)
            </label>
            <input
              id="sleep-nap"
              type="number"
              min={0}
              step={5}
              inputMode="numeric"
              value={entry.napMinutes}
              onChange={e => update({ napMinutes: e.target.value })}
              className="input-dark w-full"
            />
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="sleep-notes" className={labelClass}>
            Notes (optional)
          </label>
          <textarea
            id="sleep-notes"
            className="input-dark h-20 w-full resize-none"
            placeholder="Anything worth remembering, like late caffeine or waking up at 4"
            value={entry.notes}
            onChange={e => update({ notes: e.target.value })}
          />
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="btn-primary mt-4 inline-flex w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isSaving || isLoading || sessionLoading}
        >
          {isSaving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Save size={14} />
          )}
          {isSaving ? "Saving..." : "Save"}
        </button>
      </section>

      <section className="card-surface p-5">
        <h2 className="text-sm font-semibold text-[#25313c]">Last 7 nights</h2>
        <p className="mt-1 text-sm text-[#6f685f]">
          {summarizeSleepWeek(history)}
        </p>
        {nights.length > 0 ? (
          <ul className="mt-3 divide-y divide-[#e3d8c9]">
            {nights.map(row => (
              <li key={row.id} className="py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm text-[#25313c]">
                    {formatDateKeyLabel(row.date)}
                  </span>
                  <span className="text-xs text-[#6f685f]">
                    {describeNight(row)}
                  </span>
                </div>
                {row.notes ? (
                  <p className="mt-0.5 text-xs text-[#8c8478]">{row.notes}</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
