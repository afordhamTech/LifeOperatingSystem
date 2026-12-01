import { describe, expect, test } from "vitest";
import { readActiveSessionMirror, writeActiveSessionMirror } from "./active-session-mirror";
import { isStaleActiveSession, STALE_ACTIVE_SESSION_MS } from "./foundation";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const running = { topicId: "t1", elapsedMs: 1000, isRunning: true, lastResumedAt: 123, startedAt: 100, pausedAt: null, occurrenceId: "occ-1", detachedFrom: null };

describe("running-timer mirror (spec §3 decision 6)", () => {
  test("round-trips a session and clears it with null", () => {
    const storage = memoryStorage();
    writeActiveSessionMirror(running, storage);
    expect(readActiveSessionMirror(storage)).toEqual(running);
    writeActiveSessionMirror(null, storage);
    expect(readActiveSessionMirror(storage)).toBeNull();
  });

  test("a corrupt value reads as null and never throws", () => {
    const storage = memoryStorage();
    storage.setItem("lifeee:mcat-active-session:v2", "{not json");
    expect(readActiveSessionMirror(storage)).toBeNull();
  });

  test("falls back to the legacy key so a timer running at cutover resumes", () => {
    const storage = memoryStorage();
    storage.setItem("lifeee:mcat-active-session:v1", JSON.stringify(running));
    expect(readActiveSessionMirror(storage)).toEqual(running);
    writeActiveSessionMirror(running, storage);
    expect(storage.map.has("lifeee:mcat-active-session:v1")).toBe(false);
  });

  test("no storage available is a no-op", () => {
    expect(readActiveSessionMirror(null)).toBeNull();
    expect(() => writeActiveSessionMirror(running, null)).not.toThrow();
  });
});

describe("stale timers (pre-promotion review)", () => {
  const at = Date.UTC(2026, 10, 30, 23);
  test("a timer started more than a day ago is stale, running or paused", () => {
    // The live leftover: a paused timer the retired page saved on 2026-05-07.
    const may = { topicId: "t", elapsedMs: 120, isRunning: false, lastResumedAt: 1778169547467, startedAt: 1778169547467, occurrenceId: null };
    expect(isStaleActiveSession(may, at)).toBe(true);
    expect(isStaleActiveSession({ ...may, isRunning: true }, at)).toBe(true);
  });

  test("a timer from today, or from late last night, is not", () => {
    const studyNow = { ...running, occurrenceId: null };
    expect(isStaleActiveSession({ ...studyNow, startedAt: at - STALE_ACTIVE_SESSION_MS + 60_000 }, at)).toBe(false);
    expect(isStaleActiveSession({ ...studyNow, startedAt: at - 3 * 60 * 60_000 }, at)).toBe(false);
  });

  test("a timer on a plan day is never stale, so a day left for log later keeps its minutes however late", () => {
    const keptForLogLater = { ...running, isRunning: false, lastResumedAt: null, elapsedMs: 47 * 60_000, startedAt: at - 3 * STALE_ACTIVE_SESSION_MS };
    expect(isStaleActiveSession(keptForLogLater, at)).toBe(false);
  });

  test("a Study now session resumed the next evening counts from that resume, so it isn't dropped while in use", () => {
    // Started 21:00 the night before, paused at 21:45 with 45 min, resumed 20:00 today.
    const resumed = {
      ...running, occurrenceId: null, elapsedMs: 45 * 60_000,
      startedAt: at - 24 * 60 * 60_000 - 5 * 60_000, lastResumedAt: at - 65 * 60_000, pausedAt: at - 23 * 60 * 60_000 - 20 * 60_000,
    };
    expect(isStaleActiveSession(resumed, at)).toBe(false);
    // Left running more than a day after its last resume, it is a leftover again.
    expect(isStaleActiveSession(resumed, resumed.lastResumedAt + STALE_ACTIVE_SESSION_MS + 60_000)).toBe(true);
  });

  test("a timer paused recently isn't stale, even if it was first started more than a day ago", () => {
    const paused = { ...running, occurrenceId: null, isRunning: false, lastResumedAt: null, startedAt: at - 30 * 60 * 60_000 };
    expect(isStaleActiveSession({ ...paused, pausedAt: at - 5 * 60_000 }, at)).toBe(false);
    expect(isStaleActiveSession({ ...paused, pausedAt: null }, at)).toBe(true);
    expect(isStaleActiveSession({ ...paused, pausedAt: at - STALE_ACTIVE_SESSION_MS - 60_000 }, at)).toBe(true);
  });

  test("when it was paused survives the mirror round trip", () => {
    const storage = memoryStorage();
    const paused = { ...running, isRunning: false, lastResumedAt: null, pausedAt: 456 };
    writeActiveSessionMirror(paused, storage);
    expect(readActiveSessionMirror(storage)).toEqual(paused);
  });

  test("a leftover's detached day survives the mirror round trip", () => {
    const storage = memoryStorage();
    const leftover = { ...running, occurrenceId: null, detachedFrom: "occ-1", isRunning: false, lastResumedAt: null };
    writeActiveSessionMirror(leftover, storage);
    expect(readActiveSessionMirror(storage)).toEqual(leftover);
  });
});
