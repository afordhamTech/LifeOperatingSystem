import { describe, expect, it } from "vitest";
import { daysBetweenKeys, fromDateKey, toDateKey } from "@/lib/date-helpers";

describe("fromDateKey", () => {
  it("keeps the calendar day of a date key in local time", () => {
    const d = fromDateKey("2026-12-14");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(14);
    expect(d.getDay()).toBe(1); // Monday
    expect(toDateKey(d)).toBe("2026-12-14");
  });

  it("reads the date part of a UTC-midnight timestamp", () => {
    expect(toDateKey(fromDateKey("2026-12-01T00:00:00.000Z"))).toBe("2026-12-01");
  });

  it("returns an invalid date for text that is not a date key", () => {
    expect(Number.isNaN(fromDateKey("soon").getTime())).toBe(true);
  });
});

describe("daysBetweenKeys", () => {
  it("counts calendar days in either direction", () => {
    expect(daysBetweenKeys("2026-12-15", "2026-12-15")).toBe(0);
    expect(daysBetweenKeys("2026-12-15", "2026-12-16")).toBe(1);
    expect(daysBetweenKeys("2026-12-15", "2026-12-12")).toBe(-3);
  });

  it("is not thrown off by a daylight-saving change", () => {
    expect(daysBetweenKeys("2026-03-07", "2026-03-09")).toBe(2);
    expect(daysBetweenKeys("2026-10-31", "2026-11-02")).toBe(2);
  });
});
