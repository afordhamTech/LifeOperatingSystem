// A predictable clock for tests: ids and stamps count up, time moves on demand.
import type { Clock } from "./session";

export function testClock(start = "2026-12-15T17:00:00.000Z", prefix = "id") {
  let ms = Date.parse(start);
  let stamp = 0;
  let n = 0;
  const clock: Clock & {
    advance(seconds: number): void;
    set(iso: string): void;
    now(): Date;
  } = {
    stamp: () => ++stamp + ms,
    iso: () => new Date(ms).toISOString(),
    id: () => `${prefix}-${++n}`,
    advance(seconds: number) {
      ms += seconds * 1000;
    },
    set(iso: string) {
      ms = Date.parse(iso);
    },
    now: () => new Date(ms),
  };
  return clock;
}
