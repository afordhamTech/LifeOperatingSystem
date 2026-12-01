import { describe, expect, test } from "vitest";
import type { McatErrorLog } from "./foundation";
import { getSeedMcatTopics } from "./foundation";
import { rankRecentErrors, rankWeakTopics } from "./ranking";

describe("deterministic rankings (spec §14.6)", () => {
  test("weak topics: weakness desc, then urgency desc, then review date asc (nulls last), then id", () => {
    const seed = getSeedMcatTopics();
    const pick = (i: number, over: Partial<(typeof seed)[number]>) => ({ ...seed[i], ...over });
    const topics = [
      pick(0, { id: "d", weakness: 9, retestUrgency: 5, nextReviewDate: null }),
      pick(1, { id: "c", weakness: 9, retestUrgency: 5, nextReviewDate: "2026-06-03" }),
      pick(2, { id: "b", weakness: 9, retestUrgency: 7, nextReviewDate: null }),
      pick(3, { id: "a", weakness: 10, retestUrgency: 1, nextReviewDate: null }),
      pick(4, { id: "e", weakness: 9, retestUrgency: 5, nextReviewDate: null }),
    ];
    expect(rankWeakTopics(topics, 5).map((t) => t.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("weak topics are limited to the requested count", () => {
    expect(rankWeakTopics(getSeedMcatTopics(), 5)).toHaveLength(5);
  });

  test("weak topics leave out 'Delay Until Coursework' topics, even the weakest", () => {
    const seed = getSeedMcatTopics();
    const delayed = seed.find((t) => t.priorityLabel === "Delay Until Coursework")!;
    const topics = seed.map((t) => (t.id === delayed.id ? { ...t, weakness: 10, retestUrgency: 10 } : t));
    const ranked = rankWeakTopics(topics, 5);
    expect(ranked.map((t) => t.id)).not.toContain(delayed.id);
    expect(ranked.every((t) => t.priorityLabel !== "Delay Until Coursework")).toBe(true);
    // With seed values the delayed topics (weakness 8) used to fill all five slots.
    expect(rankWeakTopics(seed, 5).every((t) => t.priorityLabel !== "Delay Until Coursework")).toBe(true);
  });

  test("recent errors: unresolved only, date desc, then created_at desc, then id, max 10", () => {
    const errors: McatErrorLog[] = Array.from({ length: 14 }, (_, i) => ({
      id: `e${String(i).padStart(2, "0")}`,
      date: i < 2 ? "2026-05-31" : "2026-05-30",
      topicId: "t",
      type: "Concept gap",
      note: "",
      resolved: i === 13,
      createdAt: `2026-05-30T00:00:${String(i).padStart(2, "0")}Z`,
    }));
    const ranked = rankRecentErrors(errors, 10);
    expect(ranked).toHaveLength(10);
    expect(ranked.slice(0, 3).map((e) => e.id)).toEqual(["e01", "e00", "e12"]);
    expect(ranked.some((e) => e.resolved)).toBe(false);
  });
});
