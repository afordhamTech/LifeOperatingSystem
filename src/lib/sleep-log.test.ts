import { describe, expect, it } from "vitest";
import type { SleepLogRow } from "@/lib/supabase-types";
import {
  EMPTY_SLEEP_ENTRY,
  describeNight,
  describeSleepForContext,
  formatSleepHours,
  sleepDurationScore,
  sleepEntryFromRow,
  sleepEntryHours,
  sleepEntryProblem,
  sleepEntryToPayload,
  summarizeSleepWeek,
} from "@/lib/sleep-log";

// Local wall-clock instants, so the tests read the same in any time zone.
const at = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).toISOString();

function row(overrides: Partial<SleepLogRow>): SleepLogRow {
  return {
    id: "row",
    user_id: "user",
    date: "2026-12-15",
    bedtime: null,
    wake_time: null,
    hours_slept: null,
    sleep_quality: null,
    wake_energy: null,
    stress_before_bed: null,
    caffeine_after_3pm: null,
    nap_minutes: null,
    sleep_debt: 0,
    sleep_readiness: 0,
    notes: null,
    created_at: "2026-12-15T13:00:00Z",
    updated_at: "2026-12-15T13:00:00Z",
    ...overrides,
  };
}

describe("sleep entry", () => {
  it("starts blank and can't be saved until both times are in", () => {
    expect(sleepEntryHours(EMPTY_SLEEP_ENTRY)).toBeNull();
    expect(sleepEntryProblem(EMPTY_SLEEP_ENTRY)).toMatch(
      /went to bed and when you woke up/
    );
    expect(
      sleepEntryProblem({ ...EMPTY_SLEEP_ENTRY, bedtime: "23:30" })
    ).not.toBeNull();
    expect(
      sleepEntryProblem({
        ...EMPTY_SLEEP_ENTRY,
        bedtime: "23:30",
        wakeTime: "07:00",
      })
    ).toBeNull();
  });

  it("rejects the same time twice and a nap that isn't minutes", () => {
    expect(
      sleepEntryProblem({
        ...EMPTY_SLEEP_ENTRY,
        bedtime: "07:00",
        wakeTime: "07:00",
      })
    ).toMatch(/same/);
    expect(
      sleepEntryProblem({
        ...EMPTY_SLEEP_ENTRY,
        bedtime: "01:00",
        wakeTime: "08:00",
        napMinutes: "-5",
      })
    ).toMatch(/Nap/);
    expect(
      sleepEntryProblem({
        ...EMPTY_SLEEP_ENTRY,
        bedtime: "01:00",
        wakeTime: "08:00",
        napMinutes: "20",
      })
    ).toBeNull();
  });

  it("puts a bedtime before midnight on the evening before the wake day", () => {
    const payload = sleepEntryToPayload(
      { bedtime: "23:30", wakeTime: "07:15", napMinutes: "", notes: "  " },
      "2026-12-15"
    );
    expect(payload.bedtime).toBe(at(2026, 12, 14, 23, 30));
    expect(payload.wake_time).toBe(at(2026, 12, 15, 7, 15));
    expect(payload.hours_slept).toBe(7.75);
    expect(payload.nap_minutes).toBeNull();
    expect(payload.notes).toBeNull();
  });

  it("keeps a bedtime after midnight on the wake day", () => {
    const payload = sleepEntryToPayload(
      {
        bedtime: "01:40",
        wakeTime: "08:10",
        napMinutes: "20",
        notes: "Coffee at 6 PM",
      },
      "2026-12-15"
    );
    expect(payload.bedtime).toBe(at(2026, 12, 15, 1, 40));
    expect(payload.wake_time).toBe(at(2026, 12, 15, 8, 10));
    expect(payload.hours_slept).toBe(6.5);
    expect(payload.nap_minutes).toBe(20);
    expect(payload.notes).toBe("Coffee at 6 PM");
  });

  it("writes no ratings, so saving over an old row keeps them", () => {
    const payload = sleepEntryToPayload(
      { bedtime: "23:00", wakeTime: "07:00", napMinutes: "", notes: "" },
      "2026-12-15"
    );
    for (const removed of [
      "sleep_quality",
      "wake_energy",
      "stress_before_bed",
      "caffeine_after_3pm",
    ]) {
      expect(payload).not.toHaveProperty(removed);
    }
    // Still written for the pages that read them: debt against 8 hours, and a
    // duration-only score.
    expect(payload.sleep_debt).toBe(0);
    expect(payload.sleep_readiness).toBe(10);
  });

  it("loads a saved row back without inventing values", () => {
    const saved = row({
      bedtime: at(2026, 12, 14, 23, 5),
      wake_time: at(2026, 12, 15, 6, 50),
      nap_minutes: 0,
      notes: "Woke up twice",
    });
    expect(sleepEntryFromRow(saved)).toEqual({
      bedtime: "23:05",
      wakeTime: "06:50",
      napMinutes: "0",
      notes: "Woke up twice",
    });
    expect(sleepEntryFromRow(row({}))).toEqual(EMPTY_SLEEP_ENTRY);
  });
});

describe("sleep summaries", () => {
  it("scores time in bed alone", () => {
    expect(sleepDurationScore(8)).toBe(10);
    expect(sleepDurationScore(9.5)).toBe(10);
    expect(sleepDurationScore(6)).toBe(7.5);
    expect(sleepDurationScore(0)).toBe(0);
  });

  it("formats hours as hours and minutes", () => {
    expect(formatSleepHours(7.5)).toBe("7h 30m");
    expect(formatSleepHours(8)).toBe("8h");
    expect(formatSleepHours(0.75)).toBe("45m");
    expect(formatSleepHours(6.4)).toBe("6h 24m");
  });

  it("averages only the nights that were logged", () => {
    expect(summarizeSleepWeek([])).toBe("No nights logged in the last 7 days.");
    expect(
      summarizeSleepWeek([
        row({ hours_slept: 6 }),
        row({ hours_slept: 7 }),
        row({ hours_slept: null }),
      ])
    ).toBe("Average 6h 30m in bed across 2 nights logged.");
    expect(summarizeSleepWeek([row({ hours_slept: 5.5 })])).toBe(
      "Average 5h 30m in bed across 1 night logged."
    );
  });

  it("describes a night in plain words", () => {
    const night = row({
      bedtime: at(2026, 12, 15, 1, 10),
      wake_time: at(2026, 12, 15, 8, 40),
      hours_slept: 7.5,
      nap_minutes: 20,
    });
    expect(describeNight(night)).toBe(
      "1:10 AM to 8:40 AM · 7h 30m · nap 20 min"
    );
    expect(describeNight(row({}))).toBe("No times recorded");
  });

  it("gives the AI context what was recorded, not a readiness score", () => {
    const night = row({
      bedtime: at(2026, 12, 15, 1, 10),
      wake_time: at(2026, 12, 15, 8, 40),
      hours_slept: 7.5,
      sleep_readiness: 9.38,
      sleep_debt: 0.5,
    });
    const text = describeSleepForContext(night);
    expect(text).toBe("7h 30m in bed · bed 1:10 AM · woke 8:40 AM");
    expect(text).not.toMatch(/readiness|debt|quality/i);
    // An old row with ratings still shows them.
    expect(
      describeSleepForContext(
        row({ hours_slept: 6, sleep_quality: 4, wake_energy: 3 })
      )
    ).toBe("6h in bed · quality 4/10 · wake energy 3/10");
  });
});
