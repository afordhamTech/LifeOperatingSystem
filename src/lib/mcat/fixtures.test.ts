import { describe, expect, test } from "vitest";
import { MCAT_PREVIEW_SCENARIOS, buildMcatPreviewSnapshot } from "./fixtures";

describe("preview fixtures", () => {
  test.each([
    ["unseeded", "unseeded"],
    ["on-track", "ready"],
    ["in-progress", "in_progress"],
    ["needs-logging", "completed_needs_logging"],
    ["stale", "overdue"],
    ["returning", "in_progress"],
    ["complete", "plan_complete"],
  ] as const)("%s renders the %s command", (scenario, state) => {
    expect(buildMcatPreviewSnapshot(scenario, "2026-12-03").today.command.state).toBe(state);
  });

  test("every listed scenario builds", () => {
    for (const key of Object.keys(MCAT_PREVIEW_SCENARIOS) as (keyof typeof MCAT_PREVIEW_SCENARIOS)[]) {
      expect(buildMcatPreviewSnapshot(key, "2026-12-03").asOfDate).toBe("2026-12-03");
    }
  });

  test("the returning scenario offers to pick up from today and asks about no months-old logs", () => {
    const snap = buildMcatPreviewSnapshot("returning", "2026-12-15");
    expect(snap.pickUp).toMatchObject({ daysBehind: 65, dayCount: 66, nextStartedOn: "2026-12-02", startsOn: "2026-12-15" });
    expect(snap.needsLogging).toEqual([]);
    expect(snap.today.command.guidance).toMatch(/^You started this on Dec 2\./);
  });

  test("the stale scenario is far behind with sessions and errors to show", () => {
    const snap = buildMcatPreviewSnapshot("stale", "2026-12-03");
    expect(snap.planState.isStale).toBe(true);
    expect(snap.sessions.length).toBeGreaterThan(0);
    expect(snap.recentErrors.length).toBeGreaterThan(0);
  });
});
