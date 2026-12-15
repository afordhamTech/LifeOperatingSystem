import { describe, expect, it } from "vitest";
import {
  describeDraftFailures,
  mergeLocalDraftsWithRemote,
  syncLocalDrafts,
} from "@/lib/local-draft-merge";

type DraftRow = {
  id: string;
  title: string;
  created_at?: string;
  updated_at?: string;
};

describe("mergeLocalDraftsWithRemote", () => {
  it("keeps remote rows and uploads local drafts when both sources have data", () => {
    const remote: DraftRow[] = [
      {
        id: "remote-1",
        title: "Remote task",
        created_at: "2026-05-15T12:00:00.000Z",
        updated_at: "2026-05-15T12:00:00.000Z",
      },
    ];
    const local: DraftRow[] = [
      {
        id: "local-1",
        title: "Local draft",
        created_at: "2026-05-16T12:00:00.000Z",
        updated_at: "2026-05-16T12:00:00.000Z",
      },
      remote[0],
    ];

    const result = mergeLocalDraftsWithRemote({ remote, local });

    expect(result.items.map((item) => item.id)).toEqual(["local-1", "remote-1"]);
    expect(result.itemsToUpload.map((item) => item.id)).toEqual(["local-1"]);
  });

  it("uploads the local copy when a matching local row is newer", () => {
    const remote: DraftRow[] = [
      {
        id: "same-id",
        title: "Remote stale",
        created_at: "2026-05-15T12:00:00.000Z",
        updated_at: "2026-05-15T12:00:00.000Z",
      },
    ];
    const local: DraftRow[] = [
      {
        id: "same-id",
        title: "Local edit",
        created_at: "2026-05-15T12:00:00.000Z",
        updated_at: "2026-05-16T12:00:00.000Z",
      },
    ];

    const result = mergeLocalDraftsWithRemote({ remote, local });

    expect(result.items).toEqual(local);
    expect(result.itemsToUpload).toEqual(local);
  });

  it("keeps the remote copy when it is newer than the matching local row", () => {
    const remote: DraftRow[] = [
      {
        id: "same-id",
        title: "Remote edit",
        created_at: "2026-05-15T12:00:00.000Z",
        updated_at: "2026-05-16T12:00:00.000Z",
      },
    ];
    const local: DraftRow[] = [
      {
        id: "same-id",
        title: "Local stale",
        created_at: "2026-05-15T12:00:00.000Z",
        updated_at: "2026-05-15T12:00:00.000Z",
      },
    ];

    const result = mergeLocalDraftsWithRemote({ remote, local });

    expect(result.items).toEqual(remote);
    expect(result.itemsToUpload).toEqual([]);
  });
});

describe("syncLocalDrafts", () => {
  function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      data,
    };
  }
  const row = (id: string, updated: string): DraftRow => ({ id, title: id, updated_at: updated });

  it("uploads drafts written before any sign-in and remembers the account", async () => {
    const storage = memoryStorage();
    const uploaded: string[] = [];
    const result = await syncLocalDrafts({
      cache: "tasks",
      userId: "user-a",
      remote: [row("r1", "2026-12-01T00:00:00Z")],
      local: [row("draft", "2026-12-02T00:00:00Z")],
      upload: async (item) => {
        uploaded.push(item.id);
        return { ...item, title: "saved" };
      },
      storage,
    });
    expect(uploaded).toEqual(["draft"]);
    expect(result.items.map((i) => i.id).sort()).toEqual(["draft", "r1"]);
    expect(result.items.find((i) => i.id === "draft")?.title).toBe("saved");
    expect(storage.data.get("lifeee.draftOwner.v1.tasks")).toBe("user-a");
  });

  it("never uploads a cache another account left in this browser", async () => {
    const storage = memoryStorage({ "lifeee.draftOwner.v1.tasks": "user-a" });
    const uploaded: string[] = [];
    const result = await syncLocalDrafts({
      cache: "tasks",
      userId: "user-b",
      remote: [row("b1", "2026-12-01T00:00:00Z")],
      local: [row("a-task", "2026-12-02T00:00:00Z")],
      upload: async (item) => {
        uploaded.push(item.id);
        return item;
      },
      storage,
    });
    expect(uploaded).toEqual([]);
    expect(result.items.map((i) => i.id)).toEqual(["b1"]);
    expect(storage.data.get("lifeee.draftOwner.v1.tasks")).toBe("user-b");
  });

  it("keeps loading when one upload fails and returns the failure", async () => {
    const result = await syncLocalDrafts({
      cache: "tasks",
      userId: "user-a",
      remote: [],
      local: [row("ok", "2026-12-02T00:00:00Z"), row("bad", "2026-12-02T00:00:01Z")],
      upload: async (item) => {
        if (item.id === "bad") throw new Error("offline");
        return item;
      },
      storage: memoryStorage(),
    });
    expect(result.items.map((i) => i.id).sort()).toEqual(["bad", "ok"]);
    expect(result.failed.map((f) => f.item.id)).toEqual(["bad"]);
    expect(describeDraftFailures(result.failed, "task")).toMatch(/^1 task saved on this device didn't upload \(offline\)/);
  });
});
