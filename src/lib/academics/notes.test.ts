import { describe, expect, it } from "vitest";
import type { StoredCheckpoint } from "@/lib/checkpoints/types";
import {
  chanceTheoryNotes,
  courseResumeMessage,
  courseThreads,
  formatMinutes,
  isChanceTheoryThread,
  mentionedMinutes,
  notesForCourse,
  threadMatchesCourse,
} from "./notes";

function note(id: string, thread: string, body: string, savedAt: string, extra: Partial<StoredCheckpoint> = {}): StoredCheckpoint {
  return { id, thread, body, source: "app", saved_at: savedAt, updated_at: savedAt, archived_at: null, ...extra };
}

describe("mentionedMinutes", () => {
  it("reads the time a note states", () => {
    expect(mentionedMinutes("Studied ABC 101 for 45 minutes. Reviewed thermodynamics.")).toBe(45);
    expect(mentionedMinutes("1.5 hours on problem sets")).toBe(90);
    expect(mentionedMinutes("about 2 hrs")).toBe(120);
    expect(mentionedMinutes("1h 30m of practice")).toBe(90);
    expect(mentionedMinutes("1 hour and 15 minutes")).toBe(75);
    expect(mentionedMinutes("an hour and a half of reading")).toBe(90);
    expect(mentionedMinutes("half an hour of flashcards")).toBe(30);
    expect(mentionedMinutes("a 25-minute review")).toBe(25);
    expect(mentionedMinutes("forty-five minutes")).toBe(45);
  });

  it("finds no time where none is stated", () => {
    expect(mentionedMinutes("Reviewed chapter 20. Still need entropy.")).toBeNull();
    expect(mentionedMinutes("A cart rolls at 5 m/s for 3 m")).toBeNull();
    expect(mentionedMinutes("Room 101, page 12")).toBeNull();
  });

  it("formats minutes plainly", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(90)).toBe("1 h 30 min");
    expect(formatMinutes(120)).toBe("2 h");
  });
});

describe("course notes", () => {
  const items = [
    note("1", "ABC 101", "Studied 45 minutes. Still need entropy.", "2027-01-09T20:00:00Z"),
    note("2", "ABC 101", "Did the opening question.", "2027-01-05T20:00:00Z"),
    note("3", "PREP", "Prep note", "2027-01-08T20:00:00Z"),
    note("4", "ChanceTheory", "Where CT-EXP-2 stopped", "2027-01-07T20:00:00Z"),
    note("5", "ABC 101", "Deleted", "2027-01-10T20:00:00Z", { deleted: true }),
    note("6", "XYZ 300", "A course with no folder yet", "2027-01-06T20:00:00Z"),
  ];

  it("gathers a course's notes newest first, leaving out deleted ones", () => {
    expect(notesForCourse(items, { code: "ABC 101" }, ["ABC 101"]).map((item) => item.id)).toEqual(["1", "2"]);
  });

  it("lets a subject-only thread count for its one course", () => {
    expect(threadMatchesCourse("PREP", { code: "PREP 101" }, ["PREP 101", "ABC 101"])).toBe(true);
    expect(threadMatchesCourse("PREP", { code: "PREP 101" }, ["PREP 101", "PREP 102"])).toBe(false);
    expect(threadMatchesCourse("ABC 101", { code: "abc 101" }, [])).toBe(true);
  });

  it("keeps ChanceTheory separate from coursework", () => {
    expect(chanceTheoryNotes(items).map((item) => item.id)).toEqual(["4"]);
    expect(isChanceTheoryThread("Chance Theory · reading")).toBe(true);
    expect(isChanceTheoryThread("ABC 101")).toBe(false);
  });

  it("lists folder courses first, then courses only the notes mention", () => {
    expect(courseThreads(items, ["ABC 101", "PREP 101"])).toEqual(["ABC 101", "PREP 101", "XYZ 300"]);
  });

  it("writes a resume message that marks notes as notes and names the files", () => {
    const message = courseResumeMessage(
      "ABC 101",
      notesForCourse(items, { code: "ABC 101" }, ["ABC 101"]),
      ["Study Packet.pdf", "Questions Only.txt"],
      (iso) => iso.slice(0, 10),
    );
    expect(message).toContain("Continue from where I left off on ABC 101");
    expect(message).toContain("Treat it as my working notes, not as settled facts");
    expect(message).toContain("Studied 45 minutes. Still need entropy.");
    expect(message).toContain("- 2027-01-05: Did the opening question.");
    expect(message).toContain("Files I have for ABC 101 (I can attach any of them): Study Packet.pdf; Questions Only.txt.");
  });

  it("still helps when there is no note yet", () => {
    expect(courseResumeMessage("XYZ 200", [], [], (iso) => iso)).toBe(
      "I'm picking up XYZ 200. I haven't saved a note about where I left off.",
    );
  });
});
