// A course's files exactly as they sit in the connected folder: every place
// the course lives, its folders in Finder order, and one click to open a
// file. Folders with many files start closed, the way Finder lists them.
import { countFiles, folderTree, type Course, type SchoolCatalog, type TreeNode } from "@/lib/school/catalog";
import { useSchoolFileOpener } from "@/hooks/useSchoolFolder";
import { baseName, displayPath, fileKind, parentPath, viewType } from "@/lib/school/paths";
import type { SchoolSnapshot, SchoolStore } from "@/lib/school/store";

function hint(path: string): string {
  if (fileKind(path) === "html") return "page";
  return viewType(path) ? "" : "download";
}

function FileButton({ path, label, open }: { path: string; label?: string; open: (path: string) => void }) {
  const note = hint(path);
  return (
    <button
      type="button"
      className="text-left text-sm text-primary underline-offset-2 hover:underline break-words"
      onClick={() => open(path)}
      title={displayPath(path)}
    >
      {label ?? baseName(path)}
      {note ? <span className="ml-1 text-xs text-muted-foreground">· {note}</span> : null}
    </button>
  );
}

function Tree({ nodes, open, depth }: { nodes: TreeNode[]; open: (path: string) => void; depth: number }) {
  return (
    <ul className={depth === 0 ? "space-y-1" : "mt-1 space-y-1 border-l border-border pl-3"}>
      {nodes.map((node) =>
        node.kind === "file" ? (
          <li key={node.path}>
            <FileButton path={node.path} open={open} />
          </li>
        ) : (
          <li key={node.path}>
            <details open={countFiles(node.children) <= 8}>
              <summary className="cursor-pointer text-sm text-foreground">
                {node.name} <span className="text-xs text-muted-foreground">({countFiles(node.children)})</span>
              </summary>
              <Tree nodes={node.children} open={open} depth={depth + 1} />
            </details>
          </li>
        ),
      )}
    </ul>
  );
}

/** The folder's own Start Here page for a location, if it has one. */
function shelfPages(catalog: SchoolCatalog, shelf: string) {
  return catalog.pages.filter((page) => parentPath(page.path) === shelf && shelf !== "");
}

export function CourseMaterials({
  course,
  snapshot,
  folder,
}: {
  course: Course;
  snapshot: SchoolSnapshot;
  folder: SchoolStore;
}) {
  const open = useSchoolFileOpener(snapshot, folder);
  const catalog = snapshot.catalog;
  if (!catalog) return null;
  return (
    <div className="space-y-4">
      {course.locations.map((location) => {
        const nodes = folderTree(snapshot.entries, location.path);
        const pages = [...shelfPages(catalog, location.shelf), ...course.pages.filter((page) => page.path.startsWith(`${location.path}/`))];
        return (
          <section key={location.path} aria-label={`Files in ${displayPath(location.path)}`}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {location.shelf ? displayPath(location.path) : `${baseName(location.path)} (top of ${snapshot.folderName ?? "folder"})`}
              {location.archived ? " · archived" : ""}
            </h4>
            {pages.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {pages.map((page) => (
                  <FileButton key={page.path} path={page.path} label={page.label} open={(path) => void open(path)} />
                ))}
              </div>
            ) : null}
            <div className="mt-2">
              {nodes.length > 0 ? (
                <Tree nodes={nodes} open={(path) => void open(path)} depth={0} />
              ) : (
                <p className="text-sm text-muted-foreground">This folder is empty.</p>
              )}
            </div>
          </section>
        );
      })}
      {course.looseFiles.length > 0 ? (
        <section aria-label="Elsewhere in the folder">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Elsewhere in the folder</h4>
          <ul className="mt-2 space-y-1">
            {course.looseFiles.map((path) => (
              <li key={path}>
                <FileButton path={path} label={displayPath(path)} open={(target) => void open(target)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
