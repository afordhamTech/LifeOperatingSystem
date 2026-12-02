import { supabase } from "@/lib/supabase-client";
import { createLifeeeId } from "@/lib/lifeee-persistence";
import type {
  StudyCourseRow,
  StudyDocRow,
  StudySourceRow,
  UnassistedAttemptRow,
} from "@/lib/study-pipeline";
import type {
  StudyExamRow,
  StudySessionRow,
  StudyTopicEventRow,
  StudyTopicRow,
} from "@/lib/study-tracking";

type Payload<T> = Omit<Partial<T>, "user_id" | "created_at" | "updated_at">;

export type StudyCoursePayload = Payload<StudyCourseRow> & {
  course_name: string;
};
export type StudySourcePayload = Payload<StudySourceRow> &
  Pick<StudySourceRow, "course_id" | "stage" | "kind" | "title">;
export type StudyDocPayload = Payload<StudyDocRow> &
  Pick<StudyDocRow, "course_id" | "title" | "body">;
export type UnassistedAttemptPayload = Payload<UnassistedAttemptRow> &
  Pick<
    UnassistedAttemptRow,
    | "course_id"
    | "attempted_on"
    | "items_attempted"
    | "items_correct"
    | "no_ai_confirmed"
  >;

type StudyTable =
  | "study_courses"
  | "study_sources"
  | "study_docs"
  | "study_unassisted_attempts"
  | "study_exams"
  | "study_sessions"
  | "study_topics"
  | "study_topic_events";

function requireSupabase() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
}

async function upsertRow<T>(
  table: StudyTable,
  userId: string,
  payload: { id?: string }
) {
  const { data, error } = await requireSupabase()
    .from(table)
    .upsert(
      { ...payload, id: payload.id ?? createLifeeeId(), user_id: userId },
      { onConflict: "id" }
    )
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data as T | null;
}

async function deleteRow(table: StudyTable, userId: string, id: string) {
  const { error } = await requireSupabase()
    .from(table)
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw error;
}

export type StudyPipelineData = {
  courses: StudyCourseRow[];
  sources: StudySourceRow[];
  docs: StudyDocRow[];
  attempts: UnassistedAttemptRow[];
  exams: StudyExamRow[];
  sessions: StudySessionRow[];
  topics: StudyTopicRow[];
  topicEvents: StudyTopicEventRow[];
};

export async function fetchStudyPipeline(
  userId: string
): Promise<StudyPipelineData> {
  const client = requireSupabase();
  const [
    courses,
    sources,
    docs,
    attempts,
    exams,
    sessions,
    topics,
    topicEvents,
  ] = await Promise.all([
    client
      .from("study_courses")
      .select("*")
      .eq("user_id", userId)
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
    client
      .from("study_sources")
      .select("*")
      .eq("user_id", userId)
      .order("source_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }),
    client
      .from("study_docs")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
    client
      .from("study_unassisted_attempts")
      .select("*")
      .eq("user_id", userId)
      .order("attempted_on", { ascending: false }),
    client
      .from("study_exams")
      .select("*")
      .eq("user_id", userId)
      .order("exam_date", { ascending: true, nullsFirst: false }),
    client
      .from("study_sessions")
      .select("*")
      .eq("user_id", userId)
      .order("session_date", { ascending: false }),
    client
      .from("study_topics")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    client
      .from("study_topic_events")
      .select("*")
      .eq("user_id", userId)
      .order("happened_on", { ascending: false }),
  ]);

  for (const result of [
    courses,
    sources,
    docs,
    attempts,
    exams,
    sessions,
    topics,
    topicEvents,
  ]) {
    if (result.error) throw result.error;
  }

  return {
    courses: (courses.data ?? []) as StudyCourseRow[],
    sources: (sources.data ?? []) as StudySourceRow[],
    docs: ((docs.data ?? []) as StudyDocRow[]).map(doc => ({
      ...doc,
      source_ids: Array.isArray(doc.source_ids) ? doc.source_ids : [],
    })),
    attempts: (attempts.data ?? []) as UnassistedAttemptRow[],
    exams: (exams.data ?? []) as StudyExamRow[],
    sessions: ((sessions.data ?? []) as StudySessionRow[]).map(row => ({
      ...row,
      error_types: Array.isArray(row.error_types) ? row.error_types : [],
    })),
    topics: (topics.data ?? []) as StudyTopicRow[],
    topicEvents: (topicEvents.data ?? []) as StudyTopicEventRow[],
  };
}

export const upsertStudyCourse = (
  userId: string,
  payload: StudyCoursePayload
) => upsertRow<StudyCourseRow>("study_courses", userId, payload);
export const deleteStudyCourse = (userId: string, id: string) =>
  deleteRow("study_courses", userId, id);

export const upsertStudySource = (
  userId: string,
  payload: StudySourcePayload
) => upsertRow<StudySourceRow>("study_sources", userId, payload);
export const deleteStudySource = (userId: string, id: string) =>
  deleteRow("study_sources", userId, id);

export const upsertStudyDoc = (userId: string, payload: StudyDocPayload) =>
  upsertRow<StudyDocRow>("study_docs", userId, payload);
export const deleteStudyDoc = (userId: string, id: string) =>
  deleteRow("study_docs", userId, id);

export const upsertUnassistedAttempt = (
  userId: string,
  payload: UnassistedAttemptPayload
) =>
  upsertRow<UnassistedAttemptRow>("study_unassisted_attempts", userId, payload);
export const deleteUnassistedAttempt = (userId: string, id: string) =>
  deleteRow("study_unassisted_attempts", userId, id);

export type StudyExamPayload = Payload<StudyExamRow> &
  Pick<StudyExamRow, "course_id" | "title">;
export type StudySessionPayload = Payload<StudySessionRow> &
  Pick<StudySessionRow, "course_id" | "mode" | "session_date">;
export type StudyTopicPayload = Payload<StudyTopicRow> &
  Pick<StudyTopicRow, "course_id" | "name">;
export type StudyTopicEventPayload = Payload<StudyTopicEventRow> &
  Pick<StudyTopicEventRow, "topic_id" | "to_level" | "happened_on">;

export const upsertStudyExam = (userId: string, payload: StudyExamPayload) =>
  upsertRow<StudyExamRow>("study_exams", userId, payload);
export const deleteStudyExam = (userId: string, id: string) =>
  deleteRow("study_exams", userId, id);

export const upsertStudySession = (
  userId: string,
  payload: StudySessionPayload
) => upsertRow<StudySessionRow>("study_sessions", userId, payload);
export const deleteStudySession = (userId: string, id: string) =>
  deleteRow("study_sessions", userId, id);

export const upsertStudyTopic = (userId: string, payload: StudyTopicPayload) =>
  upsertRow<StudyTopicRow>("study_topics", userId, payload);
export const deleteStudyTopic = (userId: string, id: string) =>
  deleteRow("study_topics", userId, id);

export const insertStudyTopicEvent = (
  userId: string,
  payload: StudyTopicEventPayload
) => upsertRow<StudyTopicEventRow>("study_topic_events", userId, payload);
