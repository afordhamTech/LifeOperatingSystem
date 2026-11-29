import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, Check, Clipboard, Clock, Flame, TrendingUp } from "lucide-react";
import { Metric } from "@/components/mcat/primitives";
import type { McatInsights } from "@/lib/mcat/insights";
import { fillMcatTutorPrompt, fillMcatWeeklyReviewPrompt } from "@/lib/mcat/prompt-export";
import type { McatControlCenterSnapshot } from "@/lib/mcat/types";
import { MCAT_CHART_COLORS, copyText } from "@/lib/mcat/ui-format";

const TOOLTIP_STYLE = { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 12 };

/** Weekly review: charts, weak spots, and data-filled ChatGPT prompts (spec §9 #7). */
export function ReviewTab({ snapshot, insights }: { snapshot: McatControlCenterSnapshot; insights: McatInsights }) {
  const [copied, setCopied] = useState<"tutor" | "weekly" | null>(null);
  const { summary } = insights;
  const mistakes = insights.mistakeBreakdown.slice(0, 8);
  const titleById = new Map(snapshot.topics.map((t) => [t.id, t.title]));

  const copy = async (kind: "tutor" | "weekly") => {
    await copyText(kind === "tutor" ? fillMcatTutorPrompt(snapshot) : fillMcatWeeklyReviewPrompt(snapshot));
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1800);
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Sessions this week" value={String(summary.sessionsThisWeek.length)} />
        <Metric label="Minutes this week" value={String(snapshot.weeklyProgress.minutesDone)} />
        <Metric label="Accuracy this week" value={snapshot.weeklyProgress.questionsThisWeek > 0 ? `${snapshot.weeklyProgress.accuracyThisWeek}%` : "—"} />
        <Metric label="Foundation progress" value={`${snapshot.metrics.foundationProgressPct}%`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <TrendingUp size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Accuracy by week</h2>
          </div>
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={insights.weeklyAccuracy} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="rgba(111, 104, 95, 0.14)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis domain={[0, 100]} tickLine={false} axisLine={false} fontSize={11} width={32} />
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} formatter={(value) => [`${value}%`, "Accuracy"]} />
                <Line type="monotone" dataKey="accuracy" stroke="#6b87ae" strokeWidth={2} dot={{ r: 3, fill: "#6b87ae" }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <Clock size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Daily minutes (14 days)</h2>
          </div>
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.dailySeries} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid stroke="rgba(111, 104, 95, 0.14)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} width={28} />
                <RechartsTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(107, 135, 174, 0.08)" }} formatter={(value) => [`${value} min`, "Minutes"]} />
                <Bar dataKey="minutes" fill="#6b87ae" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <Flame size={16} className="text-rose-500" />
            <h2 className="text-sm font-semibold text-foreground">Weakest topics</h2>
          </div>
          <ol className="space-y-1.5 text-sm">
            {snapshot.weakTopics.map((t, i) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-foreground">
                  {i + 1}. {t.title}
                </span>
                <span className="shrink-0 font-mono-data text-xs text-muted-foreground">weakness {t.weakness}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <AlertCircle size={16} className="text-amber-600" />
            <h2 className="text-sm font-semibold text-foreground">Recent unresolved errors</h2>
          </div>
          {snapshot.recentErrors.length === 0 ? (
            <div className="empty-state">No open errors. Nice.</div>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {snapshot.recentErrors.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-foreground">
                    {e.type} · {titleById.get(e.topicId) ?? e.topicId}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{e.date}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <AlertCircle size={16} className="text-amber-600" />
            <h2 className="text-sm font-semibold text-foreground">Mistakes (last 30 days)</h2>
          </div>
          {mistakes.length === 0 ? (
            <div className="empty-state">No mistakes logged yet. Classify each miss when it happens.</div>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={mistakes} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} layout="vertical">
                  <CartesianGrid stroke="rgba(111, 104, 95, 0.14)" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis dataKey="type" type="category" tickLine={false} axisLine={false} width={140} fontSize={11} />
                  <RechartsTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(195, 154, 78, 0.08)" }} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                    {mistakes.map((m, idx) => (
                      <Cell key={m.type} fill={MCAT_CHART_COLORS[idx % MCAT_CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
        <div className="card-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <Clipboard size={16} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">ChatGPT prompts</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Paste into ChatGPT. Your current MCAT data is already filled in.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-primary flex items-center gap-2" onClick={() => void copy("tutor")}>
              {copied === "tutor" ? <Check size={15} /> : <Clipboard size={15} />}
              {copied === "tutor" ? "Copied tutor prompt" : "Copy tutor prompt"}
            </button>
            <button type="button" className="btn-secondary flex items-center gap-2" onClick={() => void copy("weekly")}>
              {copied === "weekly" ? <Check size={15} /> : <Clipboard size={15} />}
              {copied === "weekly" ? "Copied weekly prompt" : "Copy weekly review prompt"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
