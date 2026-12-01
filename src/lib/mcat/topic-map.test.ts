import { describe, expect, test } from "vitest";
import { getSeedMcatTopics } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import { MCAT_TEMPLATE_TOPIC_MAP, topicIdForOccurrence } from "./topic-map";

function allTemplateTopics(): string[] {
  const topics = new Set<string>();
  // Every start weekday, in case the generator's rules depend on it.
  for (let day = 1; day <= 7; day += 1) {
    const start = `2026-06-0${day}`;
    for (const occurrence of generateMcatPhase0PlanOccurrences(start, { today: start })) {
      if (occurrence.topic) topics.add(occurrence.topic);
    }
  }
  return [...topics];
}

describe("template topic → catalog topic map (spec §15.5)", () => {
  test("every topic the Phase 0 generator produces has an explicit entry", () => {
    const missing = allTemplateTopics().filter((topic) => !(topic in MCAT_TEMPLATE_TOPIC_MAP));
    expect(missing).toEqual([]);
  });

  test("every mapped id exists in the code catalog", () => {
    const catalogIds = new Set(getSeedMcatTopics().map((topic) => topic.id));
    const unknown = Object.values(MCAT_TEMPLATE_TOPIC_MAP).filter(
      (id): id is string => typeof id === "string" && id !== "weakest" && !catalogIds.has(id),
    );
    expect(unknown).toEqual([]);
  });

  test("a mapped plan topic resolves to its catalog id", () => {
    expect(topicIdForOccurrence({ topic: "buffers" }, getSeedMcatTopics())).toBe("chemical-processes-buffers");
  });

  test("an ambiguous or missing plan topic gets no default", () => {
    expect(topicIdForOccurrence({ topic: "simulated blocks" }, getSeedMcatTopics())).toBeNull();
    expect(topicIdForOccurrence({ topic: null }, getSeedMcatTopics())).toBeNull();
    expect(topicIdForOccurrence({ topic: "something new" }, getSeedMcatTopics())).toBeNull();
  });

  test("weak-topic review resolves to the user's current weakest topic", () => {
    const topics = getSeedMcatTopics().map((topic) =>
      topic.id === "biomolecules-enzyme-basics" ? { ...topic, weakness: 10 } : topic,
    );
    expect(topicIdForOccurrence({ topic: "weak-topic review" }, topics)).toBe("biomolecules-enzyme-basics");
  });

  test("weak-topic review never lands on a 'Delay Until Coursework' topic", () => {
    const topics = getSeedMcatTopics();
    const id = topicIdForOccurrence({ topic: "weak-topic review" }, topics);
    expect(topics.find((t) => t.id === id)?.priorityLabel).not.toBe("Delay Until Coursework");
  });
});
