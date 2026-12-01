// The only MCAT module that talks to Supabase (spec §5.1). Reads map rows to
// domain objects; multi-table writes go through the RPCs (spec §14.2);
// single-table writes are plain statements. No React here.
import { rowToTask, type UniversalTaskRow } from "@/lib/lifeee-persistence";
import { supabase } from "@/lib/supabase-client";
import type { Task } from "@/lib/task-system";
import {
  getSeedMcatTopics,
  normalizeActiveMcatSession,
  type ActiveMcatSession,
  type CarsEntry,
  type McatErrorLog,
  type McatSession,
  type McatTopic,
} from "@/lib/mcat/foundation";
import { normalizeMcatPlanOccurrence, type McatPlanOccurrence, type McatPlanOccurrenceStatus } from "@/lib/mcat/plan";
import type { McatPlanInstance, McatSeedPayload, McatTopicProgressRow } from "@/lib/mcat/types";

type Row = Record<string, unknown>;

function client() {
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function toNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toNullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// ── Pure row → domain mappers (exported for unit tests) ─────────────────────

/** Topic merge contract (spec §6): code catalog + the user's stored progress. */
export function mergeTopicRows(rows: Partial<McatTopicProgressRow>[]): McatTopic[] {
  const byId = new Map(rows.map((row) => [row.topic_id, row]));
  return getSeedMcatTopics().map((seed) => {
    const row = byId.get(seed.id);
    if (!row) return seed;
    return {
      ...seed,
      status: (row.status as McatTopic["status"] | undefined) ?? seed.status,
      weakness: toNumber(row.weakness, seed.weakness),
      retestUrgency: toNumber(row.retest_urgency, seed.retestUrgency),
      questionsAttempted: toNumber(row.questions_attempted, seed.questionsAttempted),
      questionsCorrect: toNumber(row.questions_correct, seed.questionsCorrect),
      explanationConfidence: toNumber(row.explanation_confidence, seed.explanationConfidence),
      retestSuccess: toNumber(row.retest_success, seed.retestSuccess),
      flashcardsDue: toNumber(row.flashcards_due, seed.flashcardsDue),
      lastReviewed: row.last_reviewed ?? seed.lastReviewed,
      lastRetested: row.last_retested ?? seed.lastRetested,
      nextReviewDate: row.next_review_date ?? seed.nextReviewDate,
      intervalDays: toNumber(row.interval_days, seed.intervalDays),
      easeFactor: toNumber(row.ease_factor, seed.easeFactor),
      lastReviewedAt: row.last_reviewed_at ?? seed.lastReviewedAt,
    };
  });
}

export function mapSessionRow(r: Row): McatSession {
  return {
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    minutes: toNumber(r.minutes, 0),
    questionsAttempted: toNumber(r.questions_attempted, 0),
    questionsCorrect: toNumber(r.questions_correct, 0),
    confidenceBefore: toNullableNumber(r.confidence_before),
    confidenceAfter: toNullableNumber(r.confidence_after),
    mistakeTypes: (Array.isArray(r.mistake_types) ? r.mistake_types : []) as McatSession["mistakeTypes"],
    notes: typeof r.notes === "string" ? r.notes : "",
    flashcardsMade: toNumber(r.flashcards_made, 0),
    occurrenceId: toNullableText(r.occurrence_id),
  };
}

export function mapErrorRow(r: Row): McatErrorLog {
  return {
    id: String(r.id),
    date: String(r.date),
    topicId: String(r.topic_id),
    type: r.type as McatErrorLog["type"],
    note: typeof r.note === "string" ? r.note : "",
    resolved: r.resolved === true,
    createdAt: toNullableText(r.created_at),
  };
}

export function mapCarsRow(r: Row): CarsEntry {
  return {
    id: String(r.id),
    date: String(r.date),
    passages: toNumber(r.passages, 0),
    questionsAttempted: toNumber(r.questions_attempted, 0),
    questionsCorrect: toNumber(r.questions_correct, 0),
    errorTypes: (Array.isArray(r.error_types) ? r.error_types : []) as CarsEntry["errorTypes"],
    minutes: toNumber(r.minutes, 0),
  };
}

export function mapOccurrenceRow(r: Row): McatPlanOccurrence {
  return normalizeMcatPlanOccurrence({
    id: String(r.id),
    user_id: toNullableText(r.user_id) ?? undefined,
    plan_instance_id: toNullableText(r.plan_instance_id),
    template_key: String(r.template_key),
    template_day_index: toNumber(r.template_day_index, 0),
    template_week_index: toNumber(r.template_week_index, 0),
    planned_date: String(r.planned_date),
    learning_type: String(r.learning_type ?? ""),
    topic: toNullableText(r.topic),
    title: String(r.title ?? ""),
    description: toNullableText(r.description),
    estimated_minutes: toNumber(r.estimated_minutes, 0),
    status: r.status as McatPlanOccurrenceStatus,
    started_at: toNullableText(r.started_at),
    completed_at: toNullableText(r.completed_at),
    skipped_at: toNullableText(r.skipped_at),
    skipped_reason: toNullableText(r.skipped_reason),
    moved_from_date: toNullableText(r.moved_from_date),
    logging_dismissed_at: toNullableText(r.logging_dismissed_at),
    linked_task_id: toNullableText(r.linked_task_id),
    generated_from:
      r.generated_from && typeof r.generated_from === "object" ? (r.generated_from as Record<string, unknown>) : {},
    created_at: toNullableText(r.created_at) ?? undefined,
    updated_at: toNullableText(r.updated_at) ?? undefined,
  });
}

// ── Reads ───────────────────────────────────────────────────────────────────

export async function fetchMcatTopics(userId: string): Promise<McatTopic[]> {
  const { data, error } = await client().from("mcat_topics").select("*").eq("user_id", userId);
  fail(error);
  return mergeTopicRows((data ?? []) as Partial<McatTopicProgressRow>[]);
}

export async function fetchMcatSessions(userId: string): Promise<McatSession[]> {
  const { data, error } = await client()
    .from("mcat_sessions").select("*").eq("user_id", userId)
    .order("date", { ascending: false }).order("created_at", { ascending: false });
  fail(error);
  return ((data ?? []) as Row[]).map(mapSessionRow);
}

export async function fetchMcatErrors(userId: string): Promise<McatErrorLog[]> {
  const { data, error } = await client()
    .from("mcat_errors").select("*").eq("user_id", userId)
    .order("date", { ascending: false }).order("created_at", { ascending: false });
  fail(error);
  return ((data ?? []) as Row[]).map(mapErrorRow);
}

export async function fetchMcatCarsEntries(userId: string): Promise<CarsEntry[]> {
  const { data, error } = await client()
    .from("mcat_cars_entries").select("*").eq("user_id", userId)
    .order("date", { ascending: false }).order("created_at", { ascending: false });
  fail(error);
  return ((data ?? []) as Row[]).map(mapCarsRow);
}

export async function fetchMcatFoundationMeta(
  userId: string,
): Promise<{ activeSession: ActiveMcatSession | null; stage: string }> {
  const { data, error } = await client()
    .from("mcat_foundation_states").select("active_session,stage")
    .eq("user_id", userId).maybeSingle();
  fail(error);
  const row = (data ?? null) as Row | null;
  return {
    activeSession: normalizeActiveMcatSession(row?.active_session ?? null),
    stage: typeof row?.stage === "string" ? row.stage : "Foundation Builder",
  };
}

export async function fetchActiveMcatPlanInstance(
  userId: string,
  templateKey: string,
): Promise<McatPlanInstance | null> {
  const { data, error } = await client()
    .from("mcat_plan_instances").select("*")
    .eq("user_id", userId).eq("template_key", templateKey).eq("status", "active")
    .maybeSingle();
  fail(error);
  return (data as McatPlanInstance | null) ?? null;
}

export async function fetchMcatPlanOccurrences(userId: string, planInstanceId: string): Promise<McatPlanOccurrence[]> {
  const { data, error } = await client()
    .from("mcat_plan_occurrences").select("*")
    .eq("user_id", userId).eq("plan_instance_id", planInstanceId)
    .order("template_day_index", { ascending: true });
  fail(error);
  return ((data ?? []) as Row[]).map(mapOccurrenceRow);
}

/** MCAT tasks, found by the durable occurrence link rather than by source. */
export async function fetchMcatTasks(userId: string): Promise<Task[]> {
  const { data, error } = await client()
    .from("universal_tasks").select("*")
    .eq("user_id", userId).not("mcat_occurrence_id", "is", null);
  fail(error);
  return ((data ?? []) as UniversalTaskRow[]).map(rowToTask);
}

// ── RPC callers (atomic multi-table writes, spec §14.2) ─────────────────────

export type McatSeedResult = { plan_instance_id: string; seed_start_date: string; occurrence_count: number };

export type McatSessionPayload = {
  occurrence_id: string | null;
  date: string;
  topic_id: string;
  minutes: number;
  questions_attempted: number;
  questions_correct: number;
  confidence_before: number | null;
  confidence_after: number | null;
  mistake_types: string[];
  notes: string;
  flashcards_made: number;
};

export type McatErrorPayload = { date: string; topic_id: string; type: string; note: string };

async function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  fail(error);
  return data as T;
}

function seedArgs(payload: McatSeedPayload) {
  return {
    p_template_key: payload.templateKey,
    p_phase_name: payload.phaseName,
    p_seed_start_date: payload.seedStartDate,
    p_seed_end_date: payload.seedEndDate,
    p_total_planned_minutes: payload.totalPlannedMinutes,
    p_occurrences: payload.occurrences,
  };
}

export function rpcSeedPhase0(payload: McatSeedPayload): Promise<McatSeedResult> {
  return callRpc("mcat_seed_phase0", seedArgs(payload));
}

export function rpcRestartPlan(payload: McatSeedPayload): Promise<McatSeedResult> {
  return callRpc("mcat_restart_plan", seedArgs(payload));
}

export function rpcStartOccurrence(
  occurrenceId: string,
  task: Record<string, unknown>,
): Promise<{ occurrence_id: string; task_id: string }> {
  return callRpc("mcat_start_occurrence", { p_occurrence_id: occurrenceId, p_task: task });
}

export function rpcMarkDone(
  occurrenceId: string,
  completedAt: string | null = null,
): Promise<{ occurrence_id: string; task_id: string | null }> {
  return callRpc("mcat_mark_done", { p_occurrence_id: occurrenceId, p_completed_at: completedAt });
}

export function rpcLogSession(session: McatSessionPayload, topic: McatTopicProgressRow): Promise<{ session_id: string }> {
  return callRpc("mcat_log_session", { p_session: session, p_topic: topic });
}

export function rpcLogError(error: McatErrorPayload, topic: McatTopicProgressRow): Promise<{ error_id: string }> {
  return callRpc("mcat_log_error", { p_error: error, p_topic: topic });
}

export async function rpcSkipOccurrence(occurrenceId: string, reason: string): Promise<void> {
  await callRpc("mcat_skip_occurrence", { p_occurrence_id: occurrenceId, p_reason: reason });
}

/** dueAt is the new date's local midnight (see localMidnightIso), spec §15.3. */
export async function rpcMoveOccurrence(occurrenceId: string, newDate: string, dueAt: string | null): Promise<void> {
  await callRpc("mcat_move_occurrence", { p_occurrence_id: occurrenceId, p_new_date: newDate, p_due_at: dueAt });
}

// ── Single-table writes (already atomic, spec §14.2) ────────────────────────

export async function setMcatErrorResolved(userId: string, errorId: string, resolved: boolean): Promise<void> {
  const { error } = await client().from("mcat_errors").update({ resolved }).eq("id", errorId).eq("user_id", userId);
  fail(error);
}

export async function insertMcatCarsEntry(input: {
  userId: string;
  date: string;
  passages: number;
  questionsAttempted: number;
  questionsCorrect: number;
  errorTypes: string[];
  minutes: number;
}): Promise<void> {
  const { error } = await client().from("mcat_cars_entries").insert({
    user_id: input.userId,
    date: input.date,
    passages: input.passages,
    questions_attempted: input.questionsAttempted,
    questions_correct: input.questionsCorrect,
    error_types: input.errorTypes,
    minutes: input.minutes,
  });
  fail(error);
}

/** "Update topic progress" (spec §14.1): SRS reviews and manual edits. */
export async function upsertMcatTopicProgress(userId: string, row: McatTopicProgressRow): Promise<void> {
  const { error } = await client()
    .from("mcat_topics")
    .upsert({ ...row, user_id: userId }, { onConflict: "user_id,topic_id" });
  fail(error);
}

async function deleteOwnRow(table: string, userId: string, id: string): Promise<void> {
  const { error } = await client().from(table).delete().eq("id", id).eq("user_id", userId);
  fail(error);
}

/** Deleting a plan-linked session returns its day to "Needs logging". */
export function deleteMcatSession(userId: string, sessionId: string): Promise<void> {
  return deleteOwnRow("mcat_sessions", userId, sessionId);
}

export function deleteMcatCarsEntry(userId: string, entryId: string): Promise<void> {
  return deleteOwnRow("mcat_cars_entries", userId, entryId);
}

export function deleteMcatError(userId: string, errorId: string): Promise<void> {
  return deleteOwnRow("mcat_errors", userId, errorId);
}

/** Clear a completed day that has nothing to log (spec §15.3). */
export async function dismissMcatOccurrenceLogging(userId: string, occurrenceId: string): Promise<void> {
  const { error } = await client()
    .from("mcat_plan_occurrences")
    .update({ logging_dismissed_at: new Date().toISOString() })
    .eq("id", occurrenceId).eq("user_id", userId).eq("status", "completed");
  fail(error);
}

/**
 * Running-timer durable store (spec §3 decision 6). Written on start, pause,
 * resume, stop and cancel; the localStorage mirror is the hook's concern.
 */
export async function saveMcatActiveSession(userId: string, session: ActiveMcatSession | null): Promise<void> {
  const { error } = await client()
    .from("mcat_foundation_states")
    .upsert({ user_id: userId, active_session: session }, { onConflict: "user_id" });
  fail(error);
}

/**
 * Saves `next` only while the saved timer is still `running`, in the same
 * running stretch (timer.ts isSameRunningStretch), so a change worked out
 * from this device's copy without the person acting, such as the pause at a
 * day's finish, never overwrites a timer changed on another device
 * meanwhile. Resolves true if it saved.
 */
export async function saveMcatActiveSessionIfStillRunning(
  userId: string,
  running: ActiveMcatSession,
  next: ActiveMcatSession,
): Promise<boolean> {
  if (!running.isRunning || running.lastResumedAt === null) return false;
  const update = client()
    .from("mcat_foundation_states")
    .update({ active_session: next })
    .eq("user_id", userId)
    .eq("active_session->>isRunning", "true")
    .eq("active_session->>startedAt", String(running.startedAt))
    .eq("active_session->>lastResumedAt", String(running.lastResumedAt))
    .eq("active_session->>topicId", running.topicId);
  const sameDay = running.occurrenceId
    ? update.eq("active_session->>occurrenceId", running.occurrenceId)
    : update.is("active_session->>occurrenceId", null);
  const { data, error } = await sameDay.select("user_id");
  fail(error);
  return (data ?? []).length > 0;
}
