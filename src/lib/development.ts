import { isCapabilityKey, type CapabilityKey } from "@/lib/capabilities";
import {
  DEFAULT_EVIDENCE_STATE,
  EVIDENCE_STATES,
  isEvidenceState,
  type EvidenceState,
} from "@/lib/evidence-state";

/**
 * Capability experiments (vision §IV): small real-world experiments instead
 * of abstract goals. One row per experiment, never per day. Evidence notes are
 * optional and dated. The review asks what you can now do on your own.
 */

export const EXPERIMENT_STATUSES = [
  "active",
  "paused",
  "completed",
  "stopped",
] as const;

export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export const EXPERIMENT_STATUS_LABELS: Record<ExperimentStatus, string> = {
  active: "In focus",
  paused: "Paused",
  completed: "Completed",
  stopped: "Stopped",
};

/**
 * "Maintain broad exposure while selecting a few capabilities for
 * concentrated development." Starting more than this many is allowed; the
 * start form just mentions concentration when you already have this many.
 */
export const FOCUS_SOFT_LIMIT = 3;

export const DEFAULT_REVIEW_AFTER_DAYS = 14;

/**
 * States you can choose at a review. "Unassessed" means no evaluation has
 * occurred, so only the system sets it, as the starting state.
 */
export const REVIEW_EVIDENCE_CHOICES: readonly EvidenceState[] =
  EVIDENCE_STATES.filter(state => state !== "unassessed");

export const EXPERIMENT_TEXT_MAX = 1000;

export type CapabilityExperimentRow = {
  id: string;
  user_id: string;
  capability: CapabilityKey;
  ambition_id: string | null;
  objective: string;
  practice: string | null;
  evidence_sought: string | null;
  status: ExperimentStatus;
  evidence_state: EvidenceState;
  review_on: string | null;
  outcome: string | null;
  independent_now: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CapabilityEvidenceRow = {
  id: string;
  user_id: string;
  experiment_id: string;
  observed_on: string;
  note: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export const EXPERIMENT_COLUMNS = [
  "id",
  "capability",
  "ambition_id",
  "objective",
  "practice",
  "evidence_sought",
  "status",
  "evidence_state",
  "review_on",
  "outcome",
  "independent_now",
  "archived_at",
] as const;

export const EVIDENCE_COLUMNS = [
  "id",
  "experiment_id",
  "observed_on",
  "note",
  "archived_at",
] as const;

export type ExperimentDraft = {
  capability: CapabilityKey;
  ambition_id: string | null;
  objective: string;
  practice: string | null;
  evidence_sought: string | null;
  review_on: string | null;
};

export type ExperimentReview = {
  /** What happened: what you tried and how it went. */
  outcome: string | null;
  /** What you can now do on your own, without AI or a script. */
  independent_now: string | null;
  evidence_state: EvidenceState;
  next: "continue" | "complete" | "stop";
  /** The next review date when continuing. */
  review_on: string | null;
};

function cleanText(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function validateExperimentDraft(draft: ExperimentDraft): string | null {
  if (!isCapabilityKey(draft.capability)) return "Choose a capability.";
  const objective = draft.objective.trim();
  if (!objective) return "Say what you want to be able to do.";
  if (objective.length > EXPERIMENT_TEXT_MAX) {
    return `Keep it under ${EXPERIMENT_TEXT_MAX} characters.`;
  }
  return null;
}

export function createExperimentRow(
  draft: ExperimentDraft,
  {
    id,
    userId,
    nowIso,
  }: { id: string; userId: string; nowIso: string }
): CapabilityExperimentRow {
  return {
    id,
    user_id: userId,
    capability: draft.capability,
    ambition_id: draft.ambition_id || null,
    objective: draft.objective.trim(),
    practice: cleanText(draft.practice),
    evidence_sought: cleanText(draft.evidence_sought),
    status: "active",
    evidence_state: DEFAULT_EVIDENCE_STATE,
    review_on: cleanText(draft.review_on),
    outcome: null,
    independent_now: null,
    archived_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export function updateExperimentRow(
  row: CapabilityExperimentRow,
  draft: ExperimentDraft,
  { nowIso }: { nowIso: string }
): CapabilityExperimentRow {
  return {
    ...row,
    capability: draft.capability,
    ambition_id: draft.ambition_id || null,
    objective: draft.objective.trim(),
    practice: cleanText(draft.practice),
    evidence_sought: cleanText(draft.evidence_sought),
    review_on: cleanText(draft.review_on),
    updated_at: nowIso,
  };
}

export function applyExperimentReview(
  row: CapabilityExperimentRow,
  review: ExperimentReview,
  { nowIso }: { nowIso: string }
): CapabilityExperimentRow {
  const status: ExperimentStatus =
    review.next === "complete"
      ? "completed"
      : review.next === "stop"
        ? "stopped"
        : "active";
  return {
    ...row,
    status,
    evidence_state: isEvidenceState(review.evidence_state)
      ? review.evidence_state
      : row.evidence_state,
    // The outcome field starts blank, so a blank answer keeps the last one.
    // "What can you now do on your own?" starts filled in, so clearing it
    // means it no longer holds.
    outcome: cleanText(review.outcome) ?? row.outcome,
    independent_now: cleanText(review.independent_now),
    review_on: status === "active" ? cleanText(review.review_on) : null,
    updated_at: nowIso,
  };
}

export function setExperimentStatus(
  row: CapabilityExperimentRow,
  status: ExperimentStatus,
  { nowIso }: { nowIso: string }
): CapabilityExperimentRow {
  return { ...row, status, updated_at: nowIso };
}

export function createEvidenceRow(
  {
    experimentId,
    observedOn,
    note,
  }: { experimentId: string; observedOn: string; note: string },
  { id, userId, nowIso }: { id: string; userId: string; nowIso: string }
): CapabilityEvidenceRow {
  return {
    id,
    user_id: userId,
    experiment_id: experimentId,
    observed_on: observedOn,
    note: note.trim(),
    archived_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function isLive(row: { archived_at: string | null }) {
  return !row.archived_at;
}

export function isReviewDue(
  row: CapabilityExperimentRow,
  todayKey: string
): boolean {
  return (
    isLive(row) &&
    row.status === "active" &&
    row.review_on !== null &&
    row.review_on <= todayKey
  );
}

/**
 * Focus = active experiments, soonest review first (undated last). Everything
 * else is "not in focus": paused, completed and stopped, newest change first.
 */
export function splitExperiments(rows: readonly CapabilityExperimentRow[]): {
  focus: CapabilityExperimentRow[];
  notInFocus: CapabilityExperimentRow[];
} {
  const live = rows.filter(isLive);
  const focus = live
    .filter(row => row.status === "active")
    .sort((a, b) => {
      if (a.review_on && b.review_on) {
        const diff = a.review_on.localeCompare(b.review_on);
        if (diff !== 0) return diff;
      } else if (a.review_on) {
        return -1;
      } else if (b.review_on) {
        return 1;
      }
      return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
    });
  const notInFocus = live
    .filter(row => row.status !== "active")
    .sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id)
    );
  return { focus, notInFocus };
}

export function countActiveExperiments(
  rows: readonly CapabilityExperimentRow[]
): number {
  return rows.filter(row => isLive(row) && row.status === "active").length;
}

/** True when starting another experiment would go past the focus suggestion. */
export function shouldMentionConcentration(
  rows: readonly CapabilityExperimentRow[]
): boolean {
  return countActiveExperiments(rows) >= FOCUS_SOFT_LIMIT;
}

/** Capabilities that have at least one active experiment. */
export function capabilitiesInFocus(
  rows: readonly CapabilityExperimentRow[]
): Set<CapabilityKey> {
  return new Set(
    rows
      .filter(row => isLive(row) && row.status === "active")
      .map(row => row.capability)
  );
}

/** Evidence notes per experiment, newest observation first. */
export function groupEvidenceByExperiment(
  rows: readonly CapabilityEvidenceRow[]
): Map<string, CapabilityEvidenceRow[]> {
  const grouped = new Map<string, CapabilityEvidenceRow[]>();
  for (const row of rows) {
    if (!isLive(row)) continue;
    const list = grouped.get(row.experiment_id) ?? [];
    list.push(row);
    grouped.set(row.experiment_id, list);
  }
  for (const list of grouped.values()) {
    list.sort(
      (a, b) =>
        b.observed_on.localeCompare(a.observed_on) ||
        b.created_at.localeCompare(a.created_at) ||
        a.id.localeCompare(b.id)
    );
  }
  return grouped;
}

/** Experiments linked to an ambition, for the read-only line on Direction. */
/**
 * When an ambition is revised, the experiments still running for it (in focus
 * or paused) move to the new version. Finished ones stay with the version
 * they served, as history.
 */
export function relinkExperimentsToRevision(
  rows: readonly CapabilityExperimentRow[],
  fromAmbitionId: string,
  toAmbitionId: string,
  { nowIso }: { nowIso: string }
): CapabilityExperimentRow[] {
  return rows
    .filter(
      row =>
        isLive(row) &&
        row.ambition_id === fromAmbitionId &&
        (row.status === "active" || row.status === "paused")
    )
    .map(row => ({ ...row, ambition_id: toAmbitionId, updated_at: nowIso }));
}

export function experimentsForAmbition(
  rows: readonly CapabilityExperimentRow[],
  ambitionId: string
): CapabilityExperimentRow[] {
  return rows.filter(
    row => isLive(row) && row.ambition_id === ambitionId && row.status === "active"
  );
}
