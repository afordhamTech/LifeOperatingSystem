import { describe, expect, it } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { savedCourses } from "../../../sync/archive";
import { chatAddress, readInbox } from "./inbox";

describe("device inbox", () => {
  it("accepts private chat links only and removes URL parameters", () => {
    const link = "https://chatgpt.com/c/12345678-aaaa";
    expect(chatAddress(link + "?extra=1#private")).toBe(link);
    for (const value of [
      "javascript:alert(1)",
      "https://chatgpt.com.evil.invalid/c/12345678",
      "https://chatgpt.com/share/12345678",
      "https://fake@chatgpt.com/c/12345678",
      "https://chatgpt.com/",
    ])
      expect(chatAddress(value)).toBeNull();
  });
  it("recognizes named local study guides separately from draft and answer files", () => {
    const root = mkdtempSync(join(tmpdir(), "book-"));
    try {
      const dir = join(root, "School/ART 110/Study/Unit 1");
      const dest = join(root, "inbox");
      mkdirSync(dir, { recursive: true });
      mkdirSync(dest);
      for (const name of [
        "Unit Study Guide",
        "Final Answer Key",
        "Draft Study Packet",
        "Exam Study Packet",
        "Written Assignment",
      ]) {
        writeFileSync(
          join(dir, "ART 110 - " + name + ".pdf"),
          "%PDF-1.4 sample" + name
        );
      }
      const first = savedCourses(root, undefined, {}, dest);
      expect(first.packets.map(p => p.state)).toEqual(["saved", "saved"]);
      const next = savedCourses(root, first, {}, dest);
      expect(next.packets).toEqual(first.packets);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("indexes a packet by course, rejects traversal and keeps the prior good PDF", () => {
    const root = mkdtempSync(join(tmpdir(), "study-pdf-"));
    try {
      const folder = join(root, "School/ART 110/Study/Unit 1");
      const dest = join(root, "inbox");
      mkdirSync(folder, { recursive: true });
      mkdirSync(dest);
      const meta = {
        schema: "exam-prep/1",
        course: "ART-110",
        packet: "Unit.pdf",
        state: "partial",
      };
      const put = (packet: string) =>
        writeFileSync(
          join(folder, "study.json"),
          JSON.stringify({ ...meta, packet })
        );
      writeFileSync(join(folder, "Unit.pdf"), "%PDF-1.4 example");
      put("Unit.pdf");
      const saved = savedCourses(root, undefined, {}, dest);
      const snapshot = readInbox({
        ...saved,
        courses: [],
        schema: "life-os-sources/1",
        checkedAt: "2026-12-12T00:00:00Z",
        warnings: [],
      });
      expect(snapshot.packets[0].file).toBe("Unit.pdf");
      put("../other.pdf");
      const newer = savedCourses(root, saved, {}, dest);
      expect(newer.archiveWarnings).toHaveLength(1);
      expect(newer.packets).toEqual(saved.packets);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("scopes saved material, keeps old snapshots on failure and isolates same-name terms", () => {
    const root = mkdtempSync(join(tmpdir(), "inbox-"));
    try {
      const dir = join(root, "School", "ART 110", "Study", "Canvas Sources");
      mkdirSync(dir, { recursive: true });
      const write = (name: string, data: string) =>
        writeFileSync(join(root, name), data);
      write(
        "Ceramics_export_20261211.md",
        "# Ceramics Export\nExported from Hedy on Dec 11, 2026\n1 session included\n\n## Glazing\nDec 3, 2026\n### Transcript\nPrimer"
      );
      write("Unrelated_export_20261211.md", "Private");
      write("School/ART 110/Study/Canvas Sources/Notes.txt", "Notes");
      symlinkSync(
        join(root, "Unrelated_export_20261211.md"),
        join(dir, "Other.md")
      );
      write("School/ART 110/Study/Assignment.txt", "Private");
      const opts = { Ceramics: "ART 110" };
      const saved = savedCourses(root, undefined, opts);
      expect(saved.archives).toHaveLength(1);
      expect(saved.archives[0].canvas.items).toHaveLength(1);
      expect(saved.archives[0].hedy.items[0].content).toContain("Primer");
      expect(JSON.stringify(saved)).not.toMatch(
        /Private|Other\.md|Assignment\.txt/
      );
      write("Ceramics_export_20261212.md", "Broken");
      const next = savedCourses(root, saved, opts);
      expect(next.archiveWarnings.length).toBe(1);
      expect(next.archives).toEqual(saved.archives);
      const row = {
        ...saved.archives[0],
        id: "123",
        active: true,
        term: "Spring",
        hedy: { items: [], warnings: [] },
        canvas: {
          warnings: [],
          items: [
            {
              id: "1",
              title: "Sample",
              kind: "assignment",
              link: "https://example.org/other",
            },
          ],
        },
      };
      const snapshot = {
        schema: "life-os-sources/1",
        checkedAt: "2026-12-12T00:00:00Z",
        courses: [row],
        warnings: [],
        ...saved,
      };
      const inbox = readInbox(snapshot);
      expect(inbox.classes.map(c => c.id)).toEqual([
        "sync-123",
        "sync-saved-ART-110",
      ]);
      expect(inbox.sources[0].link).toBeNull();
      expect(inbox.lectures).toBe(1);
      expect(() => readInbox({ ...snapshot, courses: [row, row] })).toThrow();
      expect(() => readInbox({})).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
