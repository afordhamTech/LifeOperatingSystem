// Clock times typed on the page ("17:42") turned into moments.

/** "17:42" on the same day as `reference` (or the day before, if that would be in the future). */
export function isoFromTime(
  value: string,
  reference: string | null
): string | null {
  const m = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const base = reference ? new Date(reference) : new Date();
  const d = new Date(base);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() > Date.now() + 60_000) d.setDate(d.getDate() - 1);
  return d.toISOString();
}
