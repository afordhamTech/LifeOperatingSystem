import { describe, expect, it, vi } from "vitest";
import { filesSource, handleSource, type DirectoryHandleLike, type FileHandleLike } from "./source";
import { createSchoolStore, type SchoolStoreDeps } from "./store";

// In-memory stand-ins for the browser's folder handles.
type Tree = { [name: string]: string | Tree };

function domError(name: string) {
  const error = new Error(name);
  error.name = name;
  return error;
}

function fakeFolder(name: string, tree: Tree, state: { permission: PermissionState; gone?: boolean }): DirectoryHandleLike {
  const folder: DirectoryHandleLike = {
    kind: "directory",
    name,
    async *entries() {
      if (state.gone) throw domError("NotFoundError");
      if (state.permission !== "granted") throw domError("NotAllowedError");
      for (const [child, value] of Object.entries(tree)) {
        yield [child, typeof value === "string" ? fakeFile(child, value) : fakeFolder(child, value, state)];
      }
    },
    async getDirectoryHandle(child) {
      const value = tree[child];
      if (!value || typeof value === "string") throw new DOMException("missing", "NotFoundError");
      return fakeFolder(child, value, state);
    },
    async getFileHandle(child) {
      const value = tree[child];
      if (typeof value !== "string") throw new DOMException("missing", "NotFoundError");
      return fakeFile(child, value);
    },
    async queryPermission() {
      return state.permission;
    },
    async requestPermission() {
      return state.permission;
    },
  };
  return folder;
}

function fakeFile(name: string, text: string): FileHandleLike {
  return { kind: "file", name, getFile: async () => new File([text], name) };
}

const TREE: Tree = {
  "Start Here.html": "<a href='ABC%20101/packets/a.pdf'>a</a>",
  ".DS_Store": "x",
  "ABC 101": { packets: { "a.pdf": "%PDF-1.4", Slides: { "s1.pdf": "%PDF" } } },
  Archive: { "OLD 110": { packets: { "b.pdf": "%PDF" } } },
};

function deps(overrides: Partial<SchoolStoreDeps> = {}): SchoolStoreDeps {
  return {
    pickFolder: null,
    loadRemembered: async () => null,
    remember: async () => undefined,
    forget: async () => undefined,
    canChooseForVisit: false,
    now: () => new Date("2027-01-10T15:00:00Z"),
    ...overrides,
  };
}

describe("handleSource", () => {
  it("lists every file and folder, skipping system files, and reads files by path", async () => {
    const source = handleSource(fakeFolder("School", TREE, { permission: "granted" }));
    const { entries, truncated } = await source.list();
    expect(truncated).toBe(false);
    expect(entries.map((entry) => `${entry.kind[0]}:${entry.path}`).sort()).toEqual([
      "d:ABC 101",
      "d:ABC 101/packets",
      "d:ABC 101/packets/Slides",
      "d:Archive",
      "d:Archive/OLD 110",
      "d:Archive/OLD 110/packets",
      "f:ABC 101/packets/Slides/s1.pdf",
      "f:ABC 101/packets/a.pdf",
      "f:Archive/OLD 110/packets/b.pdf",
      "f:Start Here.html",
    ]);
    expect(await (await source.getFile("ABC 101/packets/a.pdf")).text()).toBe("%PDF-1.4");
    await expect(source.getFile("ABC 101/packets/gone.pdf")).rejects.toMatchObject({ name: "NotFoundError" });
  });

  it("stops at the limits and says so", async () => {
    const source = handleSource(fakeFolder("School", TREE, { permission: "granted" }), { maxEntries: 3, maxDepth: 10 });
    const { entries, truncated } = await source.list();
    expect(truncated).toBe(true);
    expect(entries.length).toBeLessThanOrEqual(3);
  });
});

describe("filesSource", () => {
  it("uses the paths a folder input gives, without the folder's own name", async () => {
    const file = (path: string) => Object.assign(new File(["x"], path.split("/").pop()!), { webkitRelativePath: path });
    const source = filesSource([file("School/ABC 101/packets/a.pdf"), file("School/.DS_Store"), file("School/Start Here.html")]);
    expect(source.name).toBe("School");
    expect(source.kind).toBe("this-visit");
    const { entries } = await source.list();
    expect(entries.map((entry) => entry.path).sort()).toEqual([
      "ABC 101",
      "ABC 101/packets",
      "ABC 101/packets/a.pdf",
      "Start Here.html",
    ]);
    await expect(source.getFile("nope.pdf")).rejects.toMatchObject({ name: "NotFoundError" });
  });
});

describe("createSchoolStore", () => {
  it("says plainly when the browser can't read folders at all", async () => {
    const store = createSchoolStore(deps());
    await store.start();
    expect(store.getSnapshot().status).toBe("unsupported");
  });

  it("offers a one-visit folder where only a folder input works", async () => {
    const store = createSchoolStore(deps({ canChooseForVisit: true }));
    await store.start();
    expect(store.getSnapshot().status).toBe("none");
    const file = Object.assign(new File(["x"], "a.pdf"), { webkitRelativePath: "School/ABC 101/packets/a.pdf" });
    expect(await store.chooseForVisit([file])).toBe(true);
    expect(store.getSnapshot()).toMatchObject({ status: "ready", sourceKind: "this-visit", folderName: "School" });
    expect(store.getSnapshot().catalog?.courses.map((course) => course.code)).toEqual(["ABC 101"]);
  });

  it("connects a picked folder, remembers it and builds the catalog from what is really there", async () => {
    const remember = vi.fn(async () => undefined);
    const folder = fakeFolder("School", TREE, { permission: "granted" });
    const store = createSchoolStore(deps({ pickFolder: async () => folder, remember }));
    await store.start();
    expect(store.getSnapshot().status).toBe("none");
    expect(await store.connect()).toBe(true);
    expect(remember).toHaveBeenCalledWith(folder);
    const snapshot = store.getSnapshot();
    expect(snapshot).toMatchObject({ status: "ready", folderName: "School", sourceKind: "remembered", readAt: "2027-01-10T15:00:00.000Z" });
    expect(snapshot.catalog?.courses.map((course) => [course.code, course.archived])).toEqual([
      ["ABC 101", false],
      ["OLD 110", true],
    ]);
    expect(await (await store.getFile("Archive/OLD 110/packets/b.pdf")).text()).toBe("%PDF");
  });

  it("does nothing when the picker is cancelled", async () => {
    const store = createSchoolStore(deps({ pickFolder: async () => Promise.reject(domError("AbortError")) }));
    await store.start();
    expect(await store.connect()).toBe(false);
    expect(store.getSnapshot()).toMatchObject({ status: "none", message: null });
  });

  it("reads a remembered folder straight away when the browser still allows it", async () => {
    const folder = fakeFolder("School", TREE, { permission: "granted" });
    const store = createSchoolStore(deps({ pickFolder: async () => folder, loadRemembered: async () => folder }));
    await store.start();
    expect(store.getSnapshot().status).toBe("ready");
  });

  it("asks for one click when the browser wants permission again, then reads", async () => {
    const state = { permission: "prompt" as PermissionState };
    const folder = fakeFolder("School", TREE, state);
    folder.requestPermission = async () => {
      state.permission = "granted";
      return "granted";
    };
    const store = createSchoolStore(deps({ pickFolder: async () => folder, loadRemembered: async () => folder }));
    await store.start();
    expect(store.getSnapshot()).toMatchObject({ status: "needs-permission", folderName: "School", catalog: null });
    expect(await store.allow()).toBe(true);
    expect(store.getSnapshot().status).toBe("ready");
  });

  it("keeps asking, with a reason, when permission is refused", async () => {
    const folder = fakeFolder("School", TREE, { permission: "denied" });
    const store = createSchoolStore(deps({ pickFolder: async () => folder, loadRemembered: async () => folder }));
    await store.start();
    expect(await store.allow()).toBe(false);
    expect(store.getSnapshot().status).toBe("needs-permission");
    expect(store.getSnapshot().message).toMatch(/didn't allow/);
  });

  it("says the folder is missing when it was moved, and recovers when it is back", async () => {
    const state = { permission: "granted" as PermissionState, gone: false };
    const folder = fakeFolder("School", TREE, state);
    const store = createSchoolStore(deps({ pickFolder: async () => folder, loadRemembered: async () => folder }));
    await store.start();
    state.gone = true;
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ status: "missing", catalog: null });
    expect(store.getSnapshot().message).toMatch(/moved, renamed or deleted/);
    state.gone = false;
    await store.refresh();
    expect(store.getSnapshot().status).toBe("ready");
  });

  it("forgets the folder without touching it", async () => {
    const forget = vi.fn(async () => undefined);
    const folder = fakeFolder("School", TREE, { permission: "granted" });
    const store = createSchoolStore(deps({ pickFolder: async () => folder, loadRemembered: async () => folder, forget }));
    await store.start();
    await store.disconnect();
    expect(forget).toHaveBeenCalled();
    expect(store.getSnapshot()).toMatchObject({ status: "none", catalog: null, folderName: null });
    await expect(store.getFile("Start Here.html")).rejects.toThrow(/No folder/);
  });
});
