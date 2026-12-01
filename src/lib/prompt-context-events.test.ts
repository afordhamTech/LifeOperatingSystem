import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const upsertResult: { data: Record<string, unknown> | null; error: { message: string } | null } = { data: null, error: null };

vi.mock("@/lib/supabase-client", () => ({
  hasSupabaseConfig: true,
  supabase: {
    from: () => ({
      upsert: () => ({ select: () => ({ maybeSingle: async () => upsertResult }) }),
    }),
  },
}));

const { LIFEEE_CONTEXT_INVALIDATE_EVENT, isMcatTaskChange, notifyLifeeeDataChanged } = await import("./prompt-context-events");
const { upsertUniversalTask } = await import("./lifeee-persistence");
const { normalizeTask } = await import("./task-system");

let events: Event[] = [];
const scope = globalThis as { window?: EventTarget };

beforeEach(() => {
  events = [];
  scope.window = new EventTarget();
  scope.window.addEventListener(LIFEEE_CONTEXT_INVALIDATE_EVENT, (event) => events.push(event));
  upsertResult.data = null;
  upsertResult.error = null;
});

afterEach(() => {
  delete scope.window;
});

describe("Lifeee data-change events", () => {
  test("a plain change reloads the AI context without asking for an MCAT refetch", () => {
    notifyLifeeeDataChanged();
    expect(events).toHaveLength(1);
    expect(isMcatTaskChange(events[0])).toBe(false);
  });

  test("an MCAT task change asks for an MCAT refetch; the old plain event never does", () => {
    notifyLifeeeDataChanged({ mcatTask: true });
    expect(isMcatTaskChange(events[0])).toBe(true);
    expect(isMcatTaskChange(new Event(LIFEEE_CONTEXT_INVALIDATE_EVENT))).toBe(false);
  });

  test("without a window (tests, SSR) it does nothing", () => {
    delete scope.window;
    expect(() => notifyLifeeeDataChanged({ mcatTask: true })).not.toThrow();
  });
});

describe("Daily OS task saves", () => {
  const task = (patch: Record<string, unknown> = {}) =>
    normalizeTask({ id: "task-1", title: "MCAT: Buffers", status: "done", ...patch });

  test("finishing an MCAT plan day's task asks for an MCAT refetch", async () => {
    await upsertUniversalTask("user-1", task({ mcat_occurrence_id: "occ-7" }), 5);
    expect(events).toHaveLength(1);
    expect(isMcatTaskChange(events[0])).toBe(true);
  });

  test("other task saves don't", async () => {
    await upsertUniversalTask("user-1", task(), 5);
    expect(events).toHaveLength(0);
  });

  test("a failed save announces nothing", async () => {
    upsertResult.error = { message: "offline" };
    await expect(upsertUniversalTask("user-1", task({ mcat_occurrence_id: "occ-7" }), 5)).rejects.toEqual({ message: "offline" });
    expect(events).toHaveLength(0);
  });
});
