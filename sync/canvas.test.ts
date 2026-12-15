import { describe, expect, it } from "vitest";
import { canvasCourses, canvasMaterials } from "./canvas";

const origin = "https://merceru.instructure.com";
const courses = origin + "/api/v1/courses";
const base = courses + "/42";
const response = (value: unknown, next?: string) =>
  Response.json(
    value,
    next ? { headers: { Link: "<" + next + '>; rel="next"' } } : undefined
  );
function mock(reply: (url: URL) => Response) {
  const requested: URL[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    requested.push(url);
    expect(url.origin).toBe(origin);
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("manual");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer fake");
    return reply(url);
  };
  return { fetcher, requested };
}

describe("Mercer Canvas course discovery", () => {
  it("retains active student courses across pages, preserving large IDs", async () => {
    const { fetcher, requested } = mock(url => {
      if (url.searchParams.has("page"))
        return response([
          {
            id: "123456789012345678",
            name: "Course 2",
            course_code: "PHYS 100",
          },
          { id: 42, name: "Duplicate" },
        ]);
      return response(
        [
          {
            id: 42,
            name: "Biology",
            term: { name: "Spring 2027" },
            course_code: "BIO 101",
            workflow_state: "available",
            enrollments: [{ type: "student", enrollment_state: "active" }],
          },
          { id: 43, name: "Old", workflow_state: "completed" },
          { id: 44, name: "Other", enrollments: [{ type: "teacher" }] },
          {
            id: 45,
            name: "Expired",
            enrollments: [{ type: "student", enrollment_state: "completed" }],
          },
          { id: 46, name: "Blocked", access_restricted_by_date: true },
          { id: 47 },
        ],
        courses + "?page=2&enrollment_state=active&enrollment_type=student"
      );
    });
    const rows = await canvasCourses("fake", fetcher);
    expect(requested).toHaveLength(2);
    expect(requested[0].searchParams.get("enrollment_state")).toBe("active");
    expect(requested[0].searchParams.get("enrollment_type")).toBe("student");
    expect(requested[0].searchParams.get("include[]")).toBe("term");
    expect(rows.map(r => r.id)).toEqual(["42", "123456789012345678"]);
    expect(rows[1].term).toBeNull();
  });
  it.each([
    "https://offsite.invalid/api/v1/courses?page=2",
    base + "/files?page=2",
    courses + "?access_token=private",
  ])("rejects unexpected pagination destination %s", async link => {
    const { fetcher, requested } = mock(() => response([], link));
    await expect(canvasCourses("fake", fetcher)).rejects.toThrow("incomplete");
    expect(requested).toHaveLength(1);
  });
  it("refuses redirects and reports no raw auth data", async () => {
    const { fetcher, requested } = mock(
      () =>
        new Response("private auth response", {
          status: 302,
          headers: { Location: "https://offsite.invalid" },
        })
    );
    await expect(canvasCourses("fake", fetcher)).rejects.toThrow(
      /^Canvas returned HTTP 302\.$/
    );
    expect(requested).toHaveLength(1);
  });
});

describe("Canvas study materials", () => {
  it("imports course sources and never fetches a linked file, LTI activity or quiz attempt", async () => {
    const { fetcher, requested } = mock(url => {
      const suffix = url.origin + url.pathname;
      if (suffix === base)
        return response({ id: 42, syllabus_body: "<p>Chapter 1 &amp; 2</p>" });
      if (suffix === base + "/discussion_topics")
        return response([
          {
            id: 5,
            title: "Review",
            message:
              "<p>Use chapter 1</p><a href='https://other.invalid?verifier=secret'>Link</a><script>private</script>",
            posted_at: "2027-01-06T04:59:00Z",
          },
        ]);
      if (suffix === base + "/assignments")
        return response([
          {
            id: 1,
            name: "Writing",
            description: "<p>Bring a pencil.</p>",
            due_at: "2027-01-06T04:59:00Z",
          },
          {
            id: 2,
            name: "Quiz",
            quiz_id: 3,
            description: "private quiz content",
          },
          { id: 6, name: "Locked", locked_for_user: true },
        ]);
      if (suffix === base + "/quizzes")
        return response([
          { id: 3, title: "Quiz", description: "private" },
          { id: 4, title: "Ungraded", description: "private" },
        ]);
      if (suffix === base + "/pages")
        return response([
          {
            page_id: 12,
            url: "review",
            title: "Review text",
            body: "<p>Focus on friction.</p>https://a.invalid/?access_token=private",
          },
          { page_id: 13, title: "Hidden", published: false },
        ]);
      if (suffix === base + "/files") {
        if (url.searchParams.has("page"))
          return response([
            { id: 16, display_name: "Lecture 2.pptx", size: 222 },
          ]);
        return response(
          [
            {
              id: 15,
              display_name: "Review.pdf",
              size: 100,
              url: origin + "/files/15/download?verifier=private",
            },
            { id: 17, display_name: "Hidden", hidden_for_user: true },
          ],
          base + "/files?page=2"
        );
      }
      if (suffix === base + "/modules")
        return response([
          {
            id: 10,
            name: "Week 1",
            items_count: 2,
            items: [
              { title: "Handout" },
              {
                title: "Secret locked",
                content_details: { locked_for_user: true },
              },
            ],
          },
          { id: 11, name: "Week 2", items_count: 1 },
          { id: 12, name: "Secret locked", state: "locked" },
        ]);
      if (suffix === base + "/modules/11/items")
        return response([
          {
            title: "Quiz link",
            type: "ExternalTool",
            external_url: "https://tool.invalid",
          },
        ]);
      throw Error("Unexpected request");
    });
    const { items, warnings } = await canvasMaterials("fake", "42", fetcher);
    expect(requested).toHaveLength(9);
    expect(warnings).toEqual([]);
    expect(
      requested
        .find(u => u.pathname.endsWith("/discussion_topics"))
        ?.searchParams.get("only_announcements")
    ).toBe("true");
    expect(
      requested
        .find(u => u.pathname.endsWith("/pages"))
        ?.searchParams.get("include[]")
    ).toBe("body");
    expect(items.find(i => i.kind === "syllabus")?.content).toBe(
      "Chapter 1 & 2"
    );
    expect(items.find(i => i.kind === "assignment")).toMatchObject({
      date: "2027-01-05",
      title: "Writing",
      id: "42:assignments:1",
      content: expect.stringContaining("Bring a pencil"),
    });
    expect(items.filter(i => i.kind === "quiz")).toHaveLength(2);
    expect(items.filter(i => i.kind === "quiz").every(i => !i.content)).toBe(
      true
    );
    expect(items.find(i => i.kind === "announcement")?.content).toContain(
      "Use chapter 1"
    );
    expect(items.find(i => i.kind === "slides")).toMatchObject({
      title: "Lecture 2.pptx",
      content: "222 bytes",
    });
    expect(items.find(i => i.kind === "reading")?.link).toBe(
      origin + "/courses/42/pages/review"
    );
    expect(items.filter(i => i.kind === "module").map(i => i.content)).toEqual([
      "Handout",
      "Quiz link",
    ]);
    expect(JSON.stringify(items)).not.toMatch(
      /private|access_token|Hidden|Secret locked|download|Locked|verifier|offsite|secret|<p>/
    );
  });

  it("preserves available sections when some collections return errors, HTML or invalid links", async () => {
    const { fetcher, requested } = mock(url => {
      if (url.href.startsWith(base + "?"))
        return response({ syllabus_body: "Syllabus" });
      if (url.pathname.endsWith("pages"))
        return new Response("<html>private</html>");
      if (url.pathname.endsWith("files"))
        return response(
          [{ id: 23, display_name: "Slides" }],
          base + "/files?page=2&verifier=secret"
        );
      if (url.pathname.endsWith("assignments"))
        return new Response("private", { status: 403 });
      if (url.pathname.endsWith("quizzes"))
        return new Response("[]", {
          headers: {
            "content-type": "application/json",
            "content-length": "5000000",
          },
        });
      return response([]);
    });
    const result = await canvasMaterials("fake", "42", fetcher);
    expect(result.items.map(x => x.title)).toEqual([
      "Course syllabus",
      "Slides",
    ]);
    expect(result.warnings).toHaveLength(4);
    expect(JSON.stringify(result)).not.toMatch(/secret|private/);
    expect(requested).toHaveLength(7);
  });
  it("caps HTTP reads and resumes the right module item page", async () => {
    const { fetcher, requested } = mock(url => {
      if (url.href.startsWith(base + "?")) return response({});
      if (url.pathname.endsWith("/modules"))
        return response([{ id: 12, name: "Week 1", items_count: 30 }]);
      if (url.pathname.endsWith("/items")) {
        const n = Number(url.searchParams.get("page") ?? 1);
        return response(
          [{ title: "Item " + n }],
          n < 30 ? base + "/modules/12/items?page=" + (n + 1) : undefined
        );
      }
      return response([]);
    });
    const result = await canvasMaterials("fake", "42", fetcher);
    expect(requested).toHaveLength(35);
    expect(result.nextCursor).toBeTruthy();
    const last = await canvasMaterials("fake", "42", fetcher, {
      after: result.nextCursor,
    });
    expect(last.nextCursor).toBeUndefined();
    expect(last.items.map(i => i.content)).toEqual(["Item 29", "Item 30"]);
    expect(new Set([...result.items, ...last.items].map(i => i.id)).size).toBe(
      30
    );
    await expect(
      canvasMaterials("fake", "43", fetcher, { after: result.nextCursor })
    ).rejects.toThrow("resume");
  });
  it("stops at rate limits and resumes from that collection", async () => {
    const { fetcher, requested } = mock(url =>
      url.pathname.endsWith("/assignments") && requested.length === 3
        ? new Response("private", { status: 429 })
        : url.href.startsWith(base + "?")
          ? response({})
          : response([])
    );
    const result = await canvasMaterials("fake", "42", fetcher);
    expect(requested).toHaveLength(3);
    expect(result.warnings).toEqual(["Canvas rate limit reached."]);
    await canvasMaterials("fake", "42", fetcher, { after: result.nextCursor });
    expect(requested[3].pathname).toBe(requested[2].pathname);
  });
  it("rejects invalid course IDs and untrusted cursor queries before making requests", async () => {
    const { fetcher, requested } = mock(() => response([]));
    await expect(
      canvasMaterials("fake", "42/assignments", fetcher)
    ).rejects.toThrow();
    await expect(
      canvasMaterials("fake", "42", fetcher, {
        after: JSON.stringify({
          course: "42",
          section: 1,
          query: "?access_token=foo",
        }),
      })
    ).rejects.toThrow();
    expect(requested).toHaveLength(0);
  });
});
