/**
 * The six permanent life domains (Life OS vision §II).
 *
 * Domains stay the same whether you are an undergraduate, a clinician or an
 * entrepreneur. What changes underneath them are ambitions (see ambitions.ts).
 * Each domain names what it covers, the pipelines that develop it (vision
 * §III), the distinctions that keep it from turning into a scoreboard, and the
 * existing Life OS pages that already belong to it. Text is quoted from the
 * vision rather than paraphrased.
 */

export const LIFE_DOMAIN_KEYS = [
  "health",
  "finance",
  "relationships",
  "clarity",
  "craft",
  "aliveness",
] as const;

export type LifeDomain = (typeof LIFE_DOMAIN_KEYS)[number];

export type DomainPipeline = {
  name: string;
  steps: readonly string[];
};

export type DomainPage = {
  path: string;
  label: string;
};

export type LifeDomainDefinition = {
  key: LifeDomain;
  label: string;
  /** What the domain covers (vision §II table). */
  encompasses: string;
  /** An example of an evolving ambition under the domain (vision §II). */
  exampleAmbition: string;
  /**
   * How the domain develops, step by step, verbatim from vision §III. Some
   * domains have none: not everything in life needs to become a process.
   */
  pipelines: readonly DomainPipeline[];
  /** The vision's distinctions that keep the domain honest, verbatim. */
  distinctions: readonly string[];
  /** Existing Life OS pages that belong to this domain. */
  pages: readonly DomainPage[];
};

export const LIFE_DOMAINS: readonly LifeDomainDefinition[] = [
  {
    key: "health",
    label: "Health",
    encompasses:
      "Physical strength, sleep, nutrition, recovery, mental well-being",
    exampleAmbition: "Become substantially stronger",
    pipelines: [
      {
        name: "Physical development",
        steps: [
          "Baseline",
          "Training program",
          "Actual training",
          "Performance evidence",
          "Recovery assessment",
          "Adjustment",
        ],
      },
    ],
    distinctions: [
      "Health is an enabling condition for your life, not an optimization competition. More tracking does not necessarily produce better health.",
    ],
    pages: [
      { path: "/sleep", label: "Sleep" },
      { path: "/workout", label: "Workout" },
      { path: "/nutrition", label: "Nutrition" },
      { path: "/health", label: "Health" },
    ],
  },
  {
    key: "finance",
    label: "Finance",
    encompasses: "Income, spending, independence, financial knowledge",
    exampleAmbition:
      "Understand investing, business economics and personal finance",
    pipelines: [
      {
        name: "Financial decision",
        steps: [
          "Need or desire",
          "Research",
          "Compare alternatives",
          "Assess affordability",
          "Decide",
          "Review outcome",
        ],
      },
    ],
    distinctions: [
      "Financial competence is not equivalent to extreme frugality. Spending deliberately on meaningful experiences, relationships, education, or health can be rational.",
    ],
    pages: [{ path: "/money", label: "Money" }],
  },
  {
    key: "relationships",
    label: "Relationships",
    encompasses:
      "Romantic relationships, family, friendships, mentors, community",
    exampleAmbition:
      "Become a better conversationalist and more socially comfortable",
    pipelines: [
      {
        name: "Relationship support",
        steps: [
          "Notice",
          "Understand",
          "Make time",
          "Show up",
          "Communicate",
          "Repair when necessary",
        ],
      },
    ],
    distinctions: [
      "A good relationship system makes it easier to be present. It should not insert itself into the relationship.",
    ],
    pages: [{ path: "/relationships", label: "Relationships" }],
  },
  {
    key: "clarity",
    label: "Clarity",
    encompasses:
      "Judgment, self-awareness, attention, values, emotional regulation",
    exampleAmbition: "Develop sound judgment under uncertainty",
    pipelines: [],
    distinctions: [
      "Understanding an emotion and resolving the underlying situation are often different tasks.",
    ],
    pages: [
      { path: "/faith", label: "Faith" },
      { path: "/archive", label: "Decision log (in History)" },
    ],
  },
  {
    key: "craft",
    label: "Craft",
    encompasses:
      "Academics, medicine, entrepreneurship, research, intellectual development",
    exampleAmbition: "Establish academic mastery and professional credibility",
    pipelines: [
      {
        name: "Academic learning",
        steps: [
          "Hedy",
          "Canvas",
          "Master study document",
          "AI Study Mode",
          "Professor-provided problems",
          "Error diagnosis",
          "Independent mastery",
        ],
      },
      {
        name: "Intellectual learning",
        steps: [
          "Encounter",
          "Question",
          "Investigate",
          "Understand",
          "Articulate",
          "Apply",
          "Connect",
        ],
      },
      {
        name: "Professional development",
        steps: [
          "Explore",
          "Obtain exposure",
          "Investigate requirements",
          "Develop competence",
          "Produce evidence",
          "Reassess direction",
        ],
      },
      {
        name: "Research",
        steps: [
          "Question",
          "Existing knowledge",
          "Hypothesis or objective",
          "Method",
          "Evidence",
          "Interpretation",
          "Communication",
          "Critique",
        ],
      },
      {
        name: "Entrepreneurial learning",
        steps: [
          "Encounter a business problem",
          "Investigate",
          "Make a decision",
          "Execute",
          "Observe consequences",
          "Extract the business lesson",
        ],
      },
    ],
    distinctions: [
      "A generated study guide is not academic progress. Completing a tutoring conversation is not mastery. Your independent performance is the meaningful evidence.",
      "Consuming information is not intellectual development unless it changes what you understand, how you reason, or what you can explain.",
      "Admissions readiness, clinical competence, professional prestige, and personal career satisfaction are different things. Do not treat them as interchangeable.",
      "Entrepreneurship can develop extraordinary capabilities, but it can also become an attractive way to avoid less exciting academic obligations.",
    ],
    pages: [
      { path: "/academics", label: "Academics" },
      { path: "/mcat", label: "MCAT" },
      { path: "/career", label: "Career" },
      { path: "/substance", label: "Depth & Learning" },
    ],
  },
  {
    key: "aliveness",
    label: "Aliveness",
    encompasses:
      "Exploration, enjoyment, culture, novelty, recreation, memorable experiences",
    exampleAmbition: "Experience more of the world beyond familiar routines",
    pipelines: [
      {
        name: "Experience",
        steps: ["Discover", "Consider", "Choose", "Experience", "Remember"],
      },
    ],
    distinctions: [
      "Aliveness should never become another productivity requirement. You should be able to spend an afternoon doing nothing useful without generating a corrective action.",
    ],
    pages: [],
  },
];

const DOMAIN_BY_KEY = new Map<LifeDomain, LifeDomainDefinition>(
  LIFE_DOMAINS.map(domain => [domain.key, domain])
);

export function isLifeDomain(value: unknown): value is LifeDomain {
  return (
    typeof value === "string" &&
    (LIFE_DOMAIN_KEYS as readonly string[]).includes(value)
  );
}

export function getLifeDomain(key: LifeDomain): LifeDomainDefinition {
  const domain = DOMAIN_BY_KEY.get(key);
  if (!domain) throw new Error(`Unknown life domain: ${key}`);
  return domain;
}

export function getLifeDomainLabel(key: string | null | undefined): string {
  return isLifeDomain(key) ? getLifeDomain(key).label : "No domain";
}
