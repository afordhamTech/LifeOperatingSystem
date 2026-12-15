import { describe, expect, it } from "vitest";
import { hedyMaterials, hedyTopics, matchTopic } from "./hedy";

const topic = { id: "course_a", name: "BIO 171" };
const session = (id: string) => ({
  sessionId: id,
  title: "Receptors",
  topic,
  startTime: "2026-10-01T15:45:00.000Z",
  transcript: "Professor comments",
  cleaned_transcript: "Machine version",
  session_notes: "Student notes",
  conversations: "Private conversation",
  user_todos: [{ text: "Private errand" }],
});
const page = (sessions: unknown[], next?: string) => ({
  success: true,
  data: {
    sessions,
    topicInfo: topic,
    pagination: { hasMore: !!next, nextCursor: next ?? null },
  },
});

function mock(handler: (path: string, params: URLSearchParams) => unknown) {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://api.hedy.bot");
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer fixture"
    );
    calls.push(url.pathname);
    const payload = handler(url.pathname, url.searchParams);
    return payload instanceof Response ? payload : Response.json(payload);
  };
  return { fetcher, calls };
}

describe("Hedy personal topic matching", () => {
  it("exposes only topic IDs and labels and rejects ambiguous or partial matches", async () => {
    const { fetcher, calls } = mock(() => ({
      success: true,
      data: [{ ...topic, topicContext: "Private", overview: {} }],
    }));
    const topics = await hedyTopics("fixture", fetcher);
    expect(calls).toEqual(["/topics"]);
    expect(topics).toEqual([topic]);
    expect(matchTopic("BIO-171-001", "Introductory biology", topics)).toBe(
      topic.id
    );
    expect(matchTopic("BIO 171.009/010", "Biology", topics)).toBe(topic.id);
    expect(matchTopic("bio171", "Science", topics)).toBe(topic.id);
    expect(matchTopic("B171", "bio 171", topics)).toBe(topic.id);
    expect(
      matchTopic("Bio171", "Science", [
        topic,
        { id: "b", name: "BIO171 lectures" },
      ])
    ).toBeNull();
    expect(matchTopic("BIO 17", "Science", topics)).toBeNull();
    expect(matchTopic("BIO 171L", "Biology Lab", topics)).toBeNull();
    expect(
      matchTopic("BIO171", "Biology", [{ id: "b", name: "BIO 171 F2025" }])
    ).toBeNull();
  });
});

describe("Hedy lecture pulls", () => {
  it("reads only selected lectures, cross-checks highlights and skips conversations", async () => {
    const { fetcher, calls } = mock((path, params) => {
      if (path === "/topics/course_a/sessions")
        return params.get("startAfter") === "s1"
          ? page([{ sessionId: "s2" }])
          : page([{ sessionId: "s1" }], "s1");
      if (path === "/sessions/s1") return session("s1");
      if (path === "/sessions/s1/highlights")
        return {
          success: true,
          data: [
            { sessionId: "s1", rawQuote: "Professor quote", timeIndex: 9800 },
            { sessionId: "s2", rawQuote: "Private highlight" },
          ],
        };
      if (path === "/sessions/s2")
        return {
          success: true,
          data: { ...session("s2"), highlights: [{ title: "Key words" }] },
        };
      throw new Error("Unexpected request");
    });
    const result = await hedyMaterials("fixture", topic.id, fetcher);
    expect(calls).toEqual([
      "/topics/course_a/sessions",
      "/sessions/s1",
      "/sessions/s1/highlights",
      "/topics/course_a/sessions",
      "/sessions/s2",
    ]);
    expect(result.warnings).toEqual([]);
    expect(result.items[0]).toMatchObject({
      id: "course_a/s1",
      kind: "lecture_capture",
      date: "2026-10-01",
      title: "Receptors",
    });
    expect(result.items[0].content).toContain("9s · Professor quote");
    expect(result.items[0].content).toContain("Student notes");
    expect(result.items[1].content).toContain("Key words");
    expect(result.items[1].content).toContain("Professor comments");
    expect(JSON.stringify(result)).not.toMatch(/Private|Machine version/);
  });
  it("skips unrelated sessions, stale memberships and changed IDs", async () => {
    const { fetcher, calls } = mock(path => {
      if (path.startsWith("/topics/"))
        return page([
          { sessionId: "private", topic: { id: "other" } },
          { sessionId: "../../private" },
          { sessionId: "moved" },
          { sessionId: "bad" },
        ]);
      if (path === "/sessions/moved")
        return { ...session("moved"), topic: null };
      return session("wrong");
    });
    const result = await hedyMaterials("fixture", topic.id, fetcher);
    expect(calls).toEqual([
      "/topics/course_a/sessions",
      "/sessions/moved",
      "/sessions/bad",
    ]);
    expect(result.items).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
    const wrong = mock(() => ({
      data: {
        ...page([{ sessionId: "bad" }]).data,
        topicInfo: { id: "other" },
      },
    }));
    await expect(
      hedyMaterials("fixture", topic.id, wrong.fetcher)
    ).rejects.toThrow("selected topic");
    expect(wrong.calls).toHaveLength(1);
  });
  it("caps every pull and resumes at the topic cursor", async () => {
    const { fetcher, calls } = mock((path, params) => {
      if (path.startsWith("/topics/")) {
        if (params.get("startAfter") === "s14")
          return page([{ sessionId: "s15" }]);
        return page(
          Array.from({ length: 14 }, (_, i) => ({ sessionId: "s" + (i + 1) })),
          "s14"
        );
      }
      if (path.endsWith("/highlights")) return { success: true, data: [] };
      return session(path.split("/").pop()!);
    });
    const result = await hedyMaterials("fixture", topic.id, fetcher);
    expect(result.nextCursor).toBe("s14");
    expect(result.items).toHaveLength(14);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(29);
    const rest = await hedyMaterials("fixture", topic.id, fetcher, {
      after: result.nextCursor,
    });
    expect(rest.items.map(i => i.id)).toEqual(["course_a/s15"]);
    expect(rest.nextCursor).toBeUndefined();
  });
  it("stops on a repeated cursor and shortens very long lectures", async () => {
    const { fetcher, calls } = mock(path =>
      path.startsWith("/topics/")
        ? page([{ sessionId: "s" }], "s")
        : { ...session("s"), highlights: [], transcript: "n".repeat(70000) }
    );
    const result = await hedyMaterials("fixture", topic.id, fetcher);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].content?.length).toBeLessThanOrEqual(60_000);
    expect(result.warnings.join(" ")).toMatch(/shortened/);
    expect(result.warnings.join(" ")).toMatch(/cursor/);
    expect(calls).toHaveLength(3);
  });
  it("rejects bad paths, error responses and redirects without leaking the key", async () => {
    const { fetcher, calls } = mock(
      () =>
        new Response("sensitive message", {
          status: 302,
          headers: { Location: "https://example.invalid/" },
        })
    );
    await expect(hedyMaterials("fixture", "../x", fetcher)).rejects.toThrow(
      "Invalid Hedy"
    );
    await expect(
      hedyMaterials("fixture", topic.id, fetcher, { after: "bad?cursor" })
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await expect(hedyTopics("fixture", fetcher)).rejects.toThrow(
      /^Hedy request failed \(HTTP 302\)\.$/
    );
    const broken = mock(() => {
      throw new Error("sensitive message");
    });
    await expect(hedyTopics("fixture", broken.fetcher)).rejects.toThrow(
      /^No valid response from Hedy\.$/
    );
  });

  it("retains the transcript when highlights fail and removes credentials", async () => {
    const { fetcher } = mock(path => {
      if (path.startsWith("/topics/")) return page([{ sessionId: "s1" }]);
      if (path.endsWith("/highlights"))
        return new Response("unavailable", { status: 503 });
      return {
        ...session("s1"),
        session_notes:
          "https://example.invalid/?token=private Authorization: Bearer private",
      };
    });
    const result = await hedyMaterials("fixture", topic.id, fetcher);
    expect(result.items[0].content).toContain("Professor comments");
    expect(result.items[0].content).not.toContain("private");
    expect(result.warnings.join(" ")).toContain("highlights");
  });
  it("bounds large responses and stops immediately on throttling", async () => {
    const tooLarge = mock(() => new Response("x".repeat(2 * 1024 * 1024 + 1)));
    await expect(hedyTopics("fixture", tooLarge.fetcher)).rejects.toThrow(
      /2 MiB/
    );
    const pause = mock(path =>
      path.startsWith("/topics/")
        ? page([{ sessionId: "s1" }, { sessionId: "s2" }])
        : new Response("Private message", { status: 429 })
    );
    await expect(
      hedyMaterials("fixture", topic.id, pause.fetcher)
    ).rejects.toThrow("HTTP 429");
    expect(pause.calls).toHaveLength(2);
  });
});
