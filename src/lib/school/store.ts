// The connected folder as the app sees it: whether one is connected, whether
// the browser will let Life OS read it right now, and what is in it. Every
// state the page shows comes from here, so nothing claims a folder works
// before its files were actually listed.
import { buildCatalog, type FolderEntry, type SchoolCatalog } from "./catalog";
import { filesSource, handleSource, type DirectoryHandleLike, type SchoolSource } from "./source";

export type SchoolStatus =
  /** Looking for a folder this browser remembers. */
  | "starting"
  /** This browser can't read folders on the computer (phones, tablets). */
  | "unsupported"
  /** Nothing connected yet. */
  | "none"
  /** Remembered, but the browser wants one click before Life OS reads it. */
  | "needs-permission"
  /** Listing the files for the first time. */
  | "reading"
  /** Listed; the catalog below is what is really there. */
  | "ready"
  /** The remembered folder was moved, renamed or deleted. */
  | "missing"
  | "error";

export type SchoolSnapshot = {
  status: SchoolStatus;
  folderName: string | null;
  sourceKind: SchoolSource["kind"] | null;
  entries: FolderEntry[];
  catalog: SchoolCatalog | null;
  truncated: boolean;
  readAt: string | null;
  message: string | null;
  /** The browser can remember a folder (Chrome or Edge on a computer). */
  canRemember: boolean;
  /** The browser can open a folder for one visit (other desktop browsers). */
  canChooseForVisit: boolean;
};

export type SchoolStoreDeps = {
  /** Opens the system folder picker; null when the browser has none. */
  pickFolder: (() => Promise<DirectoryHandleLike>) | null;
  loadRemembered(): Promise<DirectoryHandleLike | null>;
  remember(handle: DirectoryHandleLike): Promise<void>;
  forget(): Promise<void>;
  canChooseForVisit: boolean;
  now?: () => Date;
};

function errorName(error: unknown): string {
  return error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong reading the folder.";
}

export function createSchoolStore(deps: SchoolStoreDeps) {
  const now = deps.now ?? (() => new Date());
  const idle: SchoolSnapshot = {
    status: "starting",
    folderName: null,
    sourceKind: null,
    entries: [],
    catalog: null,
    truncated: false,
    readAt: null,
    message: null,
    canRemember: deps.pickFolder !== null,
    canChooseForVisit: deps.canChooseForVisit,
  };
  const nothingConnected = (): SchoolStatus =>
    deps.pickFolder || deps.canChooseForVisit ? "none" : "unsupported";

  let snapshot = idle;
  let source: SchoolSource | null = null;
  let handle: DirectoryHandleLike | null = null;
  let started: Promise<void> | null = null;
  let reads = 0;
  const listeners = new Set<() => void>();

  function set(patch: Partial<SchoolSnapshot>) {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }

  async function read(next: SchoolSource): Promise<void> {
    source = next;
    const ticket = ++reads;
    const sameFolder = snapshot.status === "ready" && snapshot.folderName === next.name;
    set({
      status: sameFolder ? "ready" : "reading",
      folderName: next.name,
      sourceKind: next.kind,
      message: null,
    });
    try {
      const { entries, truncated } = await next.list();
      if (ticket !== reads) return;
      set({
        status: "ready",
        entries,
        truncated,
        catalog: buildCatalog(entries),
        readAt: now().toISOString(),
        message: null,
      });
    } catch (error) {
      if (ticket !== reads) return;
      const name = errorName(error);
      if (name === "NotFoundError") {
        set({
          status: "missing",
          entries: [],
          catalog: null,
          message: `Life OS can't find “${next.name}” where it was. It may have been moved, renamed or deleted.`,
        });
      } else if (name === "NotAllowedError" || name === "SecurityError") {
        set({ status: "needs-permission", entries: [], catalog: null, message: null });
      } else {
        set({ status: "error", message: errorText(error) });
      }
    }
  }

  async function startOnce(): Promise<void> {
    if (!deps.pickFolder) {
      set({ status: nothingConnected() });
      return;
    }
    let remembered: DirectoryHandleLike | null = null;
    try {
      remembered = await deps.loadRemembered();
    } catch {
      remembered = null;
    }
    if (!remembered) {
      set({ status: "none" });
      return;
    }
    handle = remembered;
    let state: PermissionState = "granted";
    try {
      state = remembered.queryPermission ? await remembered.queryPermission({ mode: "read" }) : "granted";
    } catch (error) {
      set({ status: "error", folderName: remembered.name, message: errorText(error) });
      return;
    }
    if (state === "granted") await read(handleSource(remembered));
    else set({ status: "needs-permission", folderName: remembered.name, sourceKind: "remembered" });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Safe to call from every page; the work happens once. */
    start(): Promise<void> {
      started ??= startOnce();
      return started;
    },
    /** Show the folder picker and read the chosen folder. Call from a click. */
    async connect(): Promise<boolean> {
      if (!deps.pickFolder) return false;
      let picked: DirectoryHandleLike;
      try {
        picked = await deps.pickFolder();
      } catch (error) {
        if (errorName(error) !== "AbortError") set({ message: errorText(error) });
        return false;
      }
      handle = picked;
      let remembered = true;
      try {
        await deps.remember(picked);
      } catch {
        remembered = false;
      }
      await read(handleSource(picked));
      if (!remembered && snapshot.status === "ready") {
        set({ message: "This browser wouldn't remember the folder, so you'll be asked for it again next time." });
      }
      return snapshot.status === "ready";
    },
    /** Ask the browser to allow reading the remembered folder. Call from a click. */
    async allow(): Promise<boolean> {
      if (!handle) return false;
      let state: PermissionState = "granted";
      try {
        state = handle.requestPermission ? await handle.requestPermission({ mode: "read" }) : "granted";
      } catch (error) {
        set({ message: errorText(error) });
        return false;
      }
      if (state !== "granted") {
        set({
          status: "needs-permission",
          message: "The browser didn't allow it. Click Allow again, or choose the folder again.",
        });
        return false;
      }
      await read(handleSource(handle));
      return snapshot.status === "ready";
    },
    /** A folder from <input webkitdirectory>, readable until the tab closes. */
    async chooseForVisit(files: ArrayLike<File>): Promise<boolean> {
      if (files.length === 0) return false;
      handle = null;
      await read(filesSource(files));
      return snapshot.status === "ready";
    },
    /** Read the folder again, to pick up files added in Finder. */
    async refresh(): Promise<void> {
      if (!source || snapshot.status === "reading" || snapshot.status === "needs-permission") return;
      await read(source);
    },
    /** Forget the folder in this browser. The files themselves are untouched. */
    async disconnect(): Promise<void> {
      reads += 1;
      source = null;
      handle = null;
      try {
        await deps.forget();
      } catch {
        // Nothing to undo: the page stops using the folder either way.
      }
      set({ ...idle, status: nothingConnected() });
    },
    async getFile(path: string): Promise<File> {
      if (!source) throw new Error("No folder is connected.");
      return source.getFile(path);
    },
  };
}

export type SchoolStore = ReturnType<typeof createSchoolStore>;
