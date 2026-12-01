import { useMemo, useState } from "react";
import { ChevronDown, Filter, Search } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  MCAT_PRIORITY_LABELS,
  MCAT_TOPIC_STATUSES,
  type McatPriorityLabel,
  type McatTopic,
  type McatTopicScores,
  type McatTopicStatus,
} from "@/lib/mcat/foundation";
import { formatAccuracy, priorityClass, statusBadge } from "@/lib/mcat/ui-format";
import { cn } from "@/lib/utils";

const SORT_OPTIONS = [
  { value: "decision", label: "Study decision" },
  { value: "weakness", label: "Weakness" },
  { value: "alpha", label: "A → Z" },
] as const;
type SortKey = (typeof SORT_OPTIONS)[number]["value"];

/** The topic catalog with the user's progress (ported from the legacy page). */
export function TopicsTab({
  topics,
  scoredTopics,
  onSelectTopic,
  onSetStatus,
}: {
  topics: McatTopic[];
  scoredTopics: McatTopicScores[];
  onSelectTopic: (topicId: string) => void;
  onSetStatus: (topicId: string, status: McatTopicStatus) => void;
}) {
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<McatPriorityLabel | "all">("all");
  const [statusFilter, setStatusFilter] = useState<McatTopicStatus | "all">("all");
  const [sortKey, setSortKey] = useState<SortKey>("decision");
  const [openUnits, setOpenUnits] = useState<Record<string, boolean>>({});

  const decisionByTopicId = useMemo(() => new Map(scoredTopics.map((s) => [s.topic.id, s.studyDecision])), [scoredTopics]);

  const filtered = useMemo(() => {
    const lower = search.trim().toLowerCase();
    return topics.filter((topic) => {
      if (lower && !topic.title.toLowerCase().includes(lower) && !topic.unit.toLowerCase().includes(lower)) return false;
      if (priorityFilter !== "all" && topic.priorityLabel !== priorityFilter) return false;
      if (statusFilter !== "all" && topic.status !== statusFilter) return false;
      return true;
    });
  }, [topics, search, priorityFilter, statusFilter]);

  const grouped = useMemo(() => {
    const groups = new Map<string, McatTopic[]>();
    for (const topic of filtered) groups.set(topic.unit, [...(groups.get(topic.unit) ?? []), topic]);
    for (const [unit, list] of groups) {
      groups.set(
        unit,
        [...list].sort((a, b) => {
          if (sortKey === "weakness") return b.weakness - a.weakness;
          if (sortKey === "alpha") return a.title.localeCompare(b.title);
          return (decisionByTopicId.get(b.id) ?? 0) - (decisionByTopicId.get(a.id) ?? 0);
        }),
      );
    }
    return [...groups.entries()];
  }, [filtered, sortKey, decisionByTopicId]);

  const filtersActive = search !== "" || priorityFilter !== "all" || statusFilter !== "all";

  return (
    <>
      <div className="card-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search topics or units"
              aria-label="Search topics or units"
              className="input-dark pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="input-dark w-[180px]" aria-label="Priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as McatPriorityLabel | "all")}>
            <option value="all">All priorities</option>
            {MCAT_PRIORITY_LABELS.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
          <select className="input-dark w-[160px]" aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as McatTopicStatus | "all")}>
            <option value="all">All statuses</option>
            {MCAT_TOPIC_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
          <select className="input-dark w-[170px]" aria-label="Sort" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Sort: {opt.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={() => setOpenUnits(Object.fromEntries(grouped.map(([unit]) => [unit, true])))}>
            Expand all
          </button>
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={() => setOpenUnits({})}>
            Collapse
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Filter size={12} />
          <span>
            {filtered.length} topic{filtered.length === 1 ? "" : "s"} shown
          </span>
          {filtersActive ? (
            <button
              type="button"
              className="underline underline-offset-2 hover:text-foreground"
              onClick={() => {
                setSearch("");
                setPriorityFilter("all");
                setStatusFilter("all");
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        {grouped.map(([unit, unitTopics]) => {
          const isOpen = openUnits[unit] ?? false;
          const studyNowCount = unitTopics.filter((t) => t.priorityLabel === "Study Now").length;
          const delayedCount = unitTopics.filter((t) => t.priorityLabel === "Delay Until Coursework").length;
          return (
            <Collapsible key={unit} open={isOpen} onOpenChange={() => setOpenUnits((c) => ({ ...c, [unit]: !c[unit] }))}>
              <div className="card-surface overflow-hidden">
                <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/40">
                  <div className="flex min-w-0 items-center gap-3">
                    <ChevronDown size={14} className={cn("text-muted-foreground transition-transform", isOpen ? "rotate-0" : "-rotate-90")} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">{unit}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                        <span>{unitTopics.length} topics</span>
                        {studyNowCount > 0 ? <span>· {studyNowCount} study now</span> : null}
                        {delayedCount > 0 ? <span>· {delayedCount} delayed</span> : null}
                      </div>
                    </div>
                  </div>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="border-t border-border bg-muted/20 p-2">
                    {unitTopics.map((topic) => (
                      <div
                        key={topic.id}
                        className="grid grid-cols-1 gap-2 rounded-lg p-2 text-sm transition-colors hover:bg-card md:grid-cols-[1fr_180px_140px_36px] md:items-center"
                      >
                        <button type="button" className="min-w-0 text-left" onClick={() => onSelectTopic(topic.id)}>
                          <div className="truncate font-medium text-foreground">{topic.title}</div>
                          <div className="mt-0.5 flex flex-wrap gap-1.5">
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", priorityClass(topic.priorityLabel))}>{topic.priorityLabel}</span>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", statusBadge(topic.status))}>{topic.status}</span>
                          </div>
                        </button>
                        <select
                          className="input-dark text-xs"
                          aria-label={`Status for ${topic.title}`}
                          value={topic.status}
                          onChange={(event) => onSetStatus(topic.id, event.target.value as McatTopicStatus)}
                        >
                          {MCAT_TOPIC_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                        <div className="font-mono-data text-xs text-muted-foreground">
                          {topic.questionsAttempted > 0
                            ? `${formatAccuracy(topic.questionsCorrect, topic.questionsAttempted)} · ${topic.questionsAttempted}Q`
                            : "no data"}
                        </div>
                        <div className="text-right">
                          <span className="font-mono-data text-xs text-primary" title="Study decision score">
                            {(decisionByTopicId.get(topic.id) ?? 0).toFixed(1)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>
          );
        })}
        {filtered.length === 0 ? <div className="empty-state">No topics match your filters.</div> : null}
      </div>
    </>
  );
}
