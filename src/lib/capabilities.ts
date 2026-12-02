import type { DomainPipeline } from "@/lib/life-domains";

/**
 * The capability portfolio (Life OS vision §IV).
 *
 * Capabilities are what let you operate well inside the domains. They are a
 * pick list for choosing a few to develop at a time, not a scorecard: nothing
 * here is rated, and the only "progress" is evidence from real experiments.
 */

export const CAPABILITY_KEYS = [
  "learning",
  "reasoning",
  "communication",
  "social_adaptability",
  "negotiation",
  "leadership",
  "physical_strength",
  "financial_reasoning",
  "technical_fluency",
  "scientific_reasoning",
  "creativity",
  "practical_competence",
  "emotional_regulation",
  "situational_awareness",
  "judgment",
  "follow_through",
  "adaptability",
] as const;

export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export type CapabilityDefinition = {
  key: CapabilityKey;
  label: string;
  /** What evidence of development looks like (vision §IV table). */
  evidence: string;
  /**
   * A development pipeline the vision gives this capability its own system
   * for (§III.3 social development, §III.12 practical competence).
   */
  pipeline?: DomainPipeline;
};

export const CAPABILITIES: readonly CapabilityDefinition[] = [
  {
    key: "learning",
    label: "Learning",
    evidence: "Mastering unfamiliar material independently",
  },
  {
    key: "reasoning",
    label: "Reasoning",
    evidence: "Reaching defensible conclusions from incomplete information",
  },
  {
    key: "communication",
    label: "Communication",
    evidence: "Explaining complex ideas clearly",
  },
  {
    key: "social_adaptability",
    label: "Social adaptability",
    evidence: "Participating comfortably across different environments",
    pipeline: {
      name: "Social development",
      steps: [
        "Exposure",
        "Interaction",
        "Reflection",
        "Targeted practice",
        "Further exposure",
      ],
    },
  },
  {
    key: "negotiation",
    label: "Negotiation",
    evidence: "Navigating competing interests and reaching useful agreements",
  },
  {
    key: "leadership",
    label: "Leadership",
    evidence: "Coordinating people toward meaningful outcomes",
  },
  {
    key: "physical_strength",
    label: "Physical strength",
    evidence: "Demonstrable improvement in physical performance",
  },
  {
    key: "financial_reasoning",
    label: "Financial reasoning",
    evidence: "Making informed decisions involving money and risk",
  },
  {
    key: "technical_fluency",
    label: "Technical fluency",
    evidence: "Understanding and directing technical work",
  },
  {
    key: "scientific_reasoning",
    label: "Scientific reasoning",
    evidence: "Designing investigations and interpreting evidence",
  },
  {
    key: "creativity",
    label: "Creativity",
    evidence: "Producing original and worthwhile ideas",
  },
  {
    key: "practical_competence",
    label: "Practical competence",
    evidence: "Solving ordinary problems independently",
    pipeline: {
      name: "Practical competence",
      steps: [
        "Encounter a need",
        "Learn",
        "Perform",
        "Verify",
        "Remember the reusable knowledge",
      ],
    },
  },
  {
    key: "emotional_regulation",
    label: "Emotional regulation",
    evidence: "Responding constructively under difficult conditions",
  },
  {
    key: "situational_awareness",
    label: "Situational awareness",
    evidence: "Recognizing relevant changes and opportunities",
  },
  {
    key: "judgment",
    label: "Judgment",
    evidence: "Choosing appropriate actions rather than merely possible actions",
  },
  {
    key: "follow_through",
    label: "Follow-through",
    evidence: "Reliably fulfilling meaningful commitments",
  },
  {
    key: "adaptability",
    label: "Adaptability",
    evidence: "Adjusting when circumstances invalidate an original plan",
  },
];

export type ExperimentTemplate = {
  capability: CapabilityKey;
  objective: string;
  practice: string;
  evidenceSought: string;
};

/**
 * The worked examples from the vision's "Capability experiments" table. A
 * template fills in the practice and the evidence; the objective is left for
 * you to make concrete (§IV warns against abstract goals).
 */
export const EXPERIMENT_TEMPLATES: readonly ExperimentTemplate[] = [
  {
    capability: "communication",
    objective: "Better storytelling",
    practice: "Recount an interesting experience in conversation",
    evidenceSought: "Ability to communicate it coherently and engagingly",
  },
  {
    capability: "financial_reasoning",
    objective: "Better financial understanding",
    practice: "Analyze a realistic business or financial decision",
    evidenceSought: "Explain assumptions, alternatives and risks",
  },
  {
    capability: "scientific_reasoning",
    objective: "Better scientific reasoning",
    practice: "Independently work through a research problem",
    evidenceSought: "Defensible reasoning and interpretation",
  },
  {
    capability: "communication",
    objective: "Better communication",
    practice: "Explain a difficult concept without technical jargon",
    evidenceSought: "Someone else can understand it",
  },
  {
    capability: "negotiation",
    objective: "Better negotiation",
    practice: "Prepare for a real professional discussion",
    evidenceSought: "Recognize interests and communicate your position",
  },
  {
    capability: "physical_strength",
    objective: "Better physical strength",
    practice: "Follow an appropriate training progression",
    evidenceSought: "Improved performance with acceptable recovery",
  },
];

const CAPABILITY_BY_KEY = new Map<CapabilityKey, CapabilityDefinition>(
  CAPABILITIES.map(capability => [capability.key, capability])
);

export function isCapabilityKey(value: unknown): value is CapabilityKey {
  return (
    typeof value === "string" &&
    (CAPABILITY_KEYS as readonly string[]).includes(value)
  );
}

export function getCapability(key: CapabilityKey): CapabilityDefinition {
  const capability = CAPABILITY_BY_KEY.get(key);
  if (!capability) throw new Error(`Unknown capability: ${key}`);
  return capability;
}

export function getCapabilityLabel(key: string | null | undefined): string {
  return isCapabilityKey(key) ? getCapability(key).label : "Capability";
}
