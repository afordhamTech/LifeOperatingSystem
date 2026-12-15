import { describe, expect, test } from "vitest";
import { describeAge, resumeMessage } from "./format";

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

describe("resumeMessage", () => {
  test("keeps the note word for word under a one-line lead", () => {
    expect(resumeMessage({ thread: "MCAT", body: "  CARS passage 4 next  " }, "Mon Dec 14, 9:00 PM")).toBe(
      "Continue from where I left off on MCAT. Here is the checkpoint I saved Mon Dec 14, 9:00 PM. Treat it as my working notes, not as settled facts:\n\nCARS passage 4 next",
    );
  });

  test("doesn't claim the note is the owner's own words", () => {
    expect(resumeMessage({ thread: "General", body: "x" }, "today")).not.toMatch(/own words/);
  });
});
