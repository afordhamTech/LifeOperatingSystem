/**
 * Evidence states (Life OS vision §XVI).
 *
 * Instead of assigning a score to everything, a record says what the evidence
 * currently shows. Missing data is "unknown" or "unassessed", never failure,
 * and no state is ever rendered as an error.
 */

export const EVIDENCE_STATES = [
  "unknown",
  "unassessed",
  "stable",
  "improving",
  "deteriorating",
  "requires_attention",
] as const;

export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export type EvidenceTone =
  | "neutral"
  | "calm"
  | "positive"
  | "caution"
  | "attention";

export type EvidenceStateMeta = {
  label: string;
  /** The vision's interpretation of the state. */
  meaning: string;
  tone: EvidenceTone;
};

export const EVIDENCE_STATE_META: Record<EvidenceState, EvidenceStateMeta> = {
  unknown: {
    label: "Unknown",
    meaning: "Insufficient evidence",
    tone: "neutral",
  },
  unassessed: {
    label: "Unassessed",
    meaning: "No evaluation has occurred",
    tone: "neutral",
  },
  stable: {
    label: "Stable",
    meaning: "No meaningful concern identified",
    tone: "calm",
  },
  improving: {
    label: "Improving",
    meaning: "Evidence of positive change",
    tone: "positive",
  },
  deteriorating: {
    label: "Deteriorating",
    meaning: "Evidence of negative change",
    tone: "caution",
  },
  requires_attention: {
    label: "Requires attention",
    meaning: "A specific intervention may be useful",
    tone: "attention",
  },
};

export const DEFAULT_EVIDENCE_STATE: EvidenceState = "unassessed";

export function isEvidenceState(value: unknown): value is EvidenceState {
  return (
    typeof value === "string" &&
    (EVIDENCE_STATES as readonly string[]).includes(value)
  );
}

/** Reads a stored value; anything unrecognised is treated as unassessed. */
export function toEvidenceState(value: unknown): EvidenceState {
  return isEvidenceState(value) ? value : DEFAULT_EVIDENCE_STATE;
}

export function getEvidenceStateMeta(value: unknown): EvidenceStateMeta {
  return EVIDENCE_STATE_META[toEvidenceState(value)];
}
