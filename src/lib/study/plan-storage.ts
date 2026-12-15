import { supabase } from "@/lib/supabase-client";
import { parseStudyPlan, type StudyPlan } from "@/lib/study/plan";

export type StoredPlan = {
  courseId: string;
  plan: StudyPlan;
  revision: number;
};

const columns = "course_id, payload, revision";
const conflict =
  "This plan changed elsewhere. Reload your plans before trying again.";

function plans() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase.from("study_plans");
}

function fromRow(row: {
  course_id: string;
  payload: unknown;
  revision: number;
}): StoredPlan {
  return {
    courseId: row.course_id,
    plan: parseStudyPlan(row.payload),
    revision: row.revision,
  };
}

export async function loadPlans(userId: string): Promise<StoredPlan[]> {
  const { data, error } = await plans()
    .select(columns)
    .eq("user_id", userId)
    .order("created_at");
  if (error) throw new Error(error.message);
  return data.map(fromRow);
}

// Insert once or edit the exact version we loaded. Never silently upsert
// over a checklist another device may have changed.
export async function savePlan(
  userId: string,
  courseId: string,
  plan: StudyPlan,
  expectedRevision: number | null
): Promise<StoredPlan> {
  const payload = parseStudyPlan(plan);
  const key = { user_id: userId, course_id: courseId, plan_id: payload.id };
  const query =
    expectedRevision === null
      ? plans().insert({ ...key, payload })
      : plans()
          .update({ payload })
          .match({ ...key, revision: expectedRevision });
  const { data, error } = await query.select(columns).maybeSingle();
  if (error) throw new Error(error.code === "23505" ? conflict : error.message);
  if (!data) throw new Error(conflict);
  return fromRow(data);
}

export async function deletePlan(
  userId: string,
  entry: StoredPlan
): Promise<void> {
  const { data, error } = await plans()
    .delete()
    .match({
      user_id: userId,
      course_id: entry.courseId,
      plan_id: entry.plan.id,
      revision: entry.revision,
    })
    .select("revision")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(conflict);
}
