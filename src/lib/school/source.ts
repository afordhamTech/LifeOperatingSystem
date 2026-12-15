// Where the files come from. Either a folder this browser remembers (the
// File System Access API in Chrome and Edge on a computer), or a folder
// chosen with a plain folder input for this visit only (other desktop
// browsers). Both read the files where they are; nothing is copied or
// uploaded.
import { isHiddenName, splitPath } from "./paths";
import type { FolderEntry } from "./catalog";

export type PermissionMode = { mode?: "read" | "readwrite" };

export type FileHandleLike = {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
};

export type DirectoryHandleLike = {
  kind: "directory";
  name: string;
  entries(): AsyncIterable<[string, DirectoryHandleLike | FileHandleLike]>;
  getDirectoryHandle(name: string): Promise<DirectoryHandleLike>;
  getFileHandle(name: string): Promise<FileHandleLike>;
  queryPermission?(descriptor?: PermissionMode): Promise<PermissionState>;
  requestPermission?(descriptor?: PermissionMode): Promise<PermissionState>;
};

export type ListResult = { entries: FolderEntry[]; truncated: boolean };

export type SchoolSource = {
  /** The connected folder's own name, such as "School". */
  name: string;
  /** "remembered" survives a reload; "this-visit" has to be chosen again. */
  kind: "remembered" | "this-visit";
  list(): Promise<ListResult>;
  getFile(path: string): Promise<File>;
};

export const MAX_ENTRIES = 20_000;
export const MAX_DEPTH = 10;

export class FileNotFoundError extends Error {
  constructor(path: string) {
    super(`“${path}” isn't in the folder any more.`);
    this.name = "NotFoundError";
  }
}

export function handleSource(root: DirectoryHandleLike, limits = { maxEntries: MAX_ENTRIES, maxDepth: MAX_DEPTH }): SchoolSource {
  return {
    name: root.name,
    kind: "remembered",
    async list() {
      const entries: FolderEntry[] = [];
      let truncated = false;
      const walk = async (folder: DirectoryHandleLike, prefix: string, depth: number): Promise<void> => {
        const below: Promise<void>[] = [];
        for await (const [name, handle] of folder.entries()) {
          if (isHiddenName(name)) continue;
          if (entries.length >= limits.maxEntries) {
            truncated = true;
            break;
          }
          const path = prefix ? `${prefix}/${name}` : name;
          if (handle.kind === "directory") {
            entries.push({ path, kind: "directory" });
            if (depth < limits.maxDepth) below.push(walk(handle, path, depth + 1));
            else truncated = true;
          } else {
            entries.push({ path, kind: "file" });
          }
        }
        await Promise.all(below);
      };
      await walk(root, "", 1);
      return { entries, truncated };
    },
    async getFile(path) {
      const parts = splitPath(path);
      if (parts.length === 0) throw new FileNotFoundError(path);
      try {
        let folder = root;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
        const file = await folder.getFileHandle(parts[parts.length - 1]);
        return await file.getFile();
      } catch (error) {
        if (error instanceof DOMException && (error.name === "NotFoundError" || error.name === "TypeMismatchError")) {
          throw new FileNotFoundError(path);
        }
        throw error;
      }
    },
  };
}

type RelativeFile = File & { webkitRelativePath?: string };

/** A folder picked with <input type="file" webkitdirectory>, for this visit. */
export function filesSource(files: ArrayLike<RelativeFile>): SchoolSource {
  const byPath = new Map<string, File>();
  const folders = new Set<string>();
  let name = "";
  for (const file of Array.from(files)) {
    const parts = splitPath(file.webkitRelativePath || file.name);
    if (parts.length < 2) continue;
    if (!name) name = parts[0];
    const inner = parts.slice(1);
    if (inner.some(isHiddenName)) continue;
    byPath.set(inner.join("/"), file);
    for (let index = 1; index < inner.length; index += 1) folders.add(inner.slice(0, index).join("/"));
  }
  return {
    name: name || "Folder",
    kind: "this-visit",
    async list() {
      const entries: FolderEntry[] = [
        ...[...folders].map((path) => ({ path, kind: "directory" as const })),
        ...[...byPath.keys()].map((path) => ({ path, kind: "file" as const })),
      ];
      return { entries: entries.slice(0, MAX_ENTRIES), truncated: entries.length > MAX_ENTRIES };
    },
    async getFile(path) {
      const file = byPath.get(splitPath(path).join("/"));
      if (!file) throw new FileNotFoundError(path);
      return file;
    },
  };
}
