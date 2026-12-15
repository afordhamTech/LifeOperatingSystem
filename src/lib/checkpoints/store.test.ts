import { describe, expect, test, vi } from "vitest";
import { classifyRemoteError, createCheckpointStore, type AccountRow, type CheckpointRemote } from "./store";
import type { Checkpoint } from "./types";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function memoryRemote() {
  const rows = new Map<string, AccountRow>();
  const remote: CheckpointRemote & { rows: Map<string, AccountRow>; fail: unknown } = {
    rows,
    fail: null,
    async fetchRecent() {
      if (remote.fail) throw remote.fail;
      return [...rows.values()].map((row) => {
        const copy: Partial<AccountRow> = { ...row };
        delete copy.user_id;
        return copy as Checkpoint;
      });
    },
    async upsert(list) {
      if (remote.fail) throw remote.fail;
      for (const item of list) rows.set(item.id, item);
    },
    async remove(ids) {
      if (remote.fail) throw remote.fail;
      for (const id of ids) rows.delete(id);
    },
  };
  return remote;
}

function setup(remote = memoryRemote(), storage = memoryStorage()) {
  let n = 0;
  let clock = new Date("2026-12-15T09:00:00.000Z").getTime();
  const store = createCheckpointStore({
    remote,
    storage,
    newId: () => `id-${++n}`,
    now: () => new Date((clock += 1000)),
  });
  return { store, remote, storage };
}

describe("checkpoint store", () => {
  test("signed out, a save stays on this device and says so", () => {
    const { store, remote } = setup();
    const result = store.save({ body: "CARS passage 4 next", thread: "MCAT", source: "app" });
    expect(result.status).toBe("saved");
    expect(store.getSnapshot().storage).toBe("device");
    expect(store.getSnapshot().items).toHaveLength(1);
    expect(remote.rows.size).toBe(0);
  });

  test("signed in, a save reaches the account before it's reported as there", async () => {
    const { store, remote } = setup();
    store.setOwner("user-1");
    await store.sync();
    store.save({ body: "Torque problems 3 and 7", thread: "PHYS 210", source: "app" });
    expect(store.getSnapshot().pendingCount).toBe(1);
    await vi.waitFor(() => expect(store.getSnapshot().pendingCount).toBe(0));
    expect(store.getSnapshot().storage).toBe("account");
    expect([...remote.rows.values()]).toMatchObject([{ id: "id-1", user_id: "user-1", thread: "PHYS 210" }]);
  });

  test("a missing table keeps saves on the device and names the reason", async () => {
    const remote = memoryRemote();
    remote.fail = { code: "PGRST205", message: "Could not find the table 'public.life_checkpoints' in the schema cache" };
    const { store } = setup(remote);
    store.setOwner("user-1");
    store.save({ body: "Left off at step 2", source: "app" });
    await vi.waitFor(() => expect(store.getSnapshot().storage).toBe("no-table"));
    expect(store.getSnapshot().pendingCount).toBe(1);

    remote.fail = null;
    await store.sync();
    await vi.waitFor(() => expect(store.getSnapshot().pendingCount).toBe(0));
    expect(remote.rows.size).toBe(1);
  });

  test("an unreachable account is offline, not empty", async () => {
    const remote = memoryRemote();
    remote.rows.set("r1", {
      id: "r1",
      user_id: "user-1",
      thread: "MCAT",
      body: "kept",
      source: "app",
      saved_at: "2026-12-14T09:00:00.000Z",
      updated_at: "2026-12-14T09:00:00.000Z",
      archived_at: null,
    });
    const { store } = setup(remote);
    store.setOwner("user-1");
    await store.sync();
    expect(store.getSnapshot().items).toHaveLength(1);
    remote.fail = new TypeError("Failed to fetch");
    await store.sync();
    expect(store.getSnapshot().storage).toBe("offline");
    expect(store.getSnapshot().items).toHaveLength(1);
  });

  test("device saves never move into an account without asking", async () => {
    const { store, remote } = setup();
    store.save({ body: "Saved before signing in", source: "share" });
    store.setOwner("user-1");
    await store.sync();
    expect(store.getSnapshot().deviceOnlyCount).toBe(1);
    expect(store.getSnapshot().items).toHaveLength(0);
    expect(remote.rows.size).toBe(0);

    expect(store.moveDeviceItems()).toBe(1);
    await vi.waitFor(() => expect(remote.rows.size).toBe(1));
    expect(store.getSnapshot().deviceOnlyCount).toBe(0);
  });

  test("one account's copy is never shown to another", async () => {
    const { store } = setup();
    store.setOwner("user-1");
    store.save({ body: "Mine", source: "app" });
    store.setOwner("user-2");
    expect(store.getSnapshot().items).toHaveLength(0);
  });

  test("delete waits for the account, and undo brings it back", async () => {
    const { store, remote } = setup();
    store.setOwner("user-1");
    const saved = store.save({ body: "Delete me", source: "app" });
    await vi.waitFor(() => expect(remote.rows.size).toBe(1));
    const removed = store.remove(saved.status === "saved" ? saved.item.id : "");
    expect(removed).not.toBeNull();
    await vi.waitFor(() => expect(remote.rows.size).toBe(0));
    store.restore(removed!);
    await vi.waitFor(() => expect(remote.rows.size).toBe(1));
  });

  test("rejects empty and oversized saves, and a double share", () => {
    const { store } = setup();
    expect(store.save({ body: "   ", source: "app" }).status).toBe("failed");
    expect(store.save({ body: "x".repeat(20_001), source: "app" }).status).toBe("failed");
    expect(store.save({ body: "same words", thread: "MCAT", source: "share" }).status).toBe("saved");
    expect(store.save({ body: "same words", thread: "MCAT", source: "share" }).status).toBe("duplicate");
  });

  test("hiding a thread keeps its checkpoints", () => {
    const { store } = setup();
    store.save({ body: "one", thread: "Old course", source: "app" });
    store.setThreadHidden("Old course", true);
    const [item] = store.getSnapshot().items;
    expect(item.archived_at).not.toBeNull();
    store.setThreadHidden("Old course", false);
    expect(store.getSnapshot().items[0].archived_at).toBeNull();
  });
});

describe("classifyRemoteError", () => {
  test("tells a missing table, a network failure and other errors apart", () => {
    expect(classifyRemoteError({ code: "42P01", message: "relation does not exist" }).storage).toBe("no-table");
    expect(classifyRemoteError(new TypeError("Load failed")).storage).toBe("offline");
    expect(classifyRemoteError({ code: "500", message: "boom" }, false).storage).toBe("offline");
    expect(classifyRemoteError({ code: "42501", message: "permission denied" }).storage).toBe("error");
  });
});
