// What Life OS understands about the connected folder, worked out from the
// folder itself every time it is read: no course list to keep up to date.
//
// - A course folder is one named like a course code ("BIO 101", "MATH-220")
//   or one that holds a "packets" folder. The same course can live in several
//   places (a working folder at the top, packets in a term folder…); all of
//   them show up under that course.
// - A course folder inside any folder whose name contains "archive" is
//   archived. Moving a course into the archive in Finder is the whole
//   process; nothing else needs updating.
// - HTML pages near the top of the folder (a "Start Here" page) are entry
//   points and open with their links intact.
import {
  baseName,
  compareNames,
  fileKind,
  isHiddenName,
  parentPath,
  splitPath,
  stripExtension,
} from "./paths";

export type FolderEntry = { path: string; kind: "file" | "directory" };

export type CourseLocation = {
  /** The course folder, relative to the connected folder. */
  path: string;
  /** The folder it sits in: "" when it is at the top. */
  shelf: string;
  archived: boolean;
};

export type Course = {
  /** "BIO 101", or the folder's own name for a course without a code. */
  code: string;
  locations: CourseLocation[];
  /** Pages (HTML) inside the course's folders. */
  pages: EntryPage[];
  /** Files elsewhere in the folder whose names start with the course code. */
  looseFiles: string[];
  archived: boolean;
};

export type EntryPage = { path: string; label: string; archived: boolean };

export type SchoolCatalog = {
  courses: Course[];
  /** Pages near the top of the folder, outside any course. */
  pages: EntryPage[];
  fileCount: number;
  folderCount: number;
};

export type TreeNode = {
  name: string;
  path: string;
  kind: "file" | "directory";
  children: TreeNode[];
};

const CODE = /^([A-Za-z]{2,5})[ _-]?([1-9]\d{2}[A-Za-z]?)(?=$|[\s_.+-])/;
// Words that look like a subject in front of a number but aren't courses.
const NOT_SUBJECTS = new Set(["ROOM", "PAGE", "PAGES", "UNIT", "PART", "WEEK", "DAY", "YEAR", "CH", "CHAP", "SEC", "STEP", "AM", "PM"]);

/** "bio-101 notes" gives "BIO 101"; names that aren't course codes give null. */
export function courseCodeOf(name: string): string | null {
  const match = name.trim().match(CODE);
  if (!match || NOT_SUBJECTS.has(match[1].toUpperCase())) return null;
  return `${match[1].toUpperCase()} ${match[2].toUpperCase()}`;
}

export function isArchivePath(path: string): boolean {
  return splitPath(path).some((segment) => /archiv/i.test(segment));
}

function isPacketsFolder(name: string): boolean {
  return /^packets?$/i.test(name.trim());
}

function within(path: string, folder: string): boolean {
  return folder === "" || path.startsWith(`${folder}/`);
}

function depthBelow(path: string, folder: string): number {
  return splitPath(path).length - splitPath(folder).length;
}

function pageLabel(path: string): string {
  const parent = parentPath(path);
  const name = stripExtension(path);
  return parent ? `${baseName(parent)} · ${name}` : name;
}

function keyOf(code: string): string {
  return code.toLowerCase();
}

export function buildCatalog(entries: readonly FolderEntry[]): SchoolCatalog {
  const visible = entries.filter((entry) => !splitPath(entry.path).some(isHiddenName));
  const folders = visible.filter((entry) => entry.kind === "directory").map((entry) => entry.path);
  const files = visible.filter((entry) => entry.kind === "file").map((entry) => entry.path);

  const holdsPackets = new Set<string>();
  for (const folder of folders) {
    if (isPacketsFolder(baseName(folder))) {
      const parent = parentPath(folder);
      if (parent) holdsPackets.add(parent);
    }
  }

  // Shallow folders first, so the folders inside a course aren't courses too.
  const byDepth = [...folders].sort(
    (a, b) => splitPath(a).length - splitPath(b).length || compareNames(a, b),
  );
  const courseFolders: { path: string; code: string }[] = [];
  for (const folder of byDepth) {
    if (courseFolders.some((course) => within(folder, course.path))) continue;
    const name = baseName(folder);
    const code = courseCodeOf(name) ?? (holdsPackets.has(folder) ? name.trim() : null);
    if (code) courseFolders.push({ path: folder, code });
  }
  const insideCourse = (path: string) => courseFolders.some((course) => within(path, course.path));

  const courses = new Map<string, Course>();
  for (const folder of courseFolders) {
    const key = keyOf(folder.code);
    const course =
      courses.get(key) ?? { code: folder.code, locations: [], pages: [], looseFiles: [], archived: false };
    const shelf = parentPath(folder.path);
    course.locations.push({ path: folder.path, shelf, archived: isArchivePath(shelf) });
    courses.set(key, course);
  }

  for (const path of files) {
    if (fileKind(path) === "html") {
      const home = courseFolders.find((course) => within(path, course.path));
      if (home && depthBelow(path, home.path) <= 2) {
        courses.get(keyOf(home.code))?.pages.push({
          path,
          label: pageLabel(path),
          archived: isArchivePath(parentPath(home.path)),
        });
      }
    }
    if (!insideCourse(path)) {
      const code = courseCodeOf(baseName(path));
      const course = code ? courses.get(keyOf(code)) : undefined;
      if (course) course.looseFiles.push(path);
    }
  }

  const list = [...courses.values()].map((course) => {
    const archivedSomewhere = course.locations.some((location) => location.archived);
    const currentShelf = course.locations.some((location) => !location.archived && location.shelf !== "");
    const locations = [...course.locations].sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        Number(a.shelf === "") - Number(b.shelf === "") ||
        compareNames(a.path, b.path),
    );
    return {
      ...course,
      locations,
      pages: course.pages.sort((a, b) => compareNames(a.path, b.path)),
      looseFiles: course.looseFiles.sort(compareNames),
      archived: archivedSomewhere && !currentShelf,
    };
  });
  list.sort((a, b) => Number(a.archived) - Number(b.archived) || compareNames(a.code, b.code));

  const pages = files
    .filter((path) => fileKind(path) === "html" && splitPath(path).length <= 2 && !insideCourse(path))
    .map((path) => ({ path, label: pageLabel(path), archived: isArchivePath(parentPath(path)) }))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || compareNames(a.path, b.path));

  return { courses: list, pages, fileCount: files.length, folderCount: folders.length };
}

/** The files and folders inside `folder`, files first, in Finder order. */
export function folderTree(entries: readonly FolderEntry[], folder: string): TreeNode[] {
  const root: TreeNode = { name: baseName(folder), path: folder, kind: "directory", children: [] };
  const nodes = new Map<string, TreeNode>([[folder, root]]);
  const inside = entries
    .filter((entry) => within(entry.path, folder) && entry.path !== folder)
    .filter((entry) => !splitPath(entry.path).some(isHiddenName))
    .sort((a, b) => splitPath(a.path).length - splitPath(b.path).length);

  const ensureFolder = (path: string): TreeNode => {
    const existing = nodes.get(path);
    if (existing) return existing;
    const node: TreeNode = { name: baseName(path), path, kind: "directory", children: [] };
    nodes.set(path, node);
    ensureFolder(parentPath(path)).children.push(node);
    return node;
  };

  for (const entry of inside) {
    if (entry.kind === "directory") {
      ensureFolder(entry.path);
    } else {
      ensureFolder(parentPath(entry.path)).children.push({
        name: baseName(entry.path),
        path: entry.path,
        kind: "file",
        children: [],
      });
    }
  }

  const sortTree = (node: TreeNode) => {
    node.children.sort(
      (a, b) => Number(a.kind === "directory") - Number(b.kind === "directory") || compareNames(a.name, b.name),
    );
    node.children.forEach(sortTree);
  };
  sortTree(root);
  return root.children;
}

export function countFiles(nodes: readonly TreeNode[]): number {
  return nodes.reduce((sum, node) => sum + (node.kind === "file" ? 1 : countFiles(node.children)), 0);
}

/** The course a code points at: exact match, or "MCAT" for the one "MCAT …" course. */
export function findCourse(catalog: SchoolCatalog | null, code: string): Course | null {
  if (!catalog) return null;
  const wanted = code.trim().toLowerCase();
  const exact = catalog.courses.find((course) => course.code.toLowerCase() === wanted);
  if (exact) return exact;
  const prefixed = catalog.courses.filter((course) => course.code.toLowerCase().split(" ")[0] === wanted);
  return prefixed.length === 1 ? prefixed[0] : null;
}
