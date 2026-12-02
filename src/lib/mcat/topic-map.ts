// Plan-day topics are free text ("buffers", "amino acids"); the catalog is
// keyed by slug. This explicit map decides which catalog topic a plan day's
// session is attributed to (spec §15.5). Ambiguous days map to null, so the
// user picks a topic rather than silently logging against the wrong one.
import type { McatTopic } from "@/lib/mcat/foundation";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { rankWeakTopics } from "@/lib/mcat/ranking";

/** "weakest" resolves to the user's current weakest topic at lookup time. */
export const MCAT_TEMPLATE_TOPIC_MAP: Record<string, string | null> = {
  orientation: "welcome-and-how-to-use-the-course-mcat-course-orientation",
  "error log setup": "welcome-and-how-to-use-the-course-mistake-review-workflow",
  "error log": "welcome-and-how-to-use-the-course-mistake-review-workflow",
  "error-log tightening": "welcome-and-how-to-use-the-course-mistake-review-workflow",
  "acid-base chemistry": "chemical-processes-acid-base-chemistry",
  buffers: "chemical-processes-buffers",
  titrations: "chemical-processes-titrations",
  stoichiometry: "chemical-processes-stoichiometry",
  "cell membranes": "cells-cell-membranes",
  "organelles / cell signaling": "cells-organelles",
  "amino acids": "biomolecules-amino-acids",
  "fluids/waves overview": "physical-processes-fluids-overview",
  "psychology attention/consciousness": "processing-the-environment-attention",
  "biology passage basics": "biological-and-biochemical-practice-passages-biology-passage-reading",
  "graph interpretation": "biological-and-biochemical-practice-passages-graph-interpretation-in-bio-passages",
  "CARS baseline": "cars-practice-cars-main-idea",
  "CARS main idea": "cars-practice-cars-main-idea",
  "CARS reasoning": "cars-practice-cars-reasoning-within-the-text",
  "CARS tone/evidence": "cars-practice-cars-tone-and-author-attitude",
  "weak-topic review": "weakest",
  // Too broad to attribute to one topic.
  "CARS passage skills": null,
  "practice passage stamina": null,
  "simulated blocks": null,
  "controlled diagnostic": null,
  "revision checkpoint": null,
};

export function topicIdForOccurrence(
  occurrence: Pick<McatPlanOccurrence, "topic">,
  topics: McatTopic[],
): string | null {
  const key = occurrence.topic;
  if (!key || !Object.hasOwn(MCAT_TEMPLATE_TOPIC_MAP, key)) return null;
  const mapped = MCAT_TEMPLATE_TOPIC_MAP[key];
  if (mapped === null) return null;
  if (mapped === "weakest") return rankWeakTopics(topics, 1)[0]?.id ?? null;
  return topics.some((topic) => topic.id === mapped) ? mapped : null;
}
