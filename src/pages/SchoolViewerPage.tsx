// Shows one of the owner's own HTML pages (such as a "Start Here" page) from
// the connected folder, with its links working: packets open in their own
// tab at the page the link names, other pages open here, anchors scroll.
// The page sits in a sandboxed frame with scripts off, so a file can't reach
// the app, the account or the network.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { FolderStatus } from "@/components/school/FolderStatus";
import { useSchoolFolder } from "@/hooks/useSchoolFolder";
import { openSchoolFile, readViewerHash, viewerHref } from "@/lib/school/open";
import { preparePage, type PreparedPage } from "@/lib/school/page";
import { displayPath, fileKind, resolveLink, stripExtension, viewType } from "@/lib/school/paths";

function scrollToFragment(doc: Document, fragment: string) {
  const target = fragment ? (doc.getElementById(fragment) ?? doc.getElementsByName(fragment)[0] ?? null) : null;
  if (target) target.scrollIntoView();
  else if (!fragment || fragment === "top") doc.defaultView?.scrollTo(0, 0);
}

export default function SchoolViewerPage() {
  const { snapshot, folder } = useSchoolFolder();
  const [target, setTarget] = useState(() => readViewerHash(window.location.hash));
  // What was loaded, and for which file: a result for another file means
  // the current one is still opening.
  const [loaded, setLoaded] = useState<{ path: string; page: PreparedPage | null; problem: string | null } | null>(null);
  const current = loaded && target && loaded.path === target.path ? loaded : null;
  const page = current?.page ?? null;
  const problem = current?.problem ?? null;
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = snapshot.status === "ready";
  // Bumped by "Try again" so the file is read again even if the folder looks the same.
  const [attempt, setAttempt] = useState(0);
  // A folder opened for this visit only lives in this tab: pages it links stay here.
  const sameTabOnly = snapshot.sourceKind === "this-visit";

  useEffect(() => {
    const onHash = () => setTarget(readViewerHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.title = target ? `${stripExtension(target.path)} · Life OS` : "Life OS";
  }, [target]);

  useEffect(() => {
    if (!target || !ready) return;
    let cancelled = false;
    let made: PreparedPage | null = null;
    void (async () => {
      try {
        const file = await folder.getFile(target.path);
        if (fileKind(target.path) !== "html") {
          // Not a page: show the file itself in this tab.
          const url = URL.createObjectURL(new Blob([file], { type: viewType(target.path) ?? file.type }));
          window.location.replace(target.fragment ? `${url}#${target.fragment}` : url);
          return;
        }
        made = await preparePage(await file.text(), target.path, (path) => folder.getFile(path));
        if (cancelled) made.objectUrls.forEach((url) => URL.revokeObjectURL(url));
        else setLoaded({ path: target.path, page: made, problem: null });
      } catch (error) {
        if (cancelled) return;
        const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
        setLoaded({
          path: target.path,
          page: null,
          problem:
            name === "NotFoundError"
              ? `“${displayPath(target.path)}” isn't in the folder any more. It may have been moved or renamed.`
              : `Couldn't open “${displayPath(target.path)}”.`,
        });
      }
    })();
    return () => {
      cancelled = true;
      made?.objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [folder, ready, target, attempt]);

  const wireFrame = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc || !target) return;
    const follow = (event: MouseEvent, newTab: boolean) => {
      const element = event.target as Element | null;
      const anchor = element && typeof element.closest === "function" ? element.closest("a[href]") : null;
      if (!anchor) return;
      event.preventDefault();
      const link = resolveLink(target.path, anchor.getAttribute("href") ?? "");
      switch (link.kind) {
        case "same-page":
          scrollToFragment(doc, link.fragment);
          return;
        case "file":
          if (fileKind(link.path) === "html" && (!newTab || sameTabOnly)) {
            window.location.hash = viewerHref(link.path, link.fragment).split("#")[1];
          } else if (fileKind(link.path) === "html") {
            window.open(viewerHref(link.path, link.fragment), "_blank", "noopener");
          } else {
            void openSchoolFile(link.path, link.fragment, {
              getFile: (path) => folder.getFile(path),
              onError: (message) => toast.error(message),
            });
          }
          return;
        case "web":
          window.open(link.url, "_blank", "noopener,noreferrer");
          return;
        case "outside":
          toast.error("That link points outside the folder you connected, so Life OS can't open it.");
          return;
        case "blocked":
          toast.error("Life OS doesn't follow that kind of link from a file.");
          return;
      }
    };
    doc.addEventListener("click", (event) => follow(event, event.metaKey || event.ctrlKey || event.shiftKey), true);
    doc.addEventListener("auxclick", (event) => {
      if (event.button === 1) follow(event, true);
    }, true);
    if (target.fragment) scrollToFragment(doc, target.fragment);
  }, [folder, sameTabOnly, target]);

  const notes: string[] = [];
  if (page?.hasScripts) notes.push("This page has scripts, which Life OS doesn't run from your files, so parts of it may not work here.");
  if (page && page.missing.length > 0) notes.push(`Not in the folder: ${page.missing.slice(0, 3).map(displayPath).join(", ")}${page.missing.length > 3 ? "…" : ""}`);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 text-sm">
        <Link to="/academics" className="font-medium text-primary">
          ← Academics
        </Link>
        <span className="truncate text-muted-foreground">
          {snapshot.folderName ? `${snapshot.folderName} › ` : ""}
          {target ? displayPath(target.path) : ""}
        </span>
        {notes.map((note) => (
          <span key={note} className="w-full text-xs status-yellow">
            {note}
          </span>
        ))}
      </header>
      {!target ? (
        <p className="p-6 text-sm text-muted-foreground">There's nothing to open here. Go back to Academics and pick a page.</p>
      ) : !ready ? (
        <div className="p-6">
          <FolderStatus snapshot={snapshot} folder={folder} now={new Date()} />
        </div>
      ) : problem ? (
        <div className="space-y-3 p-6">
          <p className="text-sm status-red">{problem}</p>
          <Link to="/academics" className="text-sm font-medium text-primary">
            Back to Academics
          </Link>
          <button
            type="button"
            className="ml-4 text-sm font-medium text-primary"
            onClick={() => {
              void folder.refresh().then(() => setAttempt((n) => n + 1));
            }}
          >
            Try again
          </button>
        </div>
      ) : page ? (
        <iframe
          key={target.path}
          ref={frame}
          title={stripExtension(target.path)}
          sandbox="allow-same-origin"
          srcDoc={page.html}
          onLoad={wireFrame}
          className="w-full flex-1 border-0 bg-white"
          style={{ minHeight: "calc(100vh - 3rem)" }}
        />
      ) : (
        <p className="p-6 text-sm text-muted-foreground">Opening…</p>
      )}
    </div>
  );
}
