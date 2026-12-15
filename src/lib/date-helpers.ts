function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function toDateKey(date = new Date()) {
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(
    "-",
  );
}

export function getWeekStartDate(date = new Date()) {
  const start = new Date(date);
  const day = start.getDay();
  const diff = start.getDate() - day + (day === 0 ? -6 : 1);
  start.setDate(diff);
  start.setHours(0, 0, 0, 0);
  return start;
}

export function getWeekStartDateKey(date = new Date()) {
  return toDateKey(getWeekStartDate(date));
}

/**
 * Local midnight of a YYYY-MM-DD key (or the date part of an ISO timestamp).
 * `new Date("2026-12-15")` is UTC midnight, which is the previous evening in
 * the Americas, so weekday labels, week starts and month grids built from it
 * land a day early. Returns an invalid Date for anything unparseable.
 */
export function fromDateKey(key: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(key);
  if (!match) return new Date(Number.NaN);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Calendar days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetweenKeys(from: string, to: string): number {
  const a = fromDateKey(from);
  const b = fromDateKey(to);
  // Round so a daylight-saving change between the two dates can't shift the count.
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}
