import { describe, expect, test } from "vitest";
import { describeAge, formatCheckpointsForAI, resumeMessage } from "./format";

const now = new Date("2026-12-15T12:00:00Z");

describe("describeAge", () => {
  test("rounds to minutes, hours and days", () => {
    expect(describeAge(new Date("2026-12-15T11:59:30Z"), now)).toBe("just now");
    expect(describeAge(new Date("2026-12-15T11:30:00Z"), now)).toBe("30 minutes ago");
    expect(describeAge(new Date("2026-12-15T09:00:00Z"), now)).toBe("3 hours ago");
    expect(describeAge(new Date("2026-12-14T11:00:00Z"), now)).toBe("1 day ago");
    expect(describeAge(new Date("2026-12-03T12:00:00Z"), now)).toBe("12 days ago");
  });
});

describe("formatCheckpointsForAI", () => {
  test("lists threads newest first and quotes each note", () => {
    const text = formatCheckpointsForAI(
      [
        { thread: "PHYS 210", body: "Torque: redo 3 and 7.", saved_at: "2026-12-10T15:00:00Z" },
        { thread: "ChanceTheory", body: "Next: CT-EXP-002.\n\nAttempt before feedback.", saved_at: "2026-12-15T09:00:00Z" },
      ],
      now,
    );
    expect(text.indexOf("## ChanceTheory")).toBeLessThan(text.indexOf("## PHYS 210"));
    expect(text).toContain("> Next: CT-EXP-002.\n>\n> Attempt before feedback.");
    expect(text).toContain("Saved 2026-12-15 09:00 UTC (3 hours ago).");
    expect(text).toContain("Fetched 2026-12-15 12:00 UTC.");
    expect(text.startsWith("# My latest checkpoints (read-only)")).toBe(true);
  });

  test("says plainly when nothing is saved", () => {
    expect(formatCheckpointsForAI([], now)).toContain("No checkpoints are saved yet.");
  });
});

describe("resumeMessage", () => {
  test("keeps the note word for word under a one-line lead", () => {
    expect(resumeMessage({ thread: "MCAT", body: "  CARS passage 4 next  ", saved_at: "x" }, "Mon Dec 14, 9:00 PM")).toBe(
      "Continue from where I left off on MCAT. This is my checkpoint from Mon Dec 14, 9:00 PM, in my own words:\n\nCARS passage 4 next",
    );
  });
});
