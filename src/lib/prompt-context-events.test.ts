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

const { LIFEEE_CONTEXT_INVALIDATE_EVENT, LIFEEE_OTHER_TABS_CHANNEL, isMcatTaskChange, listenForOtherTabsChanges, notifyLifeeeDataChanged } =
  await import("./prompt-context-events");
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

describe("other tabs and windows of the app (third review)", () => {
  type Tab = InstanceType<typeof BroadcastChannel>;
  let otherTab: Tab;
  beforeEach(() => {
    otherTab = new BroadcastChannel(LIFEEE_OTHER_TABS_CHANNEL);
  });
  afterEach(() => otherTab.close());

  /** The next message the tab receives, or undefined if none arrives in time. */
  const nextMessage = (tab: Tab, waitMs = 200) =>
    new Promise<unknown>((resolve) => {
      const timeout = setTimeout(() => resolve(undefined), waitMs);
      tab.addEventListener(
        "message",
        (event) => {
          clearTimeout(timeout);
          resolve((event as unknown as { data: unknown }).data);
        },
        { once: true },
      );
    });

  test("an MCAT task change reaches the app's other tabs; other changes stay in this tab", async () => {
    const received = nextMessage(otherTab);
    notifyLifeeeDataChanged({ mcatTask: true });
    expect(await received).toEqual({ mcatTask: true });
    const nothing = nextMessage(otherTab, 50);
    notifyLifeeeDataChanged();
    expect(await nothing).toBeUndefined();
  });

  test("a tab never hears its own MCAT task change again through the channel", async () => {
    const stop = listenForOtherTabsChanges();
    const delivered = nextMessage(otherTab);
    notifyLifeeeDataChanged({ mcatTask: true });
    // Once another tab has it, a copy for this tab's own listener would have arrived too.
    expect(await delivered).toEqual({ mcatTask: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toHaveLength(1);
    stop();
  });

  test("an MCAT task change from another tab refetches MCAT here, and isn't sent back", async () => {
    const stop = listenForOtherTabsChanges();
    const echo = nextMessage(otherTab, 100);
    otherTab.postMessage({ mcatTask: true });
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(isMcatTaskChange(events[0])).toBe(true);
    expect(await echo).toBeUndefined();
    stop();
    otherTab.postMessage({ mcatTask: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toHaveLength(1);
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
