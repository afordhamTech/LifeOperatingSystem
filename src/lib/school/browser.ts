// The real browser side of the folder store: Chrome's folder picker, and
// IndexedDB to remember the chosen folder between visits. Only a reference
// to the folder is kept; the files stay where they are and are read on
// demand.
import type { DirectoryHandleLike } from "./source";
import { createSchoolStore } from "./store";

const DB_NAME = "life-os-school";
const STORE = "folder";
const KEY = "school";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options: { id?: string; mode?: "read"; startIn?: string }) => Promise<DirectoryHandleLike>;
};

function folderPicker(): (() => Promise<DirectoryHandleLike>) | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") return null;
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (typeof picker !== "function") return null;
  return () => picker.call(window, { id: "life-os-school", mode: "read", startIn: "downloads" });
}

function folderInputWorks(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  const touchOnly = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return !touchOnly && "webkitdirectory" in document.createElement("input");
}

export const schoolFolder = createSchoolStore({
  pickFolder: folderPicker(),
  loadRemembered: async () => (await withStore<DirectoryHandleLike | undefined>("readonly", (store) => store.get(KEY))) ?? null,
  remember: async (handle) => {
    await withStore("readwrite", (store) => store.put(handle, KEY));
  },
  forget: async () => {
    await withStore("readwrite", (store) => store.delete(KEY));
  },
  canChooseForVisit: folderInputWorks(),
});
