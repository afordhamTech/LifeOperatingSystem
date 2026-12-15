import { describe, expect, test } from "vitest";
import { chatGptUrl, claudeUrl, fitsInLink, readCaptureFragment, readLinkUrl } from "./links";

describe("chat links", () => {
  test("carry a short message in the link", () => {
    expect(chatGptUrl("Continue on MCAT & CARS")).toBe("https://chatgpt.com/?q=Continue%20on%20MCAT%20%26%20CARS");
    expect(claudeUrl("hi there")).toBe("https://claude.ai/new?q=hi%20there");
    expect(fitsInLink("hi")).toBe(true);
  });

  test("open an empty chat when the message is too long for a link", () => {
    const long = "x".repeat(7000);
    expect(fitsInLink(long)).toBe(false);
    expect(chatGptUrl(long)).toBe("https://chatgpt.com/");
    expect(claudeUrl(long)).toBe("https://claude.ai/new");
  });
});

describe("readCaptureFragment", () => {
  test("decodes what a Shortcut put after #capture=", () => {
    expect(readCaptureFragment("#capture=PHYS%20210%3A%20torque%20%26%20levers%0Anext%3A%20problem%207")).toBe(
      "PHYS 210: torque & levers\nnext: problem 7",
    );
    expect(readCaptureFragment("#capture=left+off+here")).toBe("left off here");
  });

  test("ignores other fragments, empty text and broken encoding", () => {
    expect(readCaptureFragment("")).toBeNull();
    expect(readCaptureFragment("#section-2")).toBeNull();
    expect(readCaptureFragment("#capture=%20%20")).toBeNull();
    expect(readCaptureFragment("#capture=%E0%A4%A")).toBeNull();
  });
});

describe("readLinkUrl", () => {
  test("builds the private link on the current site", () => {
    expect(readLinkUrl("https://chancetheory.app/", "abc")).toBe("https://chancetheory.app/api/checkpoints/abc");
  });
});
