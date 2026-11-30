import { describe, expect, test } from "vitest";
import { readActiveSessionMirror, writeActiveSessionMirror } from "./active-session-mirror";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const running = { topicId: "t1", elapsedMs: 1000, isRunning: true, lastResumedAt: 123, startedAt: 100, occurrenceId: "occ-1" };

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
