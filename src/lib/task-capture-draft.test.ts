import { describe, expect, it } from "vitest";
import {
  applyCaptureTitle,
  clearFilledFromTitle,
  setCaptureField,
  type CaptureDraft,
} from "@/lib/task-capture-draft";

const now = new Date(2026, 11, 14, 20, 30); // Mon Dec 14, 8:30 pm local

function blank(): CaptureDraft {
  return {
    title: "",
    task_type: "Personal",
    due_date: "",
    estimated_minutes: 15,
    fixed_time: "",
    priority: "",
    filledFromTitle: {},
    setByHand: [],
  };
}

function type(draft: CaptureDraft, text: string) {
  let next = draft;
  for (let i = 1; i <= text.length; i++) next = applyCaptureTitle(next, text.slice(0, i), now);
  return next;
}

describe("task capture draft", () => {
  it("fills fields from the title", () => {
    const draft = type(blank(), "Call mom tomorrow 30m");
    expect(draft.due_date).toBe("2026-12-15");
    expect(draft.estimated_minutes).toBe(30);
  });

  it("undoes a filled-in field when its words leave the title", () => {
    const typed = type(blank(), "Call mom tomorrow");
    const edited = applyCaptureTitle(typed, "Call mom", now);
    expect(edited.due_date).toBe("");
  });

  it("does not carry the title's values into the next task", () => {
    const added = clearFilledFromTitle(type(blank(), "Call mom tomorrow 30m"));
    expect(added.due_date).toBe("");
    expect(added.estimated_minutes).toBe(15);
    const next = type({ ...added, title: "" }, "MCAT CARS passage");
    expect(next.due_date).toBe("");
  });

  it("keeps a value picked by hand even if the title names another", () => {
    const picked = setCaptureField(type(blank(), "Call mom tomorrow"), "due_date", "2026-12-18");
    const more = applyCaptureTitle(picked, "Call mom tomorrow about dinner", now);
    expect(more.due_date).toBe("2026-12-18");
    expect(applyCaptureTitle(more, "Call mom", now).due_date).toBe("2026-12-18");
  });

  it("keeps hand-picked values as the start of the next task", () => {
    const picked = setCaptureField(blank(), "task_type", "Academic");
    const added = clearFilledFromTitle(type(picked, "Read chapter 4"));
    expect(added.task_type).toBe("Academic");
    expect(type(added, "Groceries #family").task_type).toBe("Family");
  });
});
