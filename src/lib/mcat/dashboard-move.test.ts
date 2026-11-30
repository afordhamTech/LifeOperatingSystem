import { describe, expect, test } from "vitest";
import { getMcatDashboardMove } from "./dashboard-move";
import { buildMcatPreviewSnapshot } from "./fixtures";

describe("getMcatDashboardMove (Daily OS MCAT line)", () => {
  const ok = { academicRisk: 3, sleepReadiness: 8 };

  test("high academic risk keeps MCAT to maintenance, whatever the plan says", () => {
    const move = getMcatDashboardMove(buildMcatPreviewSnapshot("on-track", "2026-12-03"), { academicRisk: 9, sleepReadiness: 8 });
    expect(move.title).toBe("Optional maintenance only");
  });

  test("low sleep means flashcards only", () => {
    const move = getMcatDashboardMove(buildMcatPreviewSnapshot("on-track", "2026-12-03"), { academicRisk: 2, sleepReadiness: 4 });
    expect(move.title).toBe("Flashcards only");
  });

  test("otherwise it mirrors the MCAT page's Today command", () => {
    const snapshot = buildMcatPreviewSnapshot("on-track", "2026-12-03");
    const move = getMcatDashboardMove(snapshot, ok);
    expect(move.title).toBe(`${snapshot.today.command.primaryAction}: ${snapshot.today.command.label}`);
    expect(move.detail).toContain(snapshot.today.command.guidance);
  });

  test("a stale plan points to restarting it", () => {
    const move = getMcatDashboardMove(buildMcatPreviewSnapshot("stale", "2026-12-03"), ok);
    expect(move.detail).toMatch(/behind/);
    expect(move.detail).toMatch(/restart/i);
  });

  test("with no MCAT data loaded it still gives a sensible start", () => {
    expect(getMcatDashboardMove(null, ok).title).toBe("Start foundation baseline");
  });
});
