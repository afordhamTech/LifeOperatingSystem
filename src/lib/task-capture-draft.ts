// Quick capture lets the title fill in fields ("call mom tomorrow 30m #family").
// Those filled-in values belong to that title only: they are undone when the
// words leave the title and cleared once the task is added, so the next task
// does not silently inherit "tomorrow". Values the person picks by hand stay.
import { parseTaskTitleInput } from "@/lib/task-nlp-parser";
import type { TaskPriority, TaskType } from "@/lib/task-system";

export type TitleFields = {
  task_type: TaskType;
  due_date: string;
  estimated_minutes: number;
  fixed_time: string;
  priority: "" | TaskPriority | null;
};

type TitleField = keyof TitleFields;
const TITLE_FIELDS: TitleField[] = [
  "task_type",
  "due_date",
  "estimated_minutes",
  "fixed_time",
  "priority",
];

export type CaptureDraft = TitleFields & {
  title: string;
  /** For each field the title filled in, the value it had before. */
  filledFromTitle: Partial<TitleFields>;
  /** Fields picked by hand for this task; the title no longer changes them. */
  setByHand: TitleField[];
};

function fieldsFromTitle(title: string, now: Date): Partial<TitleFields> {
  const parsed = parseTaskTitleInput(title, now);
  return {
    task_type: parsed.taskType,
    due_date: parsed.dueDate,
    estimated_minutes: parsed.estimatedMinutes,
    fixed_time: parsed.fixedTime,
    priority: parsed.priority,
  };
}

export function applyCaptureTitle<D extends CaptureDraft>(
  draft: D,
  title: string,
  now = new Date(),
): D {
  const found = fieldsFromTitle(title, now);
  const next: D = { ...draft, title };
  const before: Partial<TitleFields> = { ...draft.filledFromTitle };
  const write = next as Record<TitleField, unknown>;
  for (const key of TITLE_FIELDS) {
    if (draft.setByHand.includes(key)) continue;
    const value = found[key];
    if (value != null) {
      if (!(key in before)) (before as Record<TitleField, unknown>)[key] = draft[key];
      write[key] = value;
    } else if (key in before) {
      write[key] = before[key];
      delete before[key];
    }
  }
  next.filledFromTitle = before;
  return next;
}

/** A field set by hand keeps that value, whatever the title says later. */
export function setCaptureField<D extends CaptureDraft, K extends TitleField>(
  draft: D,
  key: K,
  value: TitleFields[K],
): D {
  const before = { ...draft.filledFromTitle };
  delete before[key];
  return {
    ...draft,
    [key]: value,
    filledFromTitle: before,
    setByHand: draft.setByHand.includes(key) ? draft.setByHand : [...draft.setByHand, key],
  };
}

/**
 * After adding a task: put back what the title had filled in. Values picked
 * by hand stay as the starting point for the next task, but the next title
 * may change them again.
 */
export function clearFilledFromTitle<D extends CaptureDraft>(draft: D): D {
  return { ...draft, ...draft.filledFromTitle, filledFromTitle: {}, setByHand: [] };
}
