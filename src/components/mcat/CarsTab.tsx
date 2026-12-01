import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { Check, FlaskConical, Trash2, TrendingUp } from "lucide-react";
import { Metric, NumberField } from "@/components/mcat/primitives";
import { CARS_ERROR_TYPES, type CarsEntry, type CarsErrorType } from "@/lib/mcat/foundation";
import type { McatCarsInput } from "@/lib/mcat/actions";
import type { McatInsights } from "@/lib/mcat/insights";
import { formatAccuracy, formatDayLabel } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

const EMPTY_FORM: McatCarsInput = { passages: 1, questionsAttempted: 0, questionsCorrect: 0, errorTypes: [], minutes: 12 };

/** CARS logging and history (ported from the legacy page). */
export function CarsTab({
  entries,
  insights,
  onSubmit,
  onDelete,
}: {
  entries: CarsEntry[];
  insights: McatInsights;
  onSubmit: (input: McatCarsInput) => Promise<void>;
  onDelete: (entryId: string) => void;
}) {
  const [form, setForm] = useState<McatCarsInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const toggleError = (t: CarsErrorType) =>
    setForm((c) => ({ ...c, errorTypes: c.errorTypes.includes(t) ? c.errorTypes.filter((x) => x !== t) : [...c.errorTypes, t] }));

  const submit = async () => {
    setSaving(true);
    try {
      await onSubmit({ ...form, questionsCorrect: Math.min(form.questionsCorrect, form.questionsAttempted) });
      setForm(EMPTY_FORM);
    } catch {
      // The hook already showed the error; keep the form as typed.
    } finally {
      setSaving(false);
    }
  };

  const chartData = insights.carsPassagesPerWeek.map((w) => ({ label: formatDayLabel(w.weekStart), passages: w.passages }));

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.1fr]">
      <div className="card-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <FlaskConical size={16} className="text-violet-500" />
          <h2 className="text-sm font-semibold text-foreground">Log a CARS session</h2>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Passages" value={form.passages} onChange={(passages) => setForm((c) => ({ ...c, passages }))} />
          <NumberField label="Minutes" value={form.minutes} onChange={(minutes) => setForm((c) => ({ ...c, minutes }))} />
          <NumberField label="Questions attempted" value={form.questionsAttempted} onChange={(questionsAttempted) => setForm((c) => ({ ...c, questionsAttempted }))} />
          <NumberField label="Questions correct" value={form.questionsCorrect} onChange={(questionsCorrect) => setForm((c) => ({ ...c, questionsCorrect }))} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Accuracy is optional. Leave questions at 0 to track only passages and miss types.
        </p>
        <div className="mt-3">
          <div className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">CARS miss types</div>
          <div className="flex flex-wrap gap-2">
            {CARS_ERROR_TYPES.map((t) => {
              const active = form.errorTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleError(t)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors",
                    active ? "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300" : "border-border bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>
        <button type="button" className="btn-primary mt-3 flex w-full items-center justify-center gap-2" onClick={() => void submit()} disabled={saving || form.passages <= 0}>
          <Check size={15} />
          {saving ? "Saving…" : "Log CARS passage"}
        </button>
        <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
          <Metric label="This week" value={`${insights.summary.carsPassageCountThisWeek}`} />
          <Metric label="CARS risk" value={insights.summary.carsRisk.toFixed(1)} />
          <Metric label="All-time accuracy" value={insights.carsAccuracy} />
        </div>
      </div>

      <div className="card-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <TrendingUp size={16} className="text-violet-500" />
          <h2 className="text-sm font-semibold text-foreground">Passages per week</h2>
        </div>
        <div className="h-[180px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="rgba(111, 104, 95, 0.14)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} width={28} />
              <RechartsTooltip
                contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 12 }}
                cursor={{ fill: "rgba(154, 123, 189, 0.08)" }}
              />
              <Bar dataKey="passages" fill="#9a7bbd" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-4 max-h-[300px] space-y-2 overflow-auto pr-1">
          {entries.length === 0 ? (
            <div className="empty-state">No CARS entries yet. Log one untimed passage to start a baseline.</div>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3 text-xs">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">
                    {entry.date} · {entry.passages} passage{entry.passages === 1 ? "" : "s"}
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    {entry.minutes} min · {formatAccuracy(entry.questionsCorrect, entry.questionsAttempted)} · {entry.questionsAttempted}Q
                  </div>
                  {entry.errorTypes.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {entry.errorTypes.map((t) => (
                        <span key={t} className="rounded-full border border-violet-500/20 bg-violet-500/5 px-2 py-0.5 text-[10px] text-violet-700 dark:text-violet-300">
                          {t}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <button type="button" className="text-muted-foreground hover:text-rose-600" onClick={() => onDelete(entry.id)} aria-label="Delete CARS entry">
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
