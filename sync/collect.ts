import { canvasCourses, canvasMaterials } from "./canvas";
import { hedyMaterials, hedyTopics, matchTopic } from "./hedy";
import type { SchoolCourse, SchoolSnapshot, SourceBatch } from "./types";

type Options = {
  canvasToken?: string;
  hedyToken?: string;
  now: string;
  fetcher?: typeof fetch;
  bindings?: Record<string, string>;
  aliases?: Record<string, string>;
};

type Course = Pick<SchoolCourse, "id" | "name" | "code" | "term">;
type Topics = Awaited<ReturnType<typeof hedyTopics>>;

// The limiter is shared by the topic list and every course in this run.
// Start at most 194 requests per minute, leaving headroom under Hedy's 200.
function pacedHedyFetch(): typeof fetch {
  let next = 0;
  return async (input, init) => {
    const delay = next - Date.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    init?.signal?.throwIfAborted();
    next = Date.now() + 310;
    return fetch(input, init);
  };
}

// Stop the underlying requests as well as advancing to the next course. The
// provider adapters also set a per-request deadline and validate destinations.
async function bounded<T>(
  fetcher: typeof fetch,
  operation: (read: typeof fetch) => Promise<T>
): Promise<T | null> {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    return await Promise.race([
      new Promise<null>(resolve => {
        signal.addEventListener("abort", () => resolve(null), { once: true });
      }),
      operation((input, init) =>
        fetcher(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([signal, init.signal])
            : signal,
        })
      ),
    ]);
  } catch {
    // Fetch errors can contain request URLs and upstream response bodies.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function stale(
  previous: SourceBatch | undefined,
  warning: string
): SourceBatch {
  return { items: [], ...previous, warnings: [warning] };
}

function merge(
  previous: SourceBatch | undefined,
  batch: SourceBatch,
  now: string
): SourceBatch {
  const items = new Map(previous?.items.map(item => [item.id, item]));
  const warnings = new Set(batch.warnings);
  for (const item of batch.items) {
    const prior = items.get(item.id);
    if (
      prior?.modified &&
      item.modified &&
      Date.parse(item.modified) < Date.parse(prior.modified)
    )
      continue;
    if (
      prior?.content &&
      (!item.content ||
        (item.kind === "lecture_capture" &&
          /^(Cleaned transcript|Transcript)\n/m.test(prior.content) &&
          !/^(Cleaned transcript|Transcript)\n/m.test(item.content)))
    ) {
      warnings.add(
        "An incomplete source was skipped. Its previously saved text was kept."
      );
      continue;
    }
    items.set(item.id, item);
  }
  return {
    items: [...items.values()],
    warnings: [...warnings],
    ...(batch.nextCursor ? { nextCursor: batch.nextCursor } : {}),
    checkedAt:
      !batch.items.length && batch.warnings.length ? previous?.checkedAt : now,
  };
}

// Resolve the entire roster before reading a single lecture. Explicit mappings
// take precedence over guesses. Two explicit claims or two automatic claims on
// one topic are ambiguous. Prior terms also reserve their lecture histories.
function topicMatches(
  roster: Course[],
  topics: Topics,
  bindings: Record<string, string>,
  previous: SchoolCourse[]
) {
  const assignments = new Map<string, string>();
  const explicit = new Set<string>();
  const claims = new Map<string, string[]>();
  for (const course of roster) {
    const bound = Object.hasOwn(bindings, course.id);
    const topic = bound
      ? bindings[course.id]
      : matchTopic(course.code, course.name, topics);
    if (!topic || topics.filter(t => t.id === topic).length !== 1) continue;
    if (bound) explicit.add(course.id);
    const ids = claims.get(topic) ?? [];
    ids.push(course.id);
    claims.set(topic, ids);
  }
  for (const [topic, ids] of claims) {
    const manual = ids.filter(id => explicit.has(id));
    const chosen = manual.length ? manual : ids;
    if (chosen.length !== 1) continue;
    const id = chosen[0];
    const conflicts = previous.some(
      old =>
        old.topicId &&
        old.hedy.items.length &&
        ((old.topicId === topic && old.id !== id) ||
          (old.id === id && old.topicId !== topic))
    );
    if (!conflicts) assignments.set(id, topic);
  }
  return assignments;
}

export async function collect(
  previous: SchoolSnapshot | null,
  opts: Options
): Promise<SchoolSnapshot> {
  const canvasToken = opts.canvasToken?.trim();
  const hedyToken = opts.hedyToken?.trim();
  const canvasRead = opts.fetcher ?? fetch;
  const hedyRead = opts.fetcher ?? pacedHedyFetch();
  const warnings: string[] = [];
  const prior = previous?.courses ?? [];
  const saved = new Map(prior.map(c => [c.id, c]));

  const discovered = canvasToken
    ? await bounded(canvasRead, read => canvasCourses(canvasToken, read))
    : null;
  if (!canvasToken) warnings.push("Canvas is not connected.");
  else if (!discovered)
    warnings.push(
      "Canvas enrollment lookup failed. Keeping the last known roster."
    );
  const roster: Course[] = discovered ?? prior.filter(c => c.active);
  const topics =
    hedyToken && roster.length
      ? await bounded(hedyRead, read => hedyTopics(hedyToken, read))
      : null;
  if (!hedyToken) warnings.push("Hedy is not connected.");
  else if (!roster.length)
    warnings.push(
      "Hedy requires a known active Canvas course before importing lectures."
    );
  else if (!topics)
    warnings.push("Hedy topic lookup failed. Saved lectures were kept.");

  const matches = topicMatches(
    roster,
    (topics ?? []).map(topic =>
      opts.aliases && Object.hasOwn(opts.aliases, topic.name)
        ? { ...topic, name: opts.aliases[topic.name] }
        : topic
    ),
    opts.bindings ?? {},
    prior
  );
  const courses: SchoolCourse[] = [];
  for (const { id, name, code, term } of roster) {
    const old = saved.get(id);
    const topic = matches.get(id);
    const [canvas, hedy] = await Promise.all([
      canvasToken && discovered
        ? bounded(canvasRead, read =>
            canvasMaterials(canvasToken, id, read, {
              after: old?.canvas.nextCursor,
            })
          )
        : null,
      hedyToken && topic
        ? bounded(hedyRead, read =>
            hedyMaterials(hedyToken, topic, read, {
              after: old?.topicId === topic ? old?.hedy.nextCursor : undefined,
            })
          )
        : null,
    ]);
    const sameTopic = topic && old?.topicId === topic;
    courses.push({
      id,
      name,
      code,
      term,
      active: true,
      topicId: topic ?? old?.topicId,
      canvas: canvas
        ? merge(old?.canvas, canvas, opts.now)
        : stale(
            old?.canvas,
            canvasToken
              ? "Canvas materials could not be refreshed."
              : "Canvas is not connected."
          ),
      hedy: hedy
        ? merge(sameTopic ? old?.hedy : undefined, hedy, opts.now)
        : stale(
            topic && !sameTopic ? undefined : old?.hedy,
            !hedyToken
              ? "Hedy is not connected."
              : topics && !topic
                ? "No unique Hedy topic for this course. Check course mappings and previous terms."
                : "Hedy lectures could not be refreshed."
          ),
    });
    saved.delete(id);
  }
  // Courses no longer returned by Canvas remain available without being polled.
  for (const course of saved.values())
    courses.push({ ...course, active: false });
  return {
    schema: "life-os-sources/1",
    checkedAt: opts.now,
    warnings,
    courses,
  };
}
