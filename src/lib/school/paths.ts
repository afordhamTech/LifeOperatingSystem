// Paths inside the folder the owner connected: names joined with "/",
// relative to that folder and already decoded ("BIO 101/packets/Unit 1.pdf").
// Links inside the owner's own HTML pages are resolved the way a browser
// resolves them next to the file, so pages like "Start Here.html" keep
// working without any change to the files.

export function splitPath(path: string): string[] {
  return path.split("/").filter((part) => part.length > 0 && part !== ".");
}

export function joinPath(...parts: string[]): string {
  return parts.flatMap(splitPath).join("/");
}

export function parentPath(path: string): string {
  const parts = splitPath(path);
  parts.pop();
  return parts.join("/");
}

export function baseName(path: string): string {
  const parts = splitPath(path);
  return parts[parts.length - 1] ?? "";
}

/** Lower-case extension without the dot, or "" when there is none. */
export function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function stripExtension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** "Term/ABC 101/packets" shown as "Term › ABC 101 › packets". */
export function displayPath(path: string): string {
  return splitPath(path).join(" › ");
}

const SYSTEM_FILES = new Set(["thumbs.db", "desktop.ini", "icon\r"]);

/** Files the operating system or Office leave behind, never course material. */
export function isHiddenName(name: string): boolean {
  return name.startsWith(".") || name.startsWith("~$") || SYSTEM_FILES.has(name.toLowerCase());
}

export type FileKind = "html" | "pdf" | "text" | "image" | "video" | "audio" | "other";

const KINDS: Record<string, FileKind> = {
  html: "html",
  htm: "html",
  pdf: "pdf",
  txt: "text",
  md: "text",
  markdown: "text",
  csv: "text",
  tsv: "text",
  json: "text",
  ics: "text",
  log: "text",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  bmp: "image",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
};

export function fileKind(path: string): FileKind {
  return KINDS[extensionOf(path)] ?? "other";
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
};

const MEDIA_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
};

/**
 * The type a browser tab should show the file as, or null when a browser
 * can't show it (Word, PowerPoint, Numbers…) and it has to open in its own
 * app. Text is always shown as plain text, so a CSV or calendar file is read
 * rather than downloaded or imported. HTML never opens as its own tab: it
 * goes through the sandboxed viewer.
 */
export function viewType(path: string): string | null {
  const ext = extensionOf(path);
  const kind = fileKind(path);
  if (kind === "pdf") return "application/pdf";
  if (kind === "text") return "text/plain;charset=utf-8";
  if (kind === "image") return IMAGE_TYPES[ext] ?? null;
  if (kind === "video" || kind === "audio") return MEDIA_TYPES[ext] ?? null;
  return null;
}

export type ResolvedLink =
  /** "#winter": a place on the same page. */
  | { kind: "same-page"; fragment: string }
  /** A file inside the connected folder, with the part after # kept. */
  | { kind: "file"; path: string; fragment: string }
  /** A relative link that climbs above the connected folder. */
  | { kind: "outside"; href: string }
  /** An http(s) address on the web. */
  | { kind: "web"; url: string }
  /** Anything else (javascript:, file:, mailto:…), which the viewer won't follow. */
  | { kind: "blocked"; href: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Resolve a link found in the file at `fromFile` (a path in the folder). */
export function resolveLink(fromFile: string, href: string): ResolvedLink {
  const raw = href.trim();
  if (!raw) return { kind: "same-page", fragment: "" };
  if (raw.startsWith("#")) return { kind: "same-page", fragment: decodeSegment(raw.slice(1)) };
  if (raw.startsWith("//")) return { kind: "web", url: `https:${raw}` };
  if (SCHEME.test(raw)) return /^https?:/i.test(raw) ? { kind: "web", url: raw } : { kind: "blocked", href: raw };
  if (raw.startsWith("/") || raw.startsWith("\\")) return { kind: "outside", href: raw };

  const hashAt = raw.indexOf("#");
  const fragment = hashAt >= 0 ? raw.slice(hashAt + 1) : "";
  let pathPart = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const queryAt = pathPart.indexOf("?");
  if (queryAt >= 0) pathPart = pathPart.slice(0, queryAt);
  if (!pathPart) return { kind: "same-page", fragment: decodeSegment(fragment) };

  const stack = splitPath(parentPath(fromFile));
  for (const piece of pathPart.replace(/\\/g, "/").split("/")) {
    const segment = decodeSegment(piece);
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (stack.length === 0) return { kind: "outside", href: raw };
      stack.pop();
      continue;
    }
    // An encoded slash would smuggle a second level into one name.
    if (segment.includes("/") || segment.includes("\\")) return { kind: "blocked", href: raw };
    stack.push(segment);
  }
  return { kind: "file", path: stack.join("/"), fragment };
}

/** Sort names the way Finder does: "Ch. 2" before "Ch. 10", case ignored. */
export function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}
