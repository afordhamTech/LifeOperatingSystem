// Shared MCAT Study Control Center types (spec §8, §15.7). Types only.
import type { CarsEntry, McatErrorLog, McatSession, McatTopic, McatTopicStatus } from "@/lib/mcat/foundation";
import type { McatPickUp } from "@/lib/mcat/pick-up";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import type { Task } from "@/lib/task-system";

export type McatPlanInstance = {
  id: string;
  user_id: string;
  template_key: string;
  phase_name: string;
  seed_start_date: string;
  seed_end_date: string;
  total_planned_minutes: number;
  status: string;
  created_at: string;
  updated_at: string;
};

/** Data status of the control center query (spec §14.7). */
export type McatControlCenterStatus = "unauthenticated" | "loading" | "ready" | "partial" | "stale" | "error";

export type McatPlanState = {
  seeded: boolean;
  status: "not_started" | "partial" | "active" | "complete";
  dayIndex: number | null;
  weekIndex: number | null;
  totalDays: number;
  daysCompleted: number;
  daysSkipped: number;
  daysRemaining: number;
  daysBehind: number;
  /** Far enough behind (spec §15.1) that restarting the plan should be offered. */
  isStale: boolean;
  currentWeekTargetMinutes: number | null;
  seedStartDate: string | null;
  seedEndDate: string | null;
  statusLabel: string;
  explanation: string;
};

export type McatTodayCommandState =
  | "unseeded"
  | "ready"
  | "overdue"
  | "in_progress"
  | "completed_needs_logging"
  | "plan_complete";

export type McatTodayCommand = {
  label: string;
  description: string;
  primaryAction: string;
  estimatedMinutes: number | null;
  topic: string | null;
  learningType: string | null;
  dayLabel: string | null;
  state: McatTodayCommandState;
  /** Why this is the next thing to do. */
  why: string;
  /** What "done" looks like for this block. */
  successCondition: string;
  /** One-line nudge shown above the command. */
  guidance: string;
};

export type McatWeeklyProgress = {
  weekIndex: number | null;
  daysScheduled: number;
  daysCompleted: number;
  daysSkipped: number;
  minutesDone: number;
  minutesTarget: number;
  adherencePct: number;
  accuracyThisWeek: number;
  sessionsThisWeek: number;
  questionsThisWeek: number;
};

export type McatTodaySlice = {
  occurrence: McatPlanOccurrence | null;
  committedTask: Task | null;
  command: McatTodayCommand;
  hasActiveSession: boolean;
  hasLoggedToday: boolean;
};

export type McatMetrics = {
  foundationProgressPct: number;
  overallAccuracy: number;
  streak: number;
  flashcardsDue: number;
  totalMinutes: number;
};

/** The one read model both the page and the AI export render (spec §8). */
export type McatControlCenterSnapshot = {
  /** The local calendar date (YYYY-MM-DD) the snapshot was computed for. */
  asOfDate: string;
  planState: McatPlanState;
  today: McatTodaySlice;
  weeklyProgress: McatWeeklyProgress;
  overdue: McatPlanOccurrence[];
  /** "Pick up from today", offered while unstarted plan days are dated before today. */
  pickUp: McatPickUp | null;
  /** Days finished in the last week and not logged yet; older ones aren't asked about. */
  needsLogging: McatPlanOccurrence[];
  metrics: McatMetrics;
  weakTopics: McatTopic[];
  recentErrors: McatErrorLog[];
  // Full collections, so components never reach past the snapshot.
  topics: McatTopic[];
  sessions: McatSession[];
  errors: McatErrorLog[];
  carsEntries: CarsEntry[];
  occurrences: McatPlanOccurrence[];
};

/** Everything the loader fetched, passed to getMcatControlCenterSnapshot. */
export type McatSnapshotInput = {
  today: string;
  topics: McatTopic[];
  sessions: McatSession[];
  errors: McatErrorLog[];
  carsEntries: CarsEntry[];
  planInstance: McatPlanInstance | null;
  occurrences: McatPlanOccurrence[];
  tasks: Task[];
  hasActiveSession: boolean;
};

/** The 14 mutable topic fields as stored in mcat_topics (spec §6). */
export type McatTopicProgressRow = {
  topic_id: string;
  status: McatTopicStatus;
  weakness: number;
  retest_urgency: number;
  questions_attempted: number;
  questions_correct: number;
  explanation_confidence: number;
  retest_success: number;
  flashcards_due: number;
  last_reviewed: string | null;
  last_retested: string | null;
  next_review_date: string | null;
  interval_days: number;
  ease_factor: number;
  last_reviewed_at: string | null;
};

/** What seeding (or restarting) sends to mcat_seed_phase0 / mcat_restart_plan. */
export type McatSeedPayload = {
  templateKey: string;
  phaseName: string;
  seedStartDate: string;
  seedEndDate: string;
  totalPlannedMinutes: number;
  occurrences: Record<string, unknown>[];
};
