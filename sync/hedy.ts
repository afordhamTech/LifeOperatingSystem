import type { RemoteMaterial, SourceBatch } from "./types";

// Personal topics only. https://api.hedy.bot/docs (OpenAPI 1.9).
const ORIGIN = "https://api.hedy.bot";
const MAX_REQUESTS = 30;
const MAX_RESPONSE = 2 * 1024 * 1024;
const MAX_TEXT = 60_000;
type Topic = { id: string; name: string };
type Dict = Record<string, unknown>;

function object(value: unknown): Dict {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Dict)
    : {};
}

function string(value: unknown) {
  return typeof value === "string" ? value.replaceAll("\0", "").trim() : "";
}

function redact(value: string) {
  return value
    .replace(/https?:\/\/[^\s<>]+/gi, "[link]")
    .replace(
      /\b(?:access_token|authorization|verifier|signature|token|api_key|x-amz-signature)\b\s*[=:]\s*(?:bearer\s+)?[^\s&]+/gi,
      "[redacted]"
    )
    .replace(/\bbearer\s+\S+/gi, "[redacted]");
}

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(id);
}

class HedyError extends Error {
  stop = false;
  constructor(message: string, stop = false) {
    super(message);
    this.stop = stop;
  }
}

// No redirects, vendor error bodies or raw fetch exceptions in the sync log.
async function read(
  token: string,
  path: string,
  fetcher: typeof fetch,
  timeoutMs = 12_000
): Promise<unknown> {
  if (!token.trim()) throw new HedyError("Connect a Hedy API key first.", true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(ORIGIN + path, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token.trim(),
        Accept: "application/json",
      },
      signal: controller.signal,
      redirect: "error",
    });
    if (!res.ok || res.redirected) {
      throw new HedyError(
        "Hedy request failed (HTTP " + res.status + ").",
        [401, 403, 429].includes(res.status)
      );
    }
    if (!res.body) throw new HedyError("Empty Hedy response.");
    if (Number(res.headers.get("Content-Length")) > MAX_RESPONSE)
      throw new HedyError("Hedy response exceeds 2 MiB.");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let length = 0;
    let raw = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_RESPONSE)
        throw new HedyError("Hedy response exceeds 2 MiB.");
      raw += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(raw + decoder.decode());
    const wrapper = object(data);
    if (wrapper.success === false)
      throw new HedyError("Hedy returned an error.");
    return wrapper.data ?? data;
  } catch (e) {
    controller.abort();
    if (e instanceof HedyError) throw e;
    throw new HedyError("No valid response from Hedy.");
  } finally {
    clearTimeout(timeout);
  }
}

// /topics returns all personal topics. Never forward topic overviews, contexts
// or descriptions to the course matcher or to Life OS.
export async function hedyTopics(
  token: string,
  fetcher = fetch
): Promise<Topic[]> {
  const rows = await read(token, "/topics", fetcher);
  if (!Array.isArray(rows)) throw new Error("Unexpected Hedy topic list.");
  return rows.map(r => {
    const { id, name } = object(r);
    if (!validId(id) || !string(name))
      throw new Error("Invalid Hedy topic. Check your topic list.");
    return { id, name: string(name) };
  });
}

const normalize = (s: string) =>
  s
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, " ");
// Reject ambiguous matches instead of combining sections, prior terms or labs.
export function matchTopic(
  code: string,
  courseName: string,
  topics: Topic[]
): string | null {
  const name = normalize(courseName);
  const key = normalize(code);
  const course =
    /^([A-Z]{2,8}) ?(\d{2,4}[A-Z]?)(?:[ .]\d{1,3}(?:\/\d{1,3})*)?$/.exec(key);
  const subject = course && course[1] + course[2];
  const matches = topics.filter(t => {
    const label = normalize(t.name);
    if (!label || !validId(t.id)) return false;
    if (label === name || label === key) return true;
    const parsed = /^([A-Z]{2,8}) ?(\d{2,4}[A-Z]?)(?: LECTURES?)?$/.exec(label);
    return !!parsed && parsed[1] + parsed[2] === subject;
  });
  return matches.length === 1 ? matches[0].id : null;
}

function iso(value: unknown) {
  const text = string(value);
  return /^\d{4}-\d\d-\d\dT/.test(text) && Number.isFinite(Date.parse(text))
    ? text
    : undefined;
}

function highlightText(rows: unknown[], id: string, embedded: boolean) {
  return rows
    .flatMap(row => {
      const h = object(row);
      if (h.sessionId !== id && !(embedded && h.sessionId === undefined))
        return [];
      const text =
        string(h.rawQuote) ||
        string(h.cleanedQuote) ||
        string(h.title) ||
        string(h.mainIdea);
      const time =
        iso(h.timestamp) ??
        (typeof h.timeIndex === "number"
          ? Math.floor(h.timeIndex / 1000) + "s"
          : "");
      return text ? ["- " + (time ? time + " · " : "") + text] : [];
    })
    .join("\n");
}

function capture(
  topicId: string,
  id: string,
  row: Dict,
  detail: Dict,
  highlights: string,
  warnings: Set<string>
) {
  const started = iso(detail.startTime) ?? iso(row.startTime);
  const transcript = string(detail.transcript);
  const text = transcript || string(detail.cleaned_transcript);
  const sections = [
    ["Session notes", string(detail.session_notes)],
    ["Highlights", highlights],
    [transcript ? "Transcript" : "Cleaned transcript", text],
    ["Hedy recap", string(detail.recap) || string(detail.meeting_minutes)],
  ]
    .filter(([, body]) => body.length)
    .map(([label, body]) => label + "\n" + body);
  if (!text)
    warnings.add(
      "Some Hedy transcripts are missing. Check Cloud Sync and session processing."
    );
  if (!sections.length) return;
  let content = redact(sections.join("\n\n"));
  if (content.length > MAX_TEXT) {
    const note = "\n[Excerpt only. Open Hedy for the full session.]";
    content =
      content.slice(0, MAX_TEXT - note.length).replace(/[\uD800-\uDBFF]$/, "") +
      note;
    warnings.add("Some Hedy lectures were shortened to 60,000 characters.");
  }
  return {
    id: topicId + "/" + id,
    kind: "lecture_capture",
    title: redact(string(detail.title) || string(row.title) || "Lecture")
      .slice(0, 200)
      .replace(/[\uD800-\uDBFF]$/, ""),
    date: started?.slice(0, 10),
    modified: iso(detail.cleaned_at) ?? iso(detail.endTime) ?? started,
    content,
  } satisfies RemoteMaterial;
}

export async function hedyMaterials(
  token: string,
  topicId: string,
  fetcher = fetch,
  options: { after?: string } = {}
): Promise<SourceBatch> {
  if (
    !validId(topicId) ||
    (options.after !== undefined && !validId(options.after))
  )
    throw new Error("Invalid Hedy topic or cursor.");
  const items: RemoteMaterial[] = [];
  const warnings = new Set<string>();
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor = options.after;
  let budget = MAX_REQUESTS;
  let characters = 0;
  const deadline = Date.now() + 40_000;
  const get = (path: string) => {
    budget--;
    return read(
      token,
      path,
      fetcher,
      Math.min(12_000, Math.max(deadline - Date.now(), 1))
    );
  };
  const finish = (nextCursor?: string): SourceBatch => {
    if (nextCursor)
      warnings.add(
        "More lectures remain. Continue from the saved Hedy cursor."
      );
    return {
      items,
      warnings: [...warnings],
      ...(nextCursor ? { nextCursor } : {}),
    };
  };
  while (budget >= 3 && Date.now() < deadline) {
    if (cursor) cursors.add(cursor);
    // A list entry costs up to two more requests (detail and highlights).
    const params = new URLSearchParams({
      limit: String(Math.floor((budget - 1) / 2)),
    });
    if (cursor) params.set("startAfter", cursor);
    const data = object(
      await get("/topics/" + topicId + "/sessions?" + params)
    );
    if (object(data.topicInfo).id !== topicId || !Array.isArray(data.sessions))
      throw new Error("Hedy could not confirm the selected topic.");
    const pagination = object(data.pagination);
    let last = cursor;
    for (const entry of data.sessions) {
      const row = object(entry);
      const id = row.sessionId;
      if (!validId(id) || seen.has(id) || cursors.has(id)) {
        warnings.add("Skipped an invalid or repeated Hedy session.");
        continue;
      }
      if (budget < 2 || characters > 740_000 || Date.now() >= deadline) {
        if (!last) warnings.add("Hedy time limit reached. Retry this topic.");
        return finish(last);
      }
      if (
        (row.topic !== undefined && object(row.topic).id !== topicId) ||
        (row.topicId !== undefined && row.topicId !== topicId)
      ) {
        warnings.add("Skipped a Hedy session outside the selected topic.");
        continue;
      }
      seen.add(id);
      last = id;
      try {
        const detail = object(await get("/sessions/" + id));
        if (detail.sessionId !== id || object(detail.topic).id !== topicId) {
          warnings.add(
            "Skipped a Hedy session with unverified topic membership."
          );
          continue;
        }
        const embedded = Array.isArray(detail.highlights);
        let highlights = detail.highlights;
        if (!embedded) {
          try {
            highlights = await get("/sessions/" + id + "/highlights");
          } catch (e) {
            if (!(e instanceof HedyError) || e.stop) throw e;
          }
        }
        if (!Array.isArray(highlights))
          warnings.add("Some Hedy highlights are unavailable.");
        const item = capture(
          topicId,
          id,
          row,
          detail,
          highlightText(
            Array.isArray(highlights) ? highlights : [],
            id,
            embedded
          ),
          warnings
        );
        if (item) {
          items.push(item);
          characters += item.content.length;
        }
      } catch (e) {
        if (!(e instanceof HedyError) || e.stop) throw e;
        warnings.add("Skipped an incomplete Hedy session. " + e.message);
      }
    }
    if (pagination.hasMore === false) return finish();
    if (!validId(pagination.nextCursor) || cursors.has(pagination.nextCursor)) {
      warnings.add(
        "Hedy did not supply a valid next cursor. Coverage may be partial."
      );
      return finish();
    }
    cursor = pagination.nextCursor;
  }
  return finish(cursor);
}
