// Non-visual helpers for showing course files: opening one from a click,
// and the file names a study chat should know about.
import { toast } from "sonner";
import { folderTree, type Course, type TreeNode } from "@/lib/school/catalog";
import { openSchoolFile } from "@/lib/school/open";
import type { SchoolSnapshot, SchoolStore } from "@/lib/school/store";

/**
 * Opens a file from a click. Pass `openPage` (a same-tab navigation) when the
 * folder was opened for this visit only: pages then open in this tab, where
 * the folder is.
 */
export function fileOpener(folder: SchoolStore, openPage?: (href: string) => void) {
  return (path: string, fragment = "") =>
    openSchoolFile(path, fragment, {
      getFile: (target) => folder.getFile(target),
      onError: (message) => {
        toast.error(message);
        void folder.refresh();
      },
      openPage,
    });
}

/** File names a chat should know about: the course's files, packets first. */
export function courseFileNames(course: Course, snapshot: SchoolSnapshot): string[] {
  const names: string[] = [];
  for (const location of course.locations) {
    const walk = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.kind === "file") names.push(node.name);
        else walk(node.children);
      }
    };
    walk(folderTree(snapshot.entries, location.path));
  }
  return [...new Set(names)];
}

/** One line for places below the folder status: why the files aren't listed. */
export function folderHint(snapshot: SchoolSnapshot): string {
  switch (snapshot.status) {
    case "starting":
    case "reading":
      return "Reading the course folder…";
    case "unsupported":
      return "This browser can't open the course folder. Open Life OS in Chrome or Edge on the computer that has it.";
    case "none":
      return "Choose your course folder at the top of the page to see these files.";
    case "needs-permission":
      return `Allow Life OS to read “${snapshot.folderName ?? "your folder"}” at the top of the page to see these files.`;
    case "missing":
    case "error":
      return snapshot.message ?? "Life OS can't read the course folder right now.";
    case "ready":
      return "";
  }
}
