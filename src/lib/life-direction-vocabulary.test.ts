import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  LIFE_DOMAINS,
  LIFE_DOMAIN_KEYS,
  getLifeDomain,
  getLifeDomainLabel,
  isLifeDomain,
} from "@/lib/life-domains";
import {
  DEFAULT_EVIDENCE_STATE,
  EVIDENCE_STATES,
  EVIDENCE_STATE_META,
  getEvidenceStateMeta,
  toEvidenceState,
} from "@/lib/evidence-state";
import {
  CAPABILITIES,
  CAPABILITY_KEYS,
  EXPERIMENT_TEMPLATES,
  getCapabilityLabel,
  isCapabilityKey,
} from "@/lib/capabilities";
import { AMBITION_STATUSES, GOAL_TYPES, HORIZONS } from "@/lib/ambitions";
import { EXPERIMENT_STATUSES } from "@/lib/development";

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

const VISION_SQL = read("../../supabase/migrations/20261202100000_life_direction.sql");
const APP_ROUTES = read("../App.tsx");

/** The values a SQL check constraint allows, in order. */
function sqlCheckValues(constraint: string): string[] {
  const start = VISION_SQL.indexOf(`constraint ${constraint}`);
  if (start < 0) throw new Error(`constraint ${constraint} not found`);
  const body = VISION_SQL.slice(start, VISION_SQL.indexOf("),", start) + 1);
  const list = /in \(([\s\S]*?)\)\)?$/.exec(body.trim())?.[1] ?? body;
  return [...list.matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
}

describe("life domains", () => {
  test("are the six permanent domains from the vision, in order", () => {
    expect(LIFE_DOMAINS.map(domain => domain.label)).toEqual([
      "Health",
      "Finance",
      "Relationships",
      "Clarity",
      "Craft",
      "Aliveness",
    ]);
    expect(LIFE_DOMAINS.map(domain => domain.key)).toEqual([...LIFE_DOMAIN_KEYS]);
  });

  test("every domain says what it covers and how it stays honest", () => {
    for (const domain of LIFE_DOMAINS) {
      expect(domain.encompasses.length).toBeGreaterThan(10);
      expect(domain.exampleAmbition.length).toBeGreaterThan(5);
      expect(domain.distinctions.length).toBeGreaterThan(0);
      for (const pipeline of domain.pipelines) {
        expect(pipeline.steps.length).toBeGreaterThanOrEqual(5);
        expect(new Set(pipeline.steps).size).toBe(pipeline.steps.length);
      }
    }
  });

  test("relationships are never framed as a development pipeline or scored", () => {
    const relationships = getLifeDomain("relationships");
    expect(relationships.pipelines.map(p => p.name)).toEqual(["Relationship support"]);
    expect(JSON.stringify(relationships)).not.toMatch(/score|rating|quality/i);
  });

  test("every linked page is a real route", () => {
    for (const domain of LIFE_DOMAINS) {
      for (const page of domain.pages) {
        expect(APP_ROUTES).toContain(`path="${page.path}"`);
      }
    }
    expect(APP_ROUTES).toContain('path="/direction"');
    expect(APP_ROUTES).toContain('path="/development"');
  });

  test("guards and labels", () => {
    expect(isLifeDomain("craft")).toBe(true);
    expect(isLifeDomain("career")).toBe(false);
    expect(getLifeDomainLabel("aliveness")).toBe("Aliveness");
    expect(getLifeDomainLabel(null)).toBe("No domain");
  });
});

describe("evidence states", () => {
  test("are the vision's six states, with unassessed as the default", () => {
    expect([...EVIDENCE_STATES]).toEqual([
      "unknown",
      "unassessed",
      "stable",
      "improving",
      "deteriorating",
      "requires_attention",
    ]);
    expect(DEFAULT_EVIDENCE_STATE).toBe("unassessed");
  });

  test("missing evidence is neutral, never a failure", () => {
    expect(EVIDENCE_STATE_META.unknown.tone).toBe("neutral");
    expect(EVIDENCE_STATE_META.unassessed.tone).toBe("neutral");
    expect(toEvidenceState(undefined)).toBe("unassessed");
    expect(toEvidenceState(0)).toBe("unassessed");
    expect(getEvidenceStateMeta("bogus").label).toBe("Unassessed");
  });
});

describe("capabilities", () => {
  test("the portfolio has the vision's seventeen capabilities", () => {
    expect(CAPABILITIES).toHaveLength(17);
    expect(CAPABILITIES.map(c => c.key)).toEqual([...CAPABILITY_KEYS]);
    for (const capability of CAPABILITIES) {
      expect(capability.evidence.length).toBeGreaterThan(10);
    }
  });

  test("templates point at real capabilities and leave the objective to you", () => {
    expect(EXPERIMENT_TEMPLATES).toHaveLength(6);
    for (const template of EXPERIMENT_TEMPLATES) {
      expect(isCapabilityKey(template.capability)).toBe(true);
      expect(template.practice).toBeTruthy();
      expect(template.evidenceSought).toBeTruthy();
    }
    expect(getCapabilityLabel("follow_through")).toBe("Follow-through");
    expect(getCapabilityLabel("charisma")).toBe("Capability");
  });
});

describe("TypeScript vocabularies match the SQL check constraints", () => {
  test.each([
    ["life_ambitions_domain_chk", [...LIFE_DOMAIN_KEYS]],
    ["life_ambitions_goal_type_chk", [...GOAL_TYPES]],
    ["life_ambitions_horizon_chk", [...HORIZONS]],
    ["life_ambitions_status_chk", [...AMBITION_STATUSES]],
    ["capability_experiments_capability_chk", [...CAPABILITY_KEYS]],
    ["capability_experiments_status_chk", [...EXPERIMENT_STATUSES]],
    ["capability_experiments_evidence_state_chk", [...EVIDENCE_STATES]],
  ])("%s", (constraint, values) => {
    expect(sqlCheckValues(constraint)).toEqual(values);
  });
});
