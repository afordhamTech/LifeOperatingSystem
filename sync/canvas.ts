import type { RemoteMaterial } from "./types";

const ORIGIN = "https://merceru.instructure.com";
const COURSES = ORIGIN + "/api/v1/courses";
const REQUEST_LIMIT = 35;
const RESPONSE_LIMIT = 2 * 1024 * 1024;
const DATA_LIMIT = 800_000; // end the batch between pages, before Worker memory pressure

type Row = Record<string, unknown>;
type Course = { id: string; name: string; code: string; term: string | null };
type Batch = {
  items: RemoteMaterial[];
  warnings: string[];
  nextCursor?: string;
};

function object(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function id(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return String(value);
  return typeof value === "string" && /^[1-9]\d{0,24}$/.test(value)
    ? value
    : "";
}
function visible(row: Row) {
  return (
    row.published !== false &&
    !row.hidden_for_user &&
    !row.locked_for_user &&
    !row.hide_from_students &&
    !row.restricted_by_mastery_path &&
    row.workflow_state !== "unpublished" &&
    row.workflow_state !== "deleted"
  );
}

// Keep readable text only. Never persist API-provided download URLs or media signatures.
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function text(raw: unknown, limit = 240) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(?:p|br|div|h[1-6]|li|tr)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z!][^<>]*>/gi, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, key: string) => {
      if (key[0] !== "#") return entities[key.toLowerCase()] ?? whole;
      const n =
        key[1].toLowerCase() === "x"
          ? parseInt(key.slice(2), 16)
          : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)
        ? String.fromCodePoint(n)
        : "";
    })
    .replace(/https?:\/\/[^\s<>]+/gi, "[link]")
    .replace(
      /\b(?:access_token|authorization|verifier|signature|token|api_key|x-amz-signature)\b\s*[=:]\s*(?:bearer\s+)?[^\s&]+/gi,
      "[redacted]"
    )
    .replace(/\bbearer\s+\S+/gi, "[redacted]")
    .replaceAll("\0", "")
    .replace(/[ \t\r]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, limit);
}

function cleanDate(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !/^\d{4}-\d\d-\d\d(?:T|$)/.test(raw) ||
    !Number.isFinite(Date.parse(raw))
  )
    return;
  return raw;
}

// Canvas links are opaque, but credentials must never follow a redirect or leave
// the exact collection. Only the validated query is needed to resume later.
function checkedQuery(raw: string) {
  if (
    raw.length > 2048 ||
    !raw.startsWith("?") ||
    raw.includes("#") ||
    [...new URLSearchParams(raw).keys()].some(k =>
      /token|auth|secret|api.key|signature|verifier|password/i.test(k)
    )
  )
    throw new Error("Invalid Canvas pagination query.");
  return raw;
}
function nextQuery(header: string | null, current: URL) {
  if (!header) return;
  for (const link of header.split(/,(?=\s*<)/)) {
    if (!/;\s*rel\s*=\s*"?next"?(?=\s*;|\s*$)/i.test(link)) continue;
    const target = /<([^>]+)>/.exec(link)?.[1];
    if (!target) break;
    const next = new URL(target, current);
    if (
      next.origin !== ORIGIN ||
      next.pathname !== current.pathname ||
      next.username ||
      next.password ||
      next.hash ||
      next.search === current.search
    )
      throw new Error("Invalid Canvas next link.");
    return checkedQuery(next.search);
  }
}
class Budget extends Error {}
class Throttled extends Error {}
class CanvasError extends Error {}

function reader(token: string, fetcher: typeof fetch) {
  if (!token.trim()) throw new Error("Connect Canvas before syncing.");
  let requests = 0;
  const deadline = Date.now() + 30_000;
  const visited = new Set<string>();
  return async (url: URL) => {
    if (requests >= REQUEST_LIMIT || Date.now() >= deadline) throw new Budget();
    if (visited.has(url.href))
      throw new CanvasError("Canvas pagination repeated.");
    visited.add(url.href);
    requests++;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Math.min(10000, Math.max(1, deadline - Date.now()))
    );
    try {
      const response = await fetcher(url.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Authorization: "Bearer " + token.trim(),
          Accept: "application/json+canvas-string-ids",
        },
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("json") ||
        Number(response.headers.get("content-length")) > RESPONSE_LIMIT ||
        !response.body
      ) {
        await response.body?.cancel();
        if (response.status === 429)
          throw new Throttled("Canvas rate limit reached.");
        throw new CanvasError(
          !response.ok
            ? "Canvas returned HTTP " + response.status + "."
            : "Expected bounded Canvas JSON."
        );
      }
      const stream = response.body.getReader();
      const decoder = new TextDecoder();
      let raw = "",
        bytes = 0;
      for (;;) {
        const part = await stream.read();
        if (part.done) break;
        bytes += part.value.length;
        if (bytes > RESPONSE_LIMIT) {
          await stream.cancel();
          throw new CanvasError("Canvas response exceeded the size limit.");
        }
        raw += decoder.decode(part.value, { stream: true });
      }
      const value: unknown = JSON.parse(raw + decoder.decode());
      let next: string | undefined;
      try {
        next = nextQuery(response.headers.get("Link"), url);
      } catch {
        return { value, next: undefined, badLink: true };
      }
      return { value, next, badLink: false };
    } catch (e) {
      if (e instanceof CanvasError || e instanceof Throttled) throw e;
      throw new CanvasError("Could not read Canvas JSON.");
    } finally {
      clearTimeout(timeout);
    }
  };
}

export async function canvasCourses(
  token: string,
  fetcher = fetch
): Promise<Course[]> {
  const read = reader(token, fetcher);
  const found = new Map<string, Course>();
  let query: string | undefined =
    "?enrollment_type=student&enrollment_state=active&include[]=term&per_page=100";
  do {
    const page = await read(new URL(COURSES + query));
    if (!Array.isArray(page.value) || page.badLink)
      throw new Error("Canvas course list was incomplete.");
    for (const row of page.value) {
      if (
        !object(row) ||
        !visible(row) ||
        !id(row.id) ||
        row.access_restricted_by_date ||
        (row.workflow_state && row.workflow_state !== "available")
      )
        continue;
      // Apply an additional filter when an enrollment list is present. Some
      // restricted responses contain a course ID alone.
      if (
        Array.isArray(row.enrollments) &&
        !row.enrollments.some(
          e =>
            object(e) &&
            ["student", "StudentEnrollment"].includes(String(e.type)) &&
            (!e.enrollment_state || e.enrollment_state === "active")
        )
      )
        continue;
      const code = text(row.course_code, 120);
      const name = text(row.name) || code;
      if (name)
        found.set(id(row.id), {
          id: id(row.id),
          name,
          code: code || name.slice(0, 120),
          term: object(row.term) ? text(row.term.name, 120) || null : null,
        });
    }
    query = page.next;
  } while (query);
  return [...found.values()];
}

const sections = [
  ["syllabus", "", "?include[]=syllabus_body"],
  [
    "announcements",
    "/discussion_topics",
    "?only_announcements=true&per_page=50",
  ],
  ["assignments", "/assignments", "?per_page=50"],
  ["quizzes", "/quizzes", "?per_page=50"],
  ["pages", "/pages", "?include[]=body&per_page=50"],
  ["files", "/files", "?per_page=100"],
  [
    "modules",
    "/modules",
    "?include[]=items&include[]=content_details&per_page=50",
  ],
] as const;
type Section = (typeof sections)[number][0];
type Position = {
  course: string;
  section: number;
  query?: string;
  module?: string;
  subpage?: string;
  part?: number;
};
function position(course: string, after?: string): Position {
  if (!after) return { course, section: 0 };
  try {
    const p = JSON.parse(after) as Position;
    if (
      p.course === course &&
      Number.isInteger(p.section) &&
      sections[p.section] &&
      (p.module === undefined ||
        (id(p.module) && sections[p.section][0] === "modules")) &&
      (p.part === undefined || (Number.isSafeInteger(p.part) && p.part > 0))
    ) {
      return {
        course,
        section: p.section,
        query: p.query === undefined ? undefined : checkedQuery(p.query),
        module: p.module,
        part: p.part,
        subpage: p.subpage === undefined ? undefined : checkedQuery(p.subpage),
      };
    }
  } catch {
    /* Never echo an invalid cursor or response body. */
  }
  throw new Error("Invalid Canvas resume point.");
}

function fileKind(title: string) {
  if (/\banswer[\s_-]*key\b/i.test(title)) return "answer_key";
  if (/\bpractice[\s_-]*(exam|test)\b/i.test(title)) return "practice_exam";
  if (/\bstudy[\s_-]*guide\b/i.test(title)) return "study_guide";
  if (/\b(slides?|powerpoint)\b|\.(pptx?|key)$/i.test(title)) return "slides";
  return "supplementary";
}
const dueFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function dateAtMercer(value: string) {
  if (value.length === 10) return value;
  const date = dueFormat.formatToParts(new Date(value));
  return ["year", "month", "day"]
    .map(k => date.find(p => p.type === k)?.value)
    .join("-");
}

function material(
  course: string,
  section: Section,
  row: Row
): RemoteMaterial | undefined {
  const base = ORIGIN + "/courses/" + course;
  const modified = cleanDate(row.updated_at);
  const due = cleanDate(row.due_at);
  const date =
    due || cleanDate(row.posted_at) || cleanDate(row.created_at) || modified;
  const data = { modified, date: date ? dateAtMercer(date) : undefined };
  if (section === "syllabus") {
    const content = text(row.syllabus_body, 16000);
    if (content)
      return {
        id: course + ":syllabus",
        title: "Course syllabus",
        kind: "syllabus",
        content,
        link: base + "/assignments/syllabus",
        ...data,
      };
    return;
  }
  const key = id(row.page_id ?? row.id);
  const title =
    text(row.title) ||
    text(row.name) ||
    text(row.display_name) ||
    text(row.filename);
  if (!key || !title) return;
  const link = base + "/" + section + "/" + key;
  const ref = course + ":" + section + ":" + key;
  switch (section) {
    case "pages": {
      const slug =
        typeof row.url === "string" && /^[\w-]+$/.test(row.url) ? row.url : key;
      return {
        id: ref,
        title,
        kind: "reading",
        link: base + "/pages/" + slug,
        content: text(row.body, 16000) || undefined,
        ...data,
      };
    }
    case "announcements":
      return {
        id: ref,
        title,
        kind: "announcement",
        link: base + "/discussion_topics/" + key,
        content: text(row.message, 16000) || undefined,
        ...data,
      };
    case "files": {
      const size = Number.isSafeInteger(row.size)
        ? String(row.size) + " bytes"
        : "";
      const content = [text(row["content-type"], 100), size]
        .filter(Boolean)
        .join(" · ");
      return {
        id: ref,
        title,
        kind: fileKind(title),
        link,
        content: content || undefined,
        ...data,
      };
    }
    case "quizzes":
      return { id: ref, title, kind: "quiz", link, ...data };
    case "assignments": {
      const quiz = id(row.quiz_id);
      const isQuiz =
        quiz ||
        row.is_quiz_assignment === true ||
        (Array.isArray(row.submission_types) &&
          row.submission_types.includes("online_quiz"));
      if (isQuiz)
        return {
          id: quiz ? course + ":quizzes:" + quiz : ref,
          title,
          kind: "quiz",
          link: quiz ? base + "/quizzes/" + quiz : link,
          ...data,
        };
      const content = [due ? "Due " + due : "", text(row.description, 16000)]
        .filter(Boolean)
        .join("\n");
      return {
        id: ref,
        title,
        kind: "assignment",
        link,
        content: content || undefined,
        ...data,
      };
    }
  }
}

/**
 * Read one course. A cursor resumes a long collection on a later scheduled run.
 * Only GET requests to fixed course collections are issued. No module item
 * navigation, submissions, quiz attempts, attachments or LTI launches.
 */
export async function canvasMaterials(
  token: string,
  courseId: string,
  fetcher = fetch,
  options: { after?: string } = {}
): Promise<Batch> {
  if (!id(courseId)) throw new Error("Invalid Canvas course ID.");
  const base = COURSES + "/" + courseId;
  const read = reader(token, fetcher);
  const saved = new Map<string, RemoteMaterial>();
  const warnings = new Set<string>();
  const p = position(courseId, options.after);
  let chars = 0;
  const store = (item: RemoteMaterial) => {
    if (saved.has(item.id)) return;
    saved.set(item.id, item);
    chars += item.title.length + (item.content?.length ?? 0) + 160;
    if (item.content && item.content.length >= 16000)
      warnings.add(
        "Long Canvas text was shortened. Read the linked source for full details."
      );
  };
  const page = async (path: string, query: string) => {
    if (chars >= DATA_LIMIT) throw new Budget();
    const result = await read(new URL(base + path + query));
    if (result.badLink)
      warnings.add(
        "Canvas returned an invalid pagination link. Collection was partial."
      );
    return result;
  };
  function modulePart(module: Row, items: unknown[], part: number) {
    const key = id(module.id);
    const name = text(module.name) || "Module " + key;
    const titles = items
      .filter(object)
      .filter(
        i =>
          visible(i) &&
          (!object(i.content_details) || visible(i.content_details))
      )
      .map(i => text(i.title))
      .filter(Boolean);
    store({
      id: courseId + ":modules:" + key + (part > 1 ? ":" + part : ""),
      title: name + (part > 1 ? " · " + part : ""),
      kind: "module",
      unit: name,
      link: ORIGIN + "/courses/" + courseId + "/modules#module_" + key,
      content: titles.join("\n").slice(0, 16000) || undefined,
      modified: cleanDate(module.updated_at),
    });
  }

  async function modules(rows: Row[]) {
    const resumeAt = p.module
      ? rows.findIndex(row => id(row.id) === p.module)
      : 0;
    if (resumeAt === -1) {
      warnings.add(
        "Canvas module order changed during collection. Rechecking this page."
      );
      p.module = undefined;
      p.subpage = undefined;
      p.part = undefined;
    }
    for (const m of rows.slice(Math.max(0, resumeAt))) {
      const key = id(m.id);
      if (!key || !visible(m) || m.state === "locked") continue;
      if (
        !p.subpage &&
        (m.items_count === 0 ||
          (Array.isArray(m.items) &&
            m.items.length >= Number(m.items_count ?? 0)))
      ) {
        modulePart(m, Array.isArray(m.items) ? m.items : [], 1);
        continue;
      }
      // Canvas can intentionally omit items from the modules collection.
      if (p.module !== key) {
        p.part = undefined;
        p.subpage = undefined;
      }
      p.module = key;
      try {
        do {
          const sub = await page(
            "/modules/" + key + "/items",
            p.subpage ?? "?include[]=content_details&per_page=50"
          );
          if (!Array.isArray(sub.value))
            throw new CanvasError("Unexpected Canvas response.");
          modulePart(m, sub.value, p.part ?? 1);
          p.part = (p.part ?? 1) + 1;
          p.subpage = sub.next;
        } while (p.subpage);
      } catch (e) {
        if (e instanceof Budget || e instanceof Throttled) throw e;
        warnings.add("Some Canvas module contents were unavailable.");
      }
      p.module = undefined;
      p.subpage = undefined;
      p.part = undefined;
    }
  }

  while (p.section < sections.length) {
    const [name, path, query] = sections[p.section];
    try {
      const result = await page(path, p.query ?? query);
      const data = name === "syllabus" ? [result.value] : result.value;
      if (!Array.isArray(data) || !data.every(object))
        throw new CanvasError("Unexpected Canvas response.");
      if (name === "modules") await modules(data);
      else
        for (const row of data) {
          if (!visible(row)) continue;
          const item = material(courseId, name, row);
          if (item) store(item);
        }
      if (result.next && name !== "syllabus") {
        p.query = result.next;
        continue;
      }
    } catch (e) {
      if (e instanceof Budget || e instanceof Throttled) {
        if (e instanceof Throttled) warnings.add(e.message);
        return {
          items: [...saved.values()],
          warnings: [...warnings],
          nextCursor: JSON.stringify(p),
        };
      }
      warnings.add(
        name +
          " unavailable. " +
          (e instanceof CanvasError ? e.message : "Check the Canvas source.")
      );
    }
    p.section++;
    p.query = undefined;
    p.module = undefined;
    p.subpage = undefined;
    p.part = undefined;
  }
  return { items: [...saved.values()], warnings: [...warnings] };
}
