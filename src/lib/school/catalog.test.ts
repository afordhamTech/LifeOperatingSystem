import { describe, expect, it } from "vitest";
import { buildCatalog, countFiles, courseCodeOf, findCourse, folderTree, type FolderEntry } from "./catalog";

// A made-up folder shaped like a real one: working course folders at the
// top, a term folder of packets with a Start Here page, and an archive.
function tree(paths: string[]): FolderEntry[] {
  const folders = new Set<string>();
  const entries: FolderEntry[] = [];
  for (const path of paths) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index += 1) folders.add(parts.slice(0, index).join("/"));
    if (!path.endsWith("/")) entries.push({ path, kind: "file" });
  }
  for (const folder of folders) entries.push({ path: folder, kind: "directory" });
  return entries;
}

const SAMPLE = tree([
  "ABC 101/Assignments/Lab 1.docx",
  "ABC 101/Study/Notes.md",
  "XYZ 200/Assignments/Essay.docx",
  "OLD 110/Study/Review.pdf",
  "Winter term/Start Here.html",
  "Winter term/ABC 101/packets/ABC 101 - Study Packet.pdf",
  "Winter term/ABC 101/packets/Opening practice/first-question.txt",
  "Winter term/ABC 101/packets/Slides/Slides+Ch.+2.pdf",
  "Winter term/ABC 101/packets/Slides/Slides+Ch.+10.pdf",
  "Winter term/Exam Prep/packets/Exam Prep - Guide.pdf",
  "Archive/Start Here.html",
  "Archive/OLD 110/packets/OLD 110 - Final Packet.pdf",
  "Archive/OLD 110/packets/Keys/Final key.pdf",
  "Planning/Notes export.html",
  "OLD 110 - Loose Packet.pdf",
  ".DS_Store",
  "Winter term/ABC 101/packets/.DS_Store",
]);

describe("courseCodeOf", () => {
  it("reads course codes from folder names", () => {
    expect(courseCodeOf("ABC 101")).toBe("ABC 101");
    expect(courseCodeOf("abc-101 notes")).toBe("ABC 101");
    expect(courseCodeOf("MATH220")).toBe("MATH 220");
    expect(courseCodeOf("Winter term")).toBeNull();
    expect(courseCodeOf("Room 101")).toBeNull();
    expect(courseCodeOf("Packets")).toBeNull();
  });
});

describe("buildCatalog", () => {
  const catalog = buildCatalog(SAMPLE);

  it("finds every course in every place it lives, without a course list", () => {
    expect(catalog.courses.map((course) => course.code)).toEqual(["ABC 101", "Exam Prep", "XYZ 200", "OLD 110"]);
    const abc = findCourse(catalog, "ABC 101")!;
    expect(abc.locations.map((location) => location.path)).toEqual(["Winter term/ABC 101", "ABC 101"]);
    expect(abc.archived).toBe(false);
  });

  it("counts a course as archived once its packets are in an archive folder", () => {
    const old = findCourse(catalog, "OLD 110")!;
    expect(old.archived).toBe(true);
    expect(old.locations.map((location) => [location.path, location.archived])).toEqual([
      ["OLD 110", false],
      ["Archive/OLD 110", true],
    ]);
    expect(old.looseFiles).toEqual(["OLD 110 - Loose Packet.pdf"]);
  });

  it("lists the Start Here pages as entry points, archive last", () => {
    expect(catalog.pages.map((page) => [page.label, page.archived])).toEqual([
      ["Planning · Notes export", false],
      ["Winter term · Start Here", false],
      ["Archive · Start Here", true],
    ]);
  });

  it("skips system files and counts what is there", () => {
    expect(catalog.fileCount).toBe(15);
    expect(SAMPLE.some((entry) => entry.path.endsWith(".DS_Store"))).toBe(true);
  });

  it("finds a course by its subject alone when only one course has it", () => {
    expect(findCourse(catalog, "abc")?.code).toBe("ABC 101");
    expect(findCourse(catalog, "nope")).toBeNull();
    expect(findCourse(null, "ABC 101")).toBeNull();
  });

  it("puts a course that is current somewhere in the current list", () => {
    const moved = buildCatalog(tree(["Archive/ABC 101/packets/a.pdf", "Spring/ABC 101/packets/b.pdf"]));
    expect(findCourse(moved, "ABC 101")?.archived).toBe(false);
  });
});

describe("folderTree", () => {
  it("shows a course folder the way Finder does: files first, numbers in order", () => {
    const nodes = folderTree(SAMPLE, "Winter term/ABC 101");
    expect(nodes.map((node) => node.name)).toEqual(["packets"]);
    const packets = nodes[0].children;
    expect(packets.map((node) => `${node.kind}:${node.name}`)).toEqual([
      "file:ABC 101 - Study Packet.pdf",
      "directory:Opening practice",
      "directory:Slides",
    ]);
    expect(packets[2].children.map((node) => node.name)).toEqual(["Slides+Ch.+2.pdf", "Slides+Ch.+10.pdf"]);
    expect(countFiles(nodes)).toBe(4);
  });
});
