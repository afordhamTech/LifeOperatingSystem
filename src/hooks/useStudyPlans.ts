import { useCallback, useEffect, useRef, useState } from "react";
import {
  changeLocalPlan,
  localPlans,
  LOCAL_PLANS,
} from "@/lib/study/plan-library";
import {
  deletePlan,
  loadPlans,
  savePlan,
  type StoredPlan,
} from "@/lib/study/plan-storage";
import { hasSupabaseConfig } from "@/lib/supabase-client";
import { parseStudyPlan, type StudyPlan } from "@/lib/study/plan";

function explain(error: unknown) {
  return error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
    ? error.message
    : "Could not access study plans. Your last save is unchanged.";
}

export function useStudyPlans(
  userId: string | null,
  authLoading: boolean,
  device = false
) {
  const local = device || !hasSupabaseConfig;
  const owner = authLoading ? null : local ? "local" : userId;
  const [data, setData] = useState<{
    owner: string;
    plans: StoredPlan[];
  } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const lock = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    if (!owner || lock.current === owner) return;
    const id = ++request.current;
    try {
      const plans = local
        ? localPlans(window.localStorage)
        : await loadPlans(owner);
      if (request.current === id) {
        setData({ owner, plans });
        setError("");
      }
    } catch (e) {
      if (request.current === id) setError(explain(e));
    }
  }, [owner, local]);
  const invalidate = useCallback(() => {
    request.current += 1;
  }, []);
  useEffect(() => {
    setData(null);
    setError("");
    void refresh();
    function sync(e: StorageEvent) {
      if (local && e.key === LOCAL_PLANS) void refresh();
    }
    window.addEventListener("storage", sync);
    window.addEventListener("focus", refresh);
    return () => {
      invalidate();
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, local, invalidate]);

  const plans = owner && data?.owner === owner ? data.plans : null;
  async function change(
    courseId: string,
    input: StudyPlan,
    expected: number | null,
    remove = false
  ) {
    if (!owner || !plans || lock.current === owner) return false;
    const id = ++request.current;
    setSaving(true);
    lock.current = owner;
    setError("");
    try {
      const plan = parseStudyPlan(input);
      let updated: StoredPlan[];
      if (local)
        updated = changeLocalPlan(
          window.localStorage,
          courseId,
          plan,
          expected,
          remove
        );
      else {
        const remaining = plans.filter(
          row => row.courseId !== courseId || row.plan.id !== plan.id
        );
        if (remove) {
          if (expected === null) throw new Error("Select a saved plan.");
          await deletePlan(owner, { courseId, plan, revision: expected });
          updated = remaining;
        } else
          updated = [
            ...remaining,
            await savePlan(owner, courseId, plan, expected),
          ];
      }
      if (id !== request.current) return false;
      setData({ owner, plans: updated });
      return true;
    } catch (e) {
      if (id === request.current) setError(explain(e));
      return false;
    } finally {
      if (lock.current === owner) {
        lock.current = null;
        setSaving(false);
      }
    }
  }
  return {
    plans,
    local,
    refresh,
    change,
    error,
    saving,
    signedOut: !authLoading && !owner,
  };
}
export type PlanLibrary = ReturnType<typeof useStudyPlans>;
