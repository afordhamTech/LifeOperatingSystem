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

  test("a plan left for weeks points to picking it up from today, without counting missed days", () => {
    const move = getMcatDashboardMove(buildMcatPreviewSnapshot("stale", "2026-12-03"), ok);
    expect(move.detail).toMatch(/pick up your plan from today/i);
    expect(move.detail).not.toMatch(/behind|catch up/i);
  });

  test("with no MCAT data (signed out) it still gives a sensible start", () => {
    expect(getMcatDashboardMove(null, ok).title).toBe("Start foundation baseline");
    expect(getMcatDashboardMove(null, ok, "unauthenticated").title).toBe("Start foundation baseline");
  });

  test("while MCAT data loads, or after it fails, it doesn't invent a 'no sessions yet' move", () => {
    const loading = getMcatDashboardMove(null, ok, "loading");
    expect(loading.title).toMatch(/Loading/);
    expect(`${loading.title} ${loading.detail}`).not.toMatch(/No MCAT sessions/);
    const failed = getMcatDashboardMove(null, ok, "error");
    expect(failed.title).toMatch(/didn't load/);
    expect(`${failed.title} ${failed.detail}`).not.toMatch(/No MCAT sessions/);
  });
});
