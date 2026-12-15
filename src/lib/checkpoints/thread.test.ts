import { describe, expect, test } from "vitest";
import { guessThread, matchKnownThread, normalizeThread } from "./thread";

describe("guessThread", () => {
  test("recognises ChanceTheory checkpoints and the Daily Command", () => {
    expect(guessThread("CT-CP-006 Resume here: Bayes near-transfer exercise is next")).toBe("ChanceTheory");
    expect(guessThread("From the daily command: finished the base-rate problem")).toBe("ChanceTheory");
  });

  test("recognises MCAT and Connex work", () => {
    expect(guessThread("Stopped at CARS passage 4, timing was the issue")).toBe("MCAT");
    expect(guessThread("AAMC FL1 review, got through C/P")).toBe("MCAT");
    expect(guessThread("Connex pilot plan: waiting on the IT security answers")).toBe("Connex");
  });

  test("reads course codes, upper or lower case for known departments", () => {
    expect(guessThread("PHY 141: torque problems 3-7 still shaky")).toBe("PHY 141");
    expect(guessThread("bio171 gene regulation, redo the operon question")).toBe("BIO 171");
    expect(guessThread("HON-200 reading response half done")).toBe("HON 200");
  });

  test("doesn't turn checkpoint ids, rooms or pages into courses", () => {
    expect(guessThread("Left off at page 123 of the reading")).toBe("General");
    expect(guessThread("Meeting moved to room 101")).toBe("General");
    expect(guessThread("CP-006 notes")).toBe("General");
  });

  test("an explicit label wins", () => {
    expect(guessThread("Thread: Trading lab\nBacktest of the momentum idea is set up")).toBe("Trading lab");
    expect(guessThread("Trading lab: wrote the pre-trade hypothesis", ["Trading lab"])).toBe("Trading lab");
  });

  test("uses the existing spelling of a known thread", () => {
    expect(guessThread("worked on the mcat plan", ["Mcat"])).toBe("Mcat");
    expect(guessThread("Back to the reading lab notes on Hume", ["Reading lab"])).toBe("Reading lab");
  });

  test("falls back to General", () => {
    expect(guessThread("")).toBe("General");
    expect(guessThread("Stopped halfway through the essay outline")).toBe("General");
  });
});

describe("normalizeThread and matchKnownThread", () => {
  test("tidies names and upper-cases course codes", () => {
    expect(normalizeThread("  phy   141 ")).toBe("PHY 141");
    expect(normalizeThread("Reading   lab")).toBe("Reading lab");
    expect(normalizeThread("   ")).toBe("General");
    expect(normalizeThread("x".repeat(100))).toHaveLength(80);
  });

  test("matches known threads without caring about case", () => {
    expect(matchKnownThread("chancetheory", ["ChanceTheory"])).toBe("ChanceTheory");
    expect(matchKnownThread("New one", ["ChanceTheory"])).toBe("New one");
  });
});
