import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasCourses, canvasMaterials } from "./canvas";
import { hedyTopics, hedyMaterials } from "./hedy";
import { collect } from "./collect";

vi.mock("./canvas", () => ({
  canvasCourses: vi.fn(),
  canvasMaterials: vi.fn(),
}));
vi.mock("./hedy", async load => ({
  ...(await load<typeof import("./hedy")>()),
  hedyTopics: vi.fn(),
  hedyMaterials: vi.fn(),
}));

const courses = vi.mocked(canvasCourses);
const materials = vi.mocked(canvasMaterials);
const topics = vi.mocked(hedyTopics);
const lectures = vi.mocked(hedyMaterials);

const opts = {
  now: "2026-12-11T15:00:00Z",
  canvasToken: "canvas-test-value",
  hedyToken: "hedy-test-value",
  fetcher: vi.fn<typeof fetch>(),
};
const later = { ...opts, now: "2026-12-12T15:00:00Z" };
const classA = { id: "1", code: "BIO 171", name: "Biology", term: "Fall" };
const classB = {
  id: "2",
  code: "CHM 221",
  name: "Organic chemistry",
  term: "Spring",
};
const topic = { id: "bio", name: classA.code };
const unrelated = { id: "private", name: "Not a class" };
const slide = {
  id: "1:file:12",
  kind: "slides",
  title: "First slides",
  content: "Slide notes",
};
const lecture = {
  id: "bio/first",
  kind: "lecture_capture",
  title: "Intro",
  content: "Transcript\nFirst lecture",
};

beforeEach(() => {
  vi.resetAllMocks();
  courses.mockResolvedValue([classA]);
  topics.mockResolvedValue([topic, unrelated]);
  materials.mockResolvedValue({ items: [slide], warnings: [] });
  lectures.mockResolvedValue({ items: [lecture], warnings: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("school collector", () => {
  it("discovers active courses and never reads unrelated topic sessions", async () => {
    courses.mockResolvedValue([classA, classB]);
    const result = await collect(null, opts);
    expect(result.courses.map(c => c.id)).toEqual(["1", "2"]);
    expect(materials.mock.calls.map(c => c[1])).toEqual(["1", "2"]);
    expect(lectures.mock.calls.map(c => c[1])).toEqual(["bio"]);
    expect(result.courses[1].hedy.warnings[0]).toMatch(/unique/);
    expect(JSON.stringify(result)).not.toMatch(
      /Not a class|private|test-value/
    );
  });

  it("skips ambiguous, conflicting and invalid mappings", async () => {
    courses.mockResolvedValue([classA, { ...classA, id: "2" }]);
    await collect(null, opts);
    await collect(null, { ...opts, bindings: { "1": "bio", "2": "bio" } });
    await collect(null, {
      ...opts,
      bindings: { "1": "unknown", "2": "missing" },
    });
    expect(lectures).not.toHaveBeenCalled();
    const result = await collect(null, { ...opts, bindings: { "2": "bio" } });
    expect(result.courses.map(c => c.topicId)).toEqual([undefined, "bio"]);
    expect(lectures).toHaveBeenCalledTimes(1);
  });

  it("keeps inactive courses and avoids assigning a prior term to a new class", async () => {
    const old = await collect(null, opts);
    courses.mockResolvedValue([{ ...classA, id: "3", term: "Spring" }]);
    const current = await collect(old, later);
    expect(current.courses.map(c => [c.id, c.active])).toEqual([
      ["3", true],
      ["1", false],
    ]);
    expect(current.courses[1].hedy.items).toEqual([lecture]);
    expect(current.courses[0].hedy.items).toEqual([]);
    expect(lectures).toHaveBeenCalledTimes(1);
    expect(old.courses[0].active).toBe(true);
  });

  it("merges by stable source ID, resumes by course, and clears a completed cursor", async () => {
    materials.mockResolvedValueOnce({
      items: [slide],
      warnings: [],
      nextCursor: "canvas-next",
    });
    lectures.mockResolvedValueOnce({
      items: [lecture],
      warnings: [],
      nextCursor: "hedy-next",
    });
    const old = await collect(null, opts);
    const added = { ...lecture, id: "bio/second" };
    lectures.mockResolvedValue({ items: [added, added], warnings: [] });
    materials.mockResolvedValue({
      items: [{ ...slide, title: "New title" }],
      warnings: [],
    });
    const current = await collect(old, later);
    expect(materials.mock.calls[1][3]).toEqual({ after: "canvas-next" });
    expect(lectures.mock.calls[1][3]).toEqual({ after: "hedy-next" });
    expect(current.courses[0].hedy.items).toEqual([lecture, added]);
    expect(current.courses[0].canvas.items).toEqual([
      { ...slide, title: "New title" },
    ]);
    expect(current.courses[0].canvas.nextCursor).toBeUndefined();
    expect(current.courses[0].hedy.nextCursor).toBeUndefined();
    expect(old.courses[0].canvas.items).toEqual([slide]);
    expect(await collect(current, later)).toEqual(current);
  });

  it("retains usable text if a newer result lacks it", async () => {
    const old = await collect(null, opts);
    lectures.mockResolvedValue({
      items: [{ ...lecture, content: "Session notes\nNew notes" }],
      warnings: ["Partial"],
    });
    materials.mockResolvedValue({
      items: [{ ...slide, content: undefined }],
      warnings: [],
    });
    const current = await collect(old, later);
    expect(current.courses[0].canvas.items).toEqual([slide]);
    expect(current.courses[0].hedy.items).toEqual([lecture]);
    expect(current.courses[0].hedy.warnings).toContain("Partial");
  });

  it("keeps the previous snapshot on disconnected runs and waits for a roster", async () => {
    const empty = await collect(null, {
      now: opts.now,
      hedyToken: opts.hedyToken,
    });
    expect(empty.courses).toEqual([]);
    expect(topics).not.toHaveBeenCalled();
    expect(courses).not.toHaveBeenCalled();
    const old = await collect(null, opts);
    const current = await collect(old, { now: later.now });
    expect(current.warnings).toHaveLength(2);
    expect(current.courses[0].canvas.checkedAt).toBe(opts.now);
    expect(current.courses[0].hedy.items).toEqual([lecture]);
    expect(lectures).toHaveBeenCalledTimes(1);
  });

  it("isolates provider and course outages without forwarding raw errors", async () => {
    const old = await collect(null, opts);
    const error = new Error("https://private.invalid?token=secret");
    courses.mockResolvedValue([classA, classB]);
    materials.mockRejectedValueOnce(error);
    lectures.mockRejectedValueOnce(error);
    const current = await collect(old, later);
    expect(current.courses[0].canvas.items).toEqual([slide]);
    expect(current.courses[0].canvas.checkedAt).toBe(opts.now);
    expect(current.courses[0].hedy.checkedAt).toBe(opts.now);
    expect(current.courses[1].canvas.checkedAt).toBe(later.now);
    courses.mockRejectedValueOnce(error);
    const outage = await collect(current, later);
    expect(outage.courses.every(c => c.active)).toBe(true);
    expect(outage.courses[0].hedy.checkedAt).toBe(later.now);
    expect(JSON.stringify([current, outage])).not.toContain("secret");
  });

  it("bounds a stalled provider and aborts its request", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    opts.fetcher.mockImplementation((_url, init) => {
      signal = init?.signal;
      return new Promise(() => {});
    });
    lectures.mockImplementationOnce(async (_token, _topic, read) => {
      await read!("https://api.hedy.bot/fixture");
      return { items: [], warnings: [] };
    });
    const run = collect(null, opts);
    await vi.advanceTimersByTimeAsync(46_000);
    const result = await run;
    expect(signal?.aborted).toBe(true);
    expect(result.courses[0].canvas.items).toEqual([slide]);
    expect(result.courses[0].hedy.warnings[0]).toMatch(/refreshed/);
  });

  it("paces Hedy requests across the topic list and separate courses", async () => {
    vi.useFakeTimers();
    const starts: number[] = [];
    vi.stubGlobal("fetch", async () => {
      starts.push(Date.now());
      return new Response();
    });
    courses.mockResolvedValue([classA, classB]);
    topics.mockImplementationOnce(async (_token, read) => {
      await read!("https://api.hedy.bot/topics");
      return [topic, { id: "chem", name: classB.code }];
    });
    lectures.mockImplementation(async (_token, _id, read) => {
      await read!("https://api.hedy.bot/fixture");
      return { items: [], warnings: [] };
    });
    const run = collect(null, { ...opts, fetcher: undefined });
    await vi.advanceTimersByTimeAsync(1200);
    await run;
    expect(starts).toHaveLength(3);
    expect(starts[2] - starts[0]).toBeGreaterThanOrEqual(600);
  });
});
