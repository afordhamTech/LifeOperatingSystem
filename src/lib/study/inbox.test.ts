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
import { readInbox } from "./inbox";

describe("device inbox", () => {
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
