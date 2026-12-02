import { isLifeDomain, type LifeDomain } from "@/lib/life-domains";

/**
 * Ambitions: the evolving goals that sit under the permanent domains (vision
 * §II, §X). They are revisable on purpose. Revising one keeps the old version
 * in history; concluding or setting one aside is a neutral outcome, not a
 * failure. Ambitions carry no score and no evidence state: the vision says
 * not to evaluate goals identically, and some should remain unmeasured.
 */

export const GOAL_TYPES = [
  "outcome",
  "capability",
  "maintenance",
  "exploration",
  "experiential",
  "relational",
  "financial",
  "structural",
  "identity",
] as const;

export type GoalType = (typeof GOAL_TYPES)[number];

/** Labels and examples from the vision's "Different types of goals" table. */
export const GOAL_TYPE_META: Record<GoalType, { label: string; example: string }> =
  {
    outcome: {
      label: "Outcome",
      example: "Achieve a particular academic result",
    },
    capability: {
      label: "Capability",
      example: "Become able to independently solve difficult problems",
    },
    maintenance: { label: "Maintenance", example: "Protect sufficient sleep" },
    exploration: {
      label: "Exploration",
      example: "Investigate a possible career",
    },
    experiential: {
      label: "Experiential",
      example: "Visit somewhere unfamiliar",
    },
    relational: {
      label: "Relational",
      example: "Make meaningful time for someone",
    },
    financial: {
      label: "Financial",
      example: "Build greater financial stability",
    },
    structural: {
      label: "Structural",
      example: "Improve how studying materials are organized",
    },
    identity: {
      label: "Identity",
      example: "Become someone who fulfills commitments reliably",
    },
  };

/**
 * Horizons an ambition can sit at. Monthly, weekly and daily horizons belong
 * to experiments, plans and tasks, so they are not offered here.
 */
export const HORIZONS = ["lifetime", "multi_year", "annual", "semester"] as const;

export type Horizon = (typeof HORIZONS)[number];

export const HORIZON_META: Record<Horizon, { label: string; purpose: string }> = {
  lifetime: { label: "Lifetime", purpose: "Broad direction and values" },
  multi_year: {
    label: "Several years",
    purpose: "Education, career, capabilities and independence",
  },
  annual: {
    label: "Annual",
    purpose: "Meaningful outcomes and development themes",
  },
  semester: {
    label: "Semester",
    purpose: "Academic and professional priorities",
  },
};

export const AMBITION_STATUSES = [
  "active",
  "revised",
  "concluded",
  "set_aside",
] as const;

export type AmbitionStatus = (typeof AMBITION_STATUSES)[number];

export const AMBITION_STATUS_LABELS: Record<AmbitionStatus, string> = {
  active: "Active",
  revised: "Revised",
  concluded: "Concluded",
  set_aside: "Set aside",
};

export const EXPLORATION_NOTE =
  "An exploratory goal can succeed even when you conclude that the opportunity is not right for you.";

export const AMBITION_STATEMENT_MAX = 500;

export type LifeAmbitionRow = {
  id: string;
  user_id: string;
  domain: LifeDomain;
  statement: string;
  goal_type: GoalType | null;
  horizon: Horizon | null;
  why: string | null;
  status: AmbitionStatus;
  revisit_on: string | null;
  revised_from_id: string | null;
  closing_note: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Columns the app may write. Mirrors the SQL table, minus server-owned ones. */
export const AMBITION_COLUMNS = [
  "id",
  "domain",
  "statement",
  "goal_type",
  "horizon",
  "why",
  "status",
  "revisit_on",
  "revised_from_id",
  "closing_note",
  "archived_at",
] as const;

export type AmbitionDraft = {
  domain: LifeDomain;
  statement: string;
  goal_type: GoalType | null;
  horizon: Horizon | null;
  why: string | null;
  revisit_on: string | null;
};

export function isGoalType(value: unknown): value is GoalType {
  return (
    typeof value === "string" && (GOAL_TYPES as readonly string[]).includes(value)
  );
}

export function isHorizon(value: unknown): value is Horizon {
  return (
    typeof value === "string" && (HORIZONS as readonly string[]).includes(value)
  );
}

function cleanText(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

/** Returns a message when the draft can't be saved, otherwise null. */
export function validateAmbitionDraft(draft: AmbitionDraft): string | null {
  const statement = draft.statement.trim();
  if (!statement) return "Write the ambition in a few words.";
  if (statement.length > AMBITION_STATEMENT_MAX) {
    return `Keep it under ${AMBITION_STATEMENT_MAX} characters.`;
  }
  if (!isLifeDomain(draft.domain)) return "Choose a domain.";
  return null;
}

/** Normalises a draft into the fields a row stores. */
export function normalizeAmbitionDraft(draft: AmbitionDraft): AmbitionDraft {
  return {
    domain: draft.domain,
    statement: draft.statement.trim(),
    goal_type: isGoalType(draft.goal_type) ? draft.goal_type : null,
    horizon: isHorizon(draft.horizon) ? draft.horizon : null,
    why: cleanText(draft.why),
    revisit_on: cleanText(draft.revisit_on),
  };
}

export function createAmbitionRow(
  draft: AmbitionDraft,
  {
    id,
    userId,
    nowIso,
  }: { id: string; userId: string; nowIso: string }
): LifeAmbitionRow {
  return {
    ...normalizeAmbitionDraft(draft),
    id,
    user_id: userId,
    status: "active",
    revised_from_id: null,
    closing_note: null,
    archived_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

/**
 * Revising closes the old ambition as "revised" and starts a new one that
 * points back at it, so the history of how direction changed is kept.
 */
export function buildRevision(
  old: LifeAmbitionRow,
  draft: AmbitionDraft,
  {
    id,
    nowIso,
    closingNote,
  }: { id: string; nowIso: string; closingNote?: string | null }
): { closed: LifeAmbitionRow; next: LifeAmbitionRow } {
  const closed: LifeAmbitionRow = {
    ...old,
    status: "revised",
    closing_note: cleanText(closingNote),
    revisit_on: null,
    updated_at: nowIso,
  };
  const next: LifeAmbitionRow = {
    ...createAmbitionRow(draft, { id, userId: old.user_id, nowIso }),
    revised_from_id: old.id,
  };
  return { closed, next };
}

/**
 * The revisit date a form should start with: a date still to come is kept,
 * one that has already come (the reason it is being looked at) starts blank,
 * so keeping or revising it doesn't make it due again straight away.
 */
export function upcomingRevisitDate(
  revisitOn: string | null | undefined,
  todayKey: string
): string {
  return revisitOn && revisitOn > todayKey ? revisitOn : "";
}

/** Conclude or set aside an ambition. A set-aside one may name a revisit date. */
export function closeAmbition(
  row: LifeAmbitionRow,
  status: "concluded" | "set_aside",
  {
    nowIso,
    closingNote,
    revisitOn,
  }: { nowIso: string; closingNote?: string | null; revisitOn?: string | null }
): LifeAmbitionRow {
  return {
    ...row,
    status,
    closing_note: cleanText(closingNote),
    revisit_on: status === "set_aside" ? cleanText(revisitOn) : null,
    updated_at: nowIso,
  };
}

/** Bring a set-aside or concluded ambition back into the active set. */
export function reopenAmbition(
  row: LifeAmbitionRow,
  { nowIso }: { nowIso: string }
): LifeAmbitionRow {
  return { ...row, status: "active", revisit_on: null, updated_at: nowIso };
}

/** "Keep": the ambition still holds; optionally pick the next revisit date. */
export function keepAmbition(
  row: LifeAmbitionRow,
  { nowIso, revisitOn }: { nowIso: string; revisitOn: string | null }
): LifeAmbitionRow {
  return { ...row, revisit_on: cleanText(revisitOn), updated_at: nowIso };
}

function byCreatedAsc(a: LifeAmbitionRow, b: LifeAmbitionRow) {
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

function byUpdatedDesc(a: LifeAmbitionRow, b: LifeAmbitionRow) {
  return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
}

function isLive(row: LifeAmbitionRow) {
  return !row.archived_at;
}

/** Active ambitions grouped by domain, oldest first within each domain. */
export function groupActiveAmbitionsByDomain(
  rows: readonly LifeAmbitionRow[]
): Map<LifeDomain, LifeAmbitionRow[]> {
  const grouped = new Map<LifeDomain, LifeAmbitionRow[]>();
  for (const row of rows) {
    if (!isLive(row) || row.status !== "active") continue;
    const list = grouped.get(row.domain) ?? [];
    list.push(row);
    grouped.set(row.domain, list);
  }
  for (const list of grouped.values()) list.sort(byCreatedAsc);
  return grouped;
}

/**
 * Ambitions to look at again: active ones whose revisit date has come, and
 * set-aside ones whose revisit date has come.
 */
export function ambitionsDueForRevisit(
  rows: readonly LifeAmbitionRow[],
  todayKey: string
): LifeAmbitionRow[] {
  return rows
    .filter(
      row =>
        isLive(row) &&
        (row.status === "active" || row.status === "set_aside") &&
        row.revisit_on !== null &&
        row.revisit_on <= todayKey
    )
    .sort(
      (a, b) =>
        (a.revisit_on ?? "").localeCompare(b.revisit_on ?? "") ||
        byCreatedAsc(a, b)
    );
}

/** Revised, concluded and set-aside ambitions, most recently changed first. */
export function changedDirectionHistory(
  rows: readonly LifeAmbitionRow[]
): LifeAmbitionRow[] {
  return rows
    .filter(row => isLive(row) && row.status !== "active")
    .sort(byUpdatedDesc);
}
