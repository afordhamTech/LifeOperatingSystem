import { toDateKey } from "@/lib/date-helpers";

function parseKey(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : null;
}

/** "Mon, Dec 14" for a YYYY-MM-DD key, read as a local date (not UTC midnight). */
export function formatDateKeyLabel(dateKey: string): string {
  const date = parseKey(dateKey);
  return date
    ? date.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : dateKey;
}

/** The YYYY-MM-DD key `days` calendar days before `dateKey`. */
export function dateKeyDaysBefore(dateKey: string, days: number): string {
  const date = parseKey(dateKey);
  if (!date) return dateKey;
  date.setDate(date.getDate() - days);
  return toDateKey(date);
}
