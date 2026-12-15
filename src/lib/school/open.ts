// Opening a file from the connected folder. The file is read in place and
// handed to the browser as a local object URL: PDFs, text, pictures and
// video open in their own tab, HTML pages open in the Life OS viewer, and
// anything a browser can't show (Word, PowerPoint…) is offered as a download
// of that one file. The path travels after the "#", so it never reaches the
// server.
import { baseName, fileKind, viewType } from "./paths";

export const VIEWER_PATH = "/academics/open";

export function viewerHref(path: string, fragment = ""): string {
  const params = new URLSearchParams({ path });
  if (fragment) params.set("at", fragment);
  return `${VIEWER_PATH}#${params.toString()}`;
}

export function readViewerHash(hash: string): { path: string; fragment: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const path = params.get("path");
  return path ? { path, fragment: params.get("at") ?? "" } : null;
}

export type OpenOutcome = "opened" | "downloaded" | "viewer" | "failed";

type Opener = {
  getFile(path: string): Promise<File>;
  /** Called when the file can't be read, with a sentence to show. */
  onError(message: string): void;
  /**
   * Shows a page of the folder in this tab instead of a new one. A folder
   * opened for this visit only lives in this tab, so a new tab wouldn't have it.
   */
  openPage?: (href: string) => void;
};

/**
 * Open `path` from a click. The tab is opened before the file is read, so
 * the browser's popup blocker sees the click.
 */
export function openSchoolFile(path: string, fragment: string, opener: Opener, target: Window = window): Promise<OpenOutcome> {
  if (fileKind(path) === "html") {
    const href = viewerHref(path, fragment);
    if (opener.openPage) opener.openPage(href);
    else target.open(href, "_blank", "noopener");
    return Promise.resolve("viewer");
  }
  const type = viewType(path);
  const tab = type ? target.open("", "_blank") : null;
  return opener.getFile(path).then(
    (file) => {
      const url = URL.createObjectURL(new Blob([file], { type: type ?? (file.type || "application/octet-stream") }));
      if (type && tab) {
        tab.location.href = fragment ? `${url}#${fragment}` : url;
        return "opened";
      }
      if (type) {
        // The browser blocked the new tab; show it here instead.
        target.location.href = fragment ? `${url}#${fragment}` : url;
        return "opened";
      }
      const link = target.document.createElement("a");
      link.href = url;
      link.download = baseName(path);
      link.rel = "noopener";
      target.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return "downloaded";
    },
    (error: unknown) => {
      tab?.close();
      const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
      opener.onError(
        name === "NotFoundError"
          ? `“${baseName(path)}” isn't where Life OS last saw it. It may have been moved or renamed; the list has been read again.`
          : name === "NotAllowedError"
            ? "The browser stopped Life OS from reading the folder. Allow it again at the top of the page."
            : `Couldn't open “${baseName(path)}”.`,
      );
      return "failed";
    },
  );
}
