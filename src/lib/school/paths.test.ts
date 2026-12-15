import { describe, expect, it } from "vitest";
import { compareNames, displayPath, extensionOf, fileKind, isHiddenName, resolveLink, viewType } from "./paths";

describe("resolveLink", () => {
  const page = "Term/Start Here.html";

  it("follows a relative link to a packet, decoding the name and keeping the page number", () => {
    expect(resolveLink(page, "ABC%20101/packets/Notes%2BCh.%2B20.pdf#page=22")).toEqual({
      kind: "file",
      path: "Term/ABC 101/packets/Notes+Ch.+20.pdf",
      fragment: "page=22",
    });
  });

  it("climbs to a sibling folder's page", () => {
    expect(resolveLink(page, "../Archive/Start%20Here.html")).toEqual({
      kind: "file",
      path: "Archive/Start Here.html",
      fragment: "",
    });
  });

  it("treats anchors as places on the same page", () => {
    expect(resolveLink(page, "#exams")).toEqual({ kind: "same-page", fragment: "exams" });
    expect(resolveLink(page, "")).toEqual({ kind: "same-page", fragment: "" });
  });

  it("refuses to leave the connected folder", () => {
    expect(resolveLink(page, "../../secret.txt").kind).toBe("outside");
    expect(resolveLink(page, "/etc/hosts").kind).toBe("outside");
    expect(resolveLink("Start Here.html", "../x.pdf").kind).toBe("outside");
  });

  it("doesn't let an encoded slash or dot-dot sneak through", () => {
    expect(resolveLink(page, "a%2F..%2F..%2Fb.txt").kind).toBe("blocked");
    expect(resolveLink(page, "%2E%2E/%2E%2E/b.txt").kind).toBe("outside");
  });

  it("sends web links to the web and blocks everything else", () => {
    expect(resolveLink(page, "https://example.com/a?b=1")).toEqual({ kind: "web", url: "https://example.com/a?b=1" });
    expect(resolveLink(page, "//example.com/a")).toEqual({ kind: "web", url: "https://example.com/a" });
    expect(resolveLink(page, "javascript:alert(1)").kind).toBe("blocked");
    expect(resolveLink(page, "file:///Users/x/a.pdf").kind).toBe("blocked");
    expect(resolveLink(page, "mailto:a@example.com").kind).toBe("blocked");
  });

  it("ignores a query string on a local file", () => {
    expect(resolveLink(page, "./notes.txt?v=2#top")).toEqual({ kind: "file", path: "Term/notes.txt", fragment: "top" });
  });
});

describe("file kinds", () => {
  it("shows PDFs, text and pictures in a tab, and downloads office files", () => {
    expect(viewType("a/b.PDF")).toBe("application/pdf");
    expect(viewType("Questions Only.txt")).toBe("text/plain;charset=utf-8");
    expect(viewType("index.csv")).toBe("text/plain;charset=utf-8");
    expect(viewType("plan.ics")).toBe("text/plain;charset=utf-8");
    expect(viewType("figure.png")).toBe("image/png");
    expect(viewType("deck.pptx")).toBeNull();
    expect(viewType("drawing.svg")).toBeNull();
    expect(fileKind("Start Here.html")).toBe("html");
    expect(viewType("Start Here.html")).toBeNull();
  });

  it("reads extensions and skips system files", () => {
    expect(extensionOf("a.b/Notes")).toBe("");
    expect(extensionOf(".hidden")).toBe("");
    expect(isHiddenName(".DS_Store")).toBe(true);
    expect(isHiddenName("~$Essay.docx")).toBe(true);
    expect(isHiddenName("Essay.docx")).toBe(false);
  });

  it("sorts like Finder and shows paths with arrows", () => {
    expect(["Ch. 10.pdf", "ch. 2.pdf", "Ch. 1.pdf"].sort(compareNames)).toEqual(["Ch. 1.pdf", "ch. 2.pdf", "Ch. 10.pdf"]);
    expect(displayPath("Term/ABC 101/packets")).toBe("Term › ABC 101 › packets");
  });
});
