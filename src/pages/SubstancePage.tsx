import { useEffect, useRef, useState, type ReactNode } from "react";
import ChatGPTPrompt from "@/components/ChatGPTPrompt";
import { SyncBadge } from "@/components/SyncBadge";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";
import { calcSubstanceScore } from "@/lib/calculations";
import {
  fetchSubstanceEntry,
  fetchSubstanceWeek,
  type LifeeeSyncStatus,
  type SubstanceEntry,
  upsertSubstanceEntry,
} from "@/lib/lifeee-persistence";
import { BookOpen, PenLine, MessageSquare, Lightbulb } from "lucide-react";
import {
  CollapsibleSection,
  PageDecisionHeader,
  StatusPill,
} from "@/components/ui-kit";
import { calculateLearningDepthScore } from "@/lib/learning-depth";
import { toDateKey } from "@/lib/date-helpers";

const STORAGE_KEY = "lifeee.substance_logs.v1";

function defaultSubstanceEntry(date: string): SubstanceEntry {
  return {
    date,
    readingDone: "",
    topicStudied: "",
    notesTaken: "",
    flashcardsMade: 0,
    conversationPractice: false,
    newConcept: "",
    whyItMatters: "",
    example: "",
    myOpinion: "",
    conversationAngle: "",
    connectionToAnotherField: "",
    questionOfDay: "",
    writingPractice: false,
    speakingPractice: false,
  };
}

function readLocalSubstanceEntries() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SubstanceEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalSubstanceEntry(entry: SubstanceEntry) {
  if (typeof window === "undefined") return;
  const entries = readLocalSubstanceEntries().filter((item) => item.date !== entry.date);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...entries]));
}

function serializeSubstanceEntry(entry: SubstanceEntry) {
  return JSON.stringify({
    readingDone: entry.readingDone,
    topicStudied: entry.topicStudied,
    notesTaken: entry.notesTaken,
    flashcardsMade: entry.flashcardsMade,
    conversationPractice: entry.conversationPractice,
    newConcept: entry.newConcept,
    whyItMatters: entry.whyItMatters,
    example: entry.example,
    myOpinion: entry.myOpinion,
    conversationAngle: entry.conversationAngle,
    connectionToAnotherField: entry.connectionToAnotherField,
    questionOfDay: entry.questionOfDay,
    writingPractice: entry.writingPractice,
    speakingPractice: entry.speakingPractice,
  });
}

function hasMeaningfulSubstanceDraft(entry: SubstanceEntry) {
  return (
    Boolean(entry.readingDone.trim()) ||
    Boolean(entry.topicStudied.trim()) ||
    Boolean(entry.notesTaken.trim()) ||
    entry.flashcardsMade > 0 ||
    entry.conversationPractice ||
    Boolean(entry.newConcept.trim()) ||
    Boolean(entry.whyItMatters?.trim()) ||
    Boolean(entry.example?.trim()) ||
    Boolean(entry.myOpinion?.trim()) ||
    Boolean(entry.conversationAngle?.trim()) ||
    Boolean(entry.connectionToAnotherField?.trim()) ||
    Boolean(entry.questionOfDay.trim()) ||
    entry.writingPractice ||
    entry.speakingPractice
  );
}

export default function SubstancePage() {
  const today = toDateKey();
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  const weekStartKey = toDateKey(weekStart);
  const { hasSupabaseConfig, isLoading: sessionLoading, userId } = useSupabaseSession();
  const [form, setForm] = useState<SubstanceEntry>(() => {
    return readLocalSubstanceEntries().find((entry) => entry.date === today) ?? defaultSubstanceEntry(today);
  });
  const [trend, setTrend] = useState<{ date: string; score: number }[]>([]);
  const [syncStatus, setSyncStatus] = useState<LifeeeSyncStatus>("local");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ local: SubstanceEntry; cloud: SubstanceEntry } | null>(null);
  const remoteLoadedRef = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (sessionLoading) {
        setSyncStatus("loading");
        return;
      }

      const localEntries = readLocalSubstanceEntries();
      const localDraft = localEntries.find((entry) => entry.date === today) ?? null;
      const localEntry = localDraft && hasMeaningfulSubstanceDraft(localDraft) ? localDraft : null;

      if (!hasSupabaseConfig || !userId) {
        remoteLoadedRef.current = false;
        setForm(localEntry ?? defaultSubstanceEntry(today));
        setTrend(
          localEntries
            .filter((entry) => entry.date >= weekStartKey)
            .map((entry) => ({
              date: entry.date,
              score: calcSubstanceScore(
                entry.readingDone,
                entry.notesTaken,
                entry.writingPractice,
                entry.speakingPractice,
                entry.newConcept,
              ),
            })),
        );
        setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
        return;
      }

      setSyncStatus("loading");
      setSyncError(null);

      try {
        const [remoteEntry, remoteTrend] = await Promise.all([
          fetchSubstanceEntry(userId, today),
          fetchSubstanceWeek(userId, weekStartKey),
        ]);
        if (!active) return;

        let nextSyncStatus: LifeeeSyncStatus = "saved";

        if (
          remoteEntry &&
          localEntry &&
          serializeSubstanceEntry(remoteEntry) !== serializeSubstanceEntry(localEntry)
        ) {
          setForm(remoteEntry);
          setConflict({ local: localEntry, cloud: remoteEntry });
          nextSyncStatus = "local";
        } else if (!remoteEntry && localEntry) {
          const uploaded = await upsertSubstanceEntry(userId, localEntry);
          if (!active) return;
          setForm(uploaded);
          writeLocalSubstanceEntry(uploaded);
          setConflict(null);
        } else if (remoteEntry) {
          setForm(remoteEntry);
          writeLocalSubstanceEntry(remoteEntry);
          setConflict(null);
        } else {
          setForm(defaultSubstanceEntry(today));
          setConflict(null);
          nextSyncStatus = "local";
        }

        setTrend(remoteTrend);
        remoteLoadedRef.current = true;
        setSyncStatus(nextSyncStatus);
      } catch (error) {
        if (!active) return;
        setSyncError(error instanceof Error ? error.message : "Could not load substance log.");
        setSyncStatus("error");
      }
    })();

    return () => {
      active = false;
    };
  }, [hasSupabaseConfig, sessionLoading, today, userId, weekStartKey]);

  const depthScore = calculateLearningDepthScore({
    coreIdea: form.newConcept,
    question: form.questionOfDay,
    writingPractice: form.writingPractice,
    speakingPractice: form.speakingPractice,
    conversationPractice: form.conversationPractice,
  });
  const score = depthScore / 100;

  const handleSave = async () => {
    if (conflict) {
      setSyncError("Choose Use local, Use cloud, or Cancel before saving.");
      return;
    }

    const entry = { ...form, date: today, substanceScore: score };
    writeLocalSubstanceEntry(entry);

    if (hasSupabaseConfig && userId && remoteLoadedRef.current) {
      try {
        setSyncStatus("saving");
        const saved = await upsertSubstanceEntry(userId, entry);
        setForm(saved);
        writeLocalSubstanceEntry(saved);
        setTrend(await fetchSubstanceWeek(userId, weekStartKey));
        setSyncStatus("saved");
        setSyncError(null);
      } catch (error) {
        setSyncError(error instanceof Error ? error.message : "Could not save substance log.");
        setSyncStatus("error");
      }
    } else {
      setSyncStatus(hasSupabaseConfig ? "waiting" : "local");
    }
  };

  const handleUseLocalConflict = async () => {
    if (!conflict || !userId) return;
    try {
      setSyncStatus("saving");
      setSyncError(null);
      const localScore = calcSubstanceScore(
        conflict.local.readingDone,
        conflict.local.notesTaken,
        conflict.local.writingPractice,
        conflict.local.speakingPractice,
        conflict.local.newConcept,
      );
      const saved = await upsertSubstanceEntry(userId, {
        ...conflict.local,
        date: today,
        substanceScore: localScore,
      });
      setForm(saved);
      writeLocalSubstanceEntry(saved);
      setTrend(await fetchSubstanceWeek(userId, weekStartKey));
      setConflict(null);
      setSyncStatus("saved");
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Could not save local substance draft.");
      setSyncStatus("error");
    }
  };

  const handleUseCloudConflict = () => {
    if (!conflict) return;
    setForm(conflict.cloud);
    writeLocalSubstanceEntry(conflict.cloud);
    setConflict(null);
    setSyncError(null);
    setSyncStatus("saved");
  };

  const promptText = `Here is what I learned or thought about today:

Topic: ${form.topicStudied || "—"}
Reading: ${form.readingDone || "—"}
Notes: ${form.notesTaken || "—"}
New concept: ${form.newConcept || "—"}
Why it matters: ${form.whyItMatters || "—"}
Example: ${form.example || "—"}
My opinion: ${form.myOpinion || "—"}
Question of the day: ${form.questionOfDay || "—"}
Writing practice: ${form.writingPractice ? "Yes" : "No"}
Speaking practice: ${form.speakingPractice ? "Yes" : "No"}
Learning Depth: ${(score * 100).toFixed(0)}%

Turn this into a deeper explanation, 5 talking points, and 3 questions I could use in a real conversation.`;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#ddd4c6] pb-4">
        <PageDecisionHeader
          title="Depth & Learning"
          question="What did I learn, how did it change my thinking, and can I explain it?"
        >
          <SyncBadge status={syncStatus} />
        </PageDecisionHeader>
        {syncError && <p className="mt-2 text-xs text-destructive">{syncError}</p>}
        {conflict ? (
          <div className="mt-3 rounded border border-[#c39a4e]/30 bg-[#c39a4e]/10 p-3 text-xs text-[#6f685f]">
            <div className="font-semibold text-[#25313c]">Local draft and cloud learning log both exist.</div>
            <div className="mt-1">Choose one before saving so cloud data is not overwritten silently.</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={handleUseLocalConflict} className="btn-primary px-3 py-1 text-xs">
                Use local
              </button>
              <button type="button" onClick={handleUseCloudConflict} className="btn-primary px-3 py-1 text-xs">
                Use cloud
              </button>
              <button
                type="button"
                onClick={() => setConflict(null)}
                className="rounded border border-[#ddd4c6] px-3 py-1 text-xs text-[#6f685f]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <CollapsibleSection title="Learning Principles">
        <div className="grid gap-2 text-sm text-[#6f685f] md:grid-cols-2">
          <div>Keep the topic narrow enough to explain today.</div>
          <div>One core idea beats a pile of unprocessed notes.</div>
          <div>Questions reveal whether the idea is actually understood.</div>
          <div>If you can explain it, you can use it.</div>
        </div>
      </CollapsibleSection>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#25313c]">IDEA + LEARNING LOG</h3>
            <span className="text-[10px] text-[#6a9a74]">
              Topic studied and notes taken save.
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Reading/source</span>
              <input
                type="text"
                placeholder="Book, article, lecture, video"
                value={form.readingDone}
                onChange={(e) => setForm((p) => ({ ...p, readingDone: e.target.value }))}
                className="input-dark w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Topic studied</span>
              <input
                type="text"
                placeholder="Topic studied"
                value={form.topicStudied}
                onChange={(e) => setForm((p) => ({ ...p, topicStudied: e.target.value }))}
                className="input-dark w-full"
              />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Core idea</span>
              <textarea
                placeholder="Write the idea in one sentence"
                value={form.newConcept}
                onChange={(e) => setForm((p) => ({ ...p, newConcept: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Why it matters</span>
              <textarea
                placeholder="Connect it to a decision, problem, or person"
                value={form.whyItMatters ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, whyItMatters: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Example</span>
              <textarea
                placeholder="Concrete example"
                value={form.example ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, example: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">My opinion</span>
              <textarea
                placeholder="Agree, doubt, or refine"
                value={form.myOpinion ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, myOpinion: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Question of the day</span>
              <textarea
                placeholder="Question worth asking"
                value={form.questionOfDay}
                onChange={(e) => setForm((p) => ({ ...p, questionOfDay: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Conversation angle</span>
              <textarea
                placeholder="How to bring this up naturally"
                value={form.conversationAngle ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, conversationAngle: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Connection to another field</span>
              <textarea
                placeholder="Connect to health, school, faith, money, or work"
                value={form.connectionToAnotherField ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, connectionToAnotherField: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1 block text-[10px] uppercase text-[#6f685f]">Notes / reading synthesis</span>
              <textarea
                placeholder="Useful context, quotes in your own words, or links"
                value={form.notesTaken}
                onChange={(e) => setForm((p) => ({ ...p, notesTaken: e.target.value }))}
                className="input-dark h-16 resize-none w-full"
              />
            </label>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-[#6f685f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.writingPractice}
                  onChange={(e) => setForm((p) => ({ ...p, writingPractice: e.target.checked }))}
                  className="rounded"
                />
                Writing practice
              </label>
              <label className="flex items-center gap-2 text-xs text-[#6f685f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.speakingPractice}
                  onChange={(e) => setForm((p) => ({ ...p, speakingPractice: e.target.checked }))}
                  className="rounded"
                />
                Speaking practice
              </label>
              <label className="flex items-center gap-2 text-xs text-[#6f685f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.conversationPractice}
                  onChange={(e) => setForm((p) => ({ ...p, conversationPractice: e.target.checked }))}
                  className="rounded"
                />
                Conversation practice
              </label>
            </div>
            <div>
              <label className="text-[10px] uppercase text-[#6f685f] block mb-1">Flashcards made</label>
              <input
                type="number"
                value={form.flashcardsMade}
                onChange={(e) => setForm((p) => ({ ...p, flashcardsMade: Number(e.target.value) }))}
                className="input-dark w-24"
              />
            </div>
          </div>
          <button onClick={handleSave} className="btn-primary w-full mt-3">
            {syncStatus === "saving" ? "Saving..." : "Save & Score"}
          </button>
        </div>

        <div className="space-y-4">
          <div className="card-surface p-4 text-center">
            <h3 className="text-sm font-semibold text-[#25313c] mb-3">LEARNING DEPTH</h3>
            <div
              className="text-4xl font-bold transition-colors"
              style={{ color: depthScore >= 80 ? "#6a9a74" : depthScore >= 50 ? "#c39a4e" : "#c97a73" }}
            >
              {depthScore}%
            </div>
            <div className="text-xs text-[#6f685f] mt-1">
              {depthScore >= 80 ? "Deep thinker" : depthScore >= 50 ? "Building" : "Start reading"}
            </div>
            <StatusPill tone={depthScore >= 80 ? "good" : depthScore >= 50 ? "warning" : "neutral"} className="mt-2">
              Next: explain one idea
            </StatusPill>
          </div>

          <CollapsibleSection title="How this score is calculated">
            <h3 className="text-sm font-semibold text-[#25313c] mb-2">FACTORS</h3>
            <div className="space-y-2">
              <FactorBar label="Core idea" value={form.newConcept ? 20 : 0} max={20} icon={<BookOpen size={12} />} />
              <FactorBar label="Question" value={form.questionOfDay ? 20 : 0} max={20} icon={<Lightbulb size={12} />} />
              <FactorBar label="Writing" value={form.writingPractice ? 20 : 0} max={20} icon={<PenLine size={12} />} />
              <FactorBar label="Speaking" value={form.speakingPractice ? 20 : 0} max={20} icon={<MessageSquare size={12} />} />
              <FactorBar label="Conversation" value={form.conversationPractice ? 20 : 0} max={20} icon={<MessageSquare size={12} />} />
            </div>
          </CollapsibleSection>

          <div className="card-surface p-4">
            <h3 className="text-sm font-semibold text-[#25313c] mb-2">WEEKLY TREND</h3>
            <div className="flex gap-1">
              {trend.map((day, i) => (
                <div key={`${day.date}-${i}`} className="flex-1 rounded flex items-end justify-center" style={{ height: "40px" }}>
                  <div
                    className="w-full rounded-t"
                    style={{
                      height: `${day.score * 100}%`,
                      backgroundColor: day.score >= 0.6 ? "#6a9a74" : day.score >= 0.3 ? "#c39a4e" : "#c97a73",
                      opacity: 0.6,
                    }}
                  />
                </div>
              ))}
              {trend.length === 0 && Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex-1 h-10 bg-[#f7f3ed] rounded" />
              ))}
            </div>
          </div>
        </div>
      </div>

      <ChatGPTPrompt title="Deepen Understanding" promptText={promptText} />
    </div>
  );
}

function FactorBar({ label, value, max, icon }: { label: string; value: number; max: number; icon: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[#6f685f]">{icon}</span>
      <span className="text-[10px] text-[#6f685f] w-16">{label}</span>
      <div className="flex-1 h-1 bg-[#ece5da] rounded-full overflow-hidden">
        <div className="h-full bg-[#c39a4e] rounded-full" style={{ width: `${(value / max) * 100}%` }} />
      </div>
      <span className="font-mono-data text-[10px] text-[#6f685f] w-6">{value}%</span>
    </div>
  );
}
