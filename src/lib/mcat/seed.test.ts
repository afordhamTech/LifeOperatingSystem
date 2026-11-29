import { afterEach, describe, expect, test } from "vitest";
import { MCAT_PHASE_0_TEMPLATE } from "./phase-0-template";
import { buildSeedPayload, seedStartFor } from "./seed";
import type { McatPlanInstance } from "./types";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

describe("buildSeedPayload", () => {
  test("builds 70 plan days with the template's identity", () => {
    const payload = buildSeedPayload("2026-12-01");
    expect(payload.occurrences).toHaveLength(70);
    expect(payload).toMatchObject({
      templateKey: MCAT_PHASE_0_TEMPLATE.template_key,
      phaseName: MCAT_PHASE_0_TEMPLATE.phase_name,
      seedStartDate: "2026-12-01",
      totalPlannedMinutes: MCAT_PHASE_0_TEMPLATE.total_planned_minutes,
    });
    expect(payload.occurrences[0]).toMatchObject({ template_day_index: 1, planned_date: "2026-12-01" });
    expect(Object.keys(payload.occurrences[0]).sort()).toEqual([
      "description", "estimated_minutes", "generated_from", "learning_type", "planned_date",
      "template_day_index", "template_week_index", "title", "topic",
    ]);
  });

  test("the end date is day 70's date, even across a daylight-saving change", () => {
    process.env.TZ = "America/New_York";
    const payload = buildSeedPayload("2026-10-01");
    expect(payload.occurrences[69].planned_date).toBe("2026-12-09");
    expect(payload.seedEndDate).toBe("2026-12-09");
  });
});

describe("seedStartFor", () => {
  const instance = { seed_start_date: "2026-05-19" } as McatPlanInstance;

  test("resuming a partial seed keeps the existing plan's start date", () => {
    expect(seedStartFor(instance, "2026-11-29")).toBe("2026-05-19");
  });

  test("a brand-new plan starts today", () => {
    expect(seedStartFor(null, "2026-11-29")).toBe("2026-11-29");
  });
});
