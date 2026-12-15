// What the Sleep page records: the two times you actually know, an optional
// nap and your own words. The 1-10 ratings, caffeine box, readiness score and
// generic advice were removed in the field audit. Old rows keep what they
// stored, and saving over one leaves those columns untouched.
import type { SleepLogRow } from "@/lib/supabase-types";
import { calculateSleepDebt } from "@/lib/life-scoring";
import { calculateSleepDurationHours } from "@/lib/sleep-duration";

export type SleepEntry = {
  /** "HH:MM", or "" until entered. Never prefilled: a made-up time would be saved as fact. */
  bedtime: string;
  wakeTime: string;
  /** Raw input; "" means no nap recorded (not "no nap"). */
  napMinutes: string;
  notes: string;
};

export const EMPTY_SLEEP_ENTRY: SleepEntry = {
  bedtime: "",
  wakeTime: "",
  napMinutes: "",
  notes: "",
};

const TARGET_HOURS = 8;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function parseInstant(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local "HH:MM" of a stored timestamp, or "" when there isn't one. */
export function localTimeOfDay(iso: string | null): string {
  const date = parseInstant(iso);
  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : "";
}

/** "1:10 AM" for a stored timestamp, in local time. */
export function formatClock(iso: string | null): string {
  const date = parseInstant(iso);
  return date
    ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : "";
}

/** "7h 30m" */
export function formatSleepHours(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function sleepEntryFromRow(row: SleepLogRow): SleepEntry {
  return {
    bedtime: localTimeOfDay(row.bedtime),
    wakeTime: localTimeOfDay(row.wake_time),
    napMinutes: row.nap_minutes == null ? "" : String(row.nap_minutes),
    notes: row.notes ?? "",
  };
}

/** Hours from bedtime to waking, or null until both times are entered. */
export function sleepEntryHours(entry: SleepEntry): number | null {
  if (!entry.bedtime || !entry.wakeTime) return null;
  return calculateSleepDurationHours(entry.bedtime, entry.wakeTime);
}

/** Why the entry can't be saved yet, or null when it can. */
export function sleepEntryProblem(entry: SleepEntry): string | null {
  if (!entry.bedtime || !entry.wakeTime) {
    return "Enter when you went to bed and when you woke up.";
  }
  if (sleepEntryHours(entry) === 0)
    return "Bedtime and wake time are the same.";
  const nap = entry.napMinutes.trim();
  if (nap && !(Number(nap) >= 0))
    return "Nap should be a number of minutes, like 20.";
  return null;
}

/** 0-10 from time in bed alone (8 hours or more is 10). */
export function sleepDurationScore(
  hours: number,
  targetHours = TARGET_HOURS
): number {
  const score = Math.min(10, Math.max(0, (hours / targetHours) * 10));
  return Math.round(score * 100) / 100;
}

function localInstant(
  dateKey: string,
  time: string,
  dayOffset: number
): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(
    year,
    month - 1,
    day + dayOffset,
    hours,
    minutes
  ).toISOString();
}

/**
 * The columns the Sleep page writes for the night that ended on `dateKey`
 * (the day you woke up), so a bedtime later than the wake time was the
 * evening before. sleep_debt and sleep_readiness are still written because
 * the Dashboard, Workout page and AI context read them; readiness is now
 * time in bed alone, since no ratings are asked for.
 */
export function sleepEntryToPayload(entry: SleepEntry, dateKey: string) {
  const hours = sleepEntryHours(entry) ?? 0;
  const nap = entry.napMinutes.trim();
  return {
    bedtime: localInstant(
      dateKey,
      entry.bedtime,
      entry.bedtime > entry.wakeTime ? -1 : 0
    ),
    wake_time: localInstant(dateKey, entry.wakeTime, 0),
    hours_slept: hours,
    nap_minutes: nap ? Math.round(Number(nap)) : null,
    sleep_debt: calculateSleepDebt(hours, TARGET_HOURS),
    sleep_readiness: sleepDurationScore(hours),
    notes: entry.notes.trim() || null,
  };
}

function loggedHours(row: SleepLogRow): number | null {
  const hours = Number(row.hours_slept);
  return Number.isFinite(hours) && hours > 0 ? hours : null;
}

/** One line about the nights in `rows`. Nights with nothing logged are not counted as zero. */
export function summarizeSleepWeek(rows: SleepLogRow[]): string {
  const hours = rows
    .map(loggedHours)
    .filter((value): value is number => value != null);
  if (hours.length === 0) return "No nights logged in the last 7 days.";
  const average = hours.reduce((sum, value) => sum + value, 0) / hours.length;
  const nights = hours.length === 1 ? "1 night" : `${hours.length} nights`;
  return `Average ${formatSleepHours(average)} in bed across ${nights} logged.`;
}

/** "1:10 AM to 8:40 AM · 7h 30m · nap 20 min" for one logged night. */
export function describeNight(row: SleepLogRow): string {
  const parts: string[] = [];
  const bed = formatClock(row.bedtime);
  const woke = formatClock(row.wake_time);
  if (bed && woke) parts.push(`${bed} to ${woke}`);
  const hours = loggedHours(row);
  if (hours != null) parts.push(formatSleepHours(hours));
  if (row.nap_minutes) parts.push(`nap ${row.nap_minutes} min`);
  return parts.length ? parts.join(" · ") : "No times recorded";
}

/**
 * Last night for the AI context: what was recorded, nothing derived. Ratings
 * appear only on old rows that have them.
 */
export function describeSleepForContext(row: SleepLogRow): string {
  const parts: string[] = [];
  const hours = loggedHours(row);
  if (hours != null) parts.push(`${formatSleepHours(hours)} in bed`);
  if (row.bedtime) parts.push(`bed ${formatClock(row.bedtime)}`);
  if (row.wake_time) parts.push(`woke ${formatClock(row.wake_time)}`);
  if (row.nap_minutes) parts.push(`nap ${row.nap_minutes} min`);
  if (row.sleep_quality != null) parts.push(`quality ${row.sleep_quality}/10`);
  if (row.wake_energy != null) parts.push(`wake energy ${row.wake_energy}/10`);
  return parts.length ? parts.join(" · ") : "Logged, with no times recorded";
}
