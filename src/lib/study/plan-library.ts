import { parseStudyPlan, type StudyPlan, type StudyStep } from "./plan";
import type { StoredPlan } from "./plan-storage";
import { studyModeLabel } from "@/lib/study-tracking";

export const LOCAL_PLANS = "lifeee.study-plans.v1";

export function localPlans(
  storage: Pick<Storage, "getItem" | "setItem">
): StoredPlan[] {
  const raw: unknown = JSON.parse(storage.getItem(LOCAL_PLANS) ?? "[]");
  if (!Array.isArray(raw)) throw new Error("Unable to read local study plans.");
  return raw.map(row => {
    if (
      !row ||
      typeof row.courseId !== "string" ||
      !Number.isSafeInteger(row.revision)
    ) {
      throw new Error(
        "Invalid local plan record. Nothing has been overwritten."
      );
    }
    return {
      courseId: row.courseId,
      revision: row.revision,
      plan: parseStudyPlan(row.plan),
    };
  });
}

// Device plans stay separate from account data.
export function changeLocalPlan(
  storage: Pick<Storage, "getItem" | "setItem">,
  courseId: string,
  plan: StudyPlan,
  expected: number | null,
  remove = false
) {
  const rows = localPlans(storage);
  const index = rows.findIndex(
    p => p.courseId === courseId && p.plan.id === plan.id
  );
  const found = rows[index];
  if ((found?.revision ?? null) !== expected || (remove && !found))
    throw new Error(
      "The schedule changed in another window. Reload before editing."
    );
  if (remove) rows.splice(index, 1);
  else {
    const next = {
      courseId,
      plan: parseStudyPlan(plan),
      revision: Math.max(Date.now(), (expected ?? 0) + 1),
    };
    if (found) rows[index] = next;
    else rows.push(next);
  }
  storage.setItem(LOCAL_PLANS, JSON.stringify(rows));
  return rows;
}

export function sameCourse(a: string, b: string) {
  return (
    a.trim().replace(/\s+/g, " ").toLowerCase() ===
    b.trim().replace(/\s+/g, " ").toLowerCase()
  );
}

export function studyAgenda(
  plans: StoredPlan[],
  date: string,
  view: "day" | "next"
) {
  return plans
    .flatMap(entry => {
      const pending = entry.plan.steps.filter(s => !s.completedOn);
      const selected =
        view === "day"
          ? pending.filter(s => s.date === date)
          : pending.slice(0, 1);
      return selected.map(step => ({ entry, step }));
    })
    .sort((a, b) => a.step.date.localeCompare(b.step.date));
}

export function studyLink({ courseId, plan }: StoredPlan, step: StudyStep) {
  return (
    "/academics/study-tools?" +
    new URLSearchParams({
      studyCourse: courseId,
      plan: plan.id,
      step: step.id,
    }).toString()
  );
}

export function formatPlanDay(iso: string) {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function sessionBrief(plan: StudyPlan, step: StudyStep) {
  return [
    plan.course + " · " + plan.title,
    step.title + " (" + step.minutes + " min)",
    "Activity — " + step.action,
    step.reference && "Materials — " + step.reference,
    step.mode === "independent"
      ? "Work on paper without AI. Check only after finishing. Record the result separately under Without AI."
      : "Mode — " +
        studyModeLabel(step.mode) +
        ". Use the referenced course material. If it is unavailable, ask me for the relevant page. Start with one instructor problem when available and wait for my attempt before sharing an answer. Record hints separately from independent work.",
  ]
    .filter(Boolean)
    .join("\n");
}

// An exported schedule can be shared or reused without copying personal outcomes.
export function portablePlan(plan: StudyPlan): StudyPlan {
  return {
    ...plan,
    steps: plan.steps.map(s => {
      const step = { ...s };
      delete step.completedOn;
      return step;
    }),
  };
}

// Only allow skill labels and numeric page references out of a private packet.
// Do not pass the source inventory, question fields or text of the first task
// through the planner or copy them into progress records.
export function packetOutline(raw: unknown, course: string) {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("schema" in raw) ||
    raw.schema !== "exam-prep/1"
  )
    return null;
  if (
    !("course" in raw) ||
    typeof raw.course !== "string" ||
    !sameCourse(raw.course.replace(/[-_]/g, " "), course.replace(/[-_]/g, " "))
  ) {
    throw new Error(
      "This prep file belongs to a different course. Choose its matching course first."
    );
  }
  if (
    !("state" in raw) ||
    (raw.state !== "ready" && raw.state !== "partial") ||
    !("coverage" in raw) ||
    !Array.isArray(raw.coverage)
  ) {
    throw new Error("This prep file has no usable study outline yet.");
  }
  const topics = new Map<string, string>();
  for (const item of raw.coverage) {
    if (item?.status !== "covered" || typeof item.action !== "string") continue;
    const label = item.action.trim();
    if (!label || label.length > 160 || /[\r\n\0]/.test(label)) continue;
    const refs = ["page", "practice_page", "key_page"]
      .map((field, i) =>
        Number.isSafeInteger(item[field]) && item[field] > 0
          ? ["Guide", "Practice", "Key"][i] + " p. " + item[field]
          : ""
      )
      .filter(Boolean);
    topics.set(label, refs.join(" · "));
  }
  if (!topics.size)
    throw new Error(
      "No covered topics with short learning objectives were found. Enter the topics manually."
    );
  return {
    topics,
    partial: raw.state === "partial",
    excluded: raw.coverage.length - topics.size,
  };
}
