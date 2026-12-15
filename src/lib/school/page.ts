// Getting one of the owner's HTML pages (a "Start Here" page) ready to show
// inside Life OS. The page is shown in a sandboxed frame with scripts off,
// so nothing in a file can reach the app or the account. Its own pictures
// and stylesheets are read from the folder next to it; its links are left
// exactly as written and followed by the viewer when clicked.
import { resolveLink, viewType } from "./paths";

export type PreparedPage = {
  html: string;
  /** The page has scripts, which don't run here. */
  hasScripts: boolean;
  /** Pictures or stylesheets the page names that aren't in the folder. */
  missing: string[];
  /** Object URLs made for the page's own files; revoke them when done. */
  objectUrls: string[];
};

// Only the page's own files (as blob: URLs) and inline styles may load:
// nothing from the web, no scripts, no forms.
const POLICY =
  "default-src 'none'; img-src blob: data:; media-src blob: data:; style-src 'unsafe-inline' blob: data:; font-src data:; form-action 'none'; base-uri 'none'";

const MEDIA = "img[src], video[src], audio[src], source[src], track[src], input[type=image][src]";
const EMBEDS = "iframe, frame, object, embed, applet, portal";

export async function preparePage(
  source: string,
  filePath: string,
  readFile: (path: string) => Promise<File>,
): Promise<PreparedPage> {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const missing: string[] = [];
  const objectUrls: string[] = [];

  const scripts = doc.querySelectorAll("script");
  const hasScripts = scripts.length > 0 || doc.querySelector("[onload], [onclick]") !== null;
  scripts.forEach((script) => script.remove());
  doc.querySelectorAll("base, meta[http-equiv]").forEach((element) => element.remove());
  doc.querySelectorAll(EMBEDS).forEach((element) => element.remove());
  doc.querySelectorAll("[srcset]").forEach((element) => element.removeAttribute("srcset"));
  doc.querySelectorAll("link[rel~='icon'], link[rel~='preload'], link[rel~='prefetch'], link[rel~='manifest']").forEach((element) =>
    element.remove(),
  );

  const fileUrl = async (href: string): Promise<string | null> => {
    const link = resolveLink(filePath, href);
    if (link.kind !== "file") return null;
    try {
      const file = await readFile(link.path);
      const type = viewType(link.path) ?? (file.type || "application/octet-stream");
      const url = URL.createObjectURL(new Blob([file], { type }));
      objectUrls.push(url);
      return url;
    } catch {
      missing.push(link.path);
      return null;
    }
  };

  for (const element of Array.from(doc.querySelectorAll(MEDIA))) {
    const src = element.getAttribute("src") ?? "";
    if (src.startsWith("data:")) continue;
    const url = await fileUrl(src);
    if (url) element.setAttribute("src", url);
    else element.removeAttribute("src");
  }

  for (const element of Array.from(doc.querySelectorAll("link[rel~='stylesheet'][href]"))) {
    const href = element.getAttribute("href") ?? "";
    const link = resolveLink(filePath, href);
    if (link.kind !== "file") {
      element.remove();
      continue;
    }
    try {
      const text = await (await readFile(link.path)).text();
      const style = doc.createElement("style");
      style.textContent = text;
      element.replaceWith(style);
    } catch {
      missing.push(link.path);
      element.remove();
    }
  }

  const policy = doc.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", POLICY);
  doc.head.prepend(policy);

  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : "<!DOCTYPE html>";
  return { html: `${doctype}\n${doc.documentElement.outerHTML}`, hasScripts, missing, objectUrls };
}
