import { describe, expect, test } from "vitest";
import { isRecentDuplicate, latestPerThread, mergeCheckpoints } from "./merge";
import type { Checkpoint, StoredCheckpoint } from "./types";

function row(id: string, patch: Partial<StoredCheckpoint> = {}): StoredCheckpoint {
  return {
    id,
    thread: "MCAT",
    body: `note ${id}`,
    source: "app",
    saved_at: "2026-12-15T09:00:00.000Z",
    updated_at: "2026-12-15T09:00:00.000Z",
    archived_at: null,
    ...patch,
  };
}

const plain = (item: StoredCheckpoint): Checkpoint => ({
  id: item.id,
  thread: item.thread,
  body: item.body,
  source: item.source,
  saved_at: item.saved_at,
  updated_at: item.updated_at,
  archived_at: item.archived_at,
});

describe("mergeCheckpoints", () => {
  test("pushes a new local save and keeps it", () => {
    const local = [row("a", { pending: true })];
    const result = mergeCheckpoints(local, []);
    expect(result.toUpsert.map((item) => item.id)).toEqual(["a"]);
    expect(result.items.map((item) => item.id)).toEqual(["a"]);
  });

  test("brings down rows saved on another device", () => {
    const result = mergeCheckpoints([], [plain(row("b"))]);
    expect(result.items).toEqual([{ ...plain(row("b")), synced: true }]);
    expect(result.toUpsert).toEqual([]);
  });

  test("a newer edit from another device beats an older local edit", () => {
    const local = [row("a", { pending: true, thread: "General", updated_at: "2026-12-15T09:05:00.000Z" })];
    const remote = [plain(row("a", { thread: "PHYS 210", updated_at: "2026-12-15T09:10:00.000Z" }))];
    const result = mergeCheckpoints(local, remote);
    expect(result.toUpsert).toEqual([]);
    expect(result.items[0].thread).toBe("PHYS 210");
    expect(result.items[0].pending).toBeUndefined();
  });

  test("a newer local edit goes up", () => {
    const local = [row("a", { pending: true, thread: "PHYS 210", updated_at: "2026-12-15T09:10:00.000Z" })];
    const remote = [plain(row("a", { updated_at: "2026-12-15T09:05:00.000Z" }))];
    const result = mergeCheckpoints(local, remote);
    expect(result.toUpsert.map((item) => item.thread)).toEqual(["PHYS 210"]);
  });

  test("a confirmed row missing from the account was deleted elsewhere", () => {
    const result = mergeCheckpoints([row("a", { synced: true })], []);
    expect(result.items).toEqual([]);
  });

  test("an unconfirmed row is never dropped", () => {
    const result = mergeCheckpoints([row("a")], []);
    expect(result.items.map((item) => item.id)).toEqual(["a"]);
  });

  test("keeps confirmed rows older than a capped fetch", () => {
    const old = row("old", { synced: true, saved_at: "2026-01-01T00:00:00.000Z" });
    const result = mergeCheckpoints([old], [plain(row("new"))], false);
    expect(result.items.map((item) => item.id).sort()).toEqual(["new", "old"]);
  });

  test("a local delete reaches the account, and an already-gone one just disappears", () => {
    const deleted = row("a", { pending: true, deleted: true, updated_at: "2026-12-15T09:10:00.000Z" });
    expect(mergeCheckpoints([deleted], [plain(row("a"))]).toDelete).toEqual(["a"]);
    const gone = mergeCheckpoints([deleted], []);
    expect(gone.items).toEqual([]);
    expect(gone.toDelete).toEqual([]);
  });

  test("an edit on another device after a local delete keeps the checkpoint", () => {
    const deleted = row("a", { pending: true, deleted: true, updated_at: "2026-12-15T09:05:00.000Z" });
    const remote = [plain(row("a", { updated_at: "2026-12-15T09:10:00.000Z" }))];
    const result = mergeCheckpoints([deleted], remote);
    expect(result.toDelete).toEqual([]);
    expect(result.items[0].deleted).toBeUndefined();
  });
});

describe("isRecentDuplicate", () => {
  const now = new Date("2026-12-15T09:05:00.000Z");
  test("catches the same words in the same thread within ten minutes", () => {
    const items = [row("a", { body: "CARS passage 4" })];
    expect(isRecentDuplicate(items, " CARS passage 4 ", "MCAT", now)).toBe(true);
    expect(isRecentDuplicate(items, "CARS passage 4", "General", now)).toBe(false);
    expect(isRecentDuplicate(items, "CARS passage 4", "MCAT", new Date("2026-12-15T09:30:00.000Z"))).toBe(false);
  });
});

describe("latestPerThread", () => {
  test("shows the newest visible checkpoint of each thread, newest thread first", () => {
    const items = [
      row("m1", { saved_at: "2026-12-14T09:00:00.000Z" }),
      row("m2", { saved_at: "2026-12-15T08:00:00.000Z" }),
      row("p1", { thread: "PHYS 210", saved_at: "2026-12-15T09:00:00.000Z" }),
      row("h1", { thread: "Old", archived_at: "2026-12-15T09:00:00.000Z" }),
      row("d1", { thread: "Gone", deleted: true }),
    ];
    expect(latestPerThread(items).map((item) => item.id)).toEqual(["p1", "m2"]);
  });
});
