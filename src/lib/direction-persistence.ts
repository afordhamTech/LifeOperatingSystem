import { supabase } from "@/lib/supabase-client";
import { AMBITION_COLUMNS, type LifeAmbitionRow } from "@/lib/ambitions";
import {
  EVIDENCE_COLUMNS,
  EXPERIMENT_COLUMNS,
  type CapabilityEvidenceRow,
  type CapabilityExperimentRow,
} from "@/lib/development";

/**
 * Supabase reads and writes for the direction layer (life_ambitions,
 * capability_experiments, capability_evidence). The client is untyped, so
 * every write sends only allow-listed columns, and ids must be UUIDs.
 */

export type DirectionTable =
  | "life_ambitions"
  | "capability_experiments"
  | "capability_evidence";

const TABLE_COLUMNS: Record<DirectionTable, readonly string[]> = {
  life_ambitions: AMBITION_COLUMNS,
  capability_experiments: EXPERIMENT_COLUMNS,
  capability_evidence: EVIDENCE_COLUMNS,
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DIRECTION_MIGRATION = "20261202100000_life_direction.sql";

export const DIRECTION_NOT_SET_UP_MESSAGE =
  "Direction isn't set up in the database yet, so changes can't be saved. The 20261202100000_life_direction migration needs to be applied.";

function requireSupabase() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
}

type ErrorLike = { message?: unknown; code?: unknown };

/** True when Supabase says one of the direction tables doesn't exist yet. */
export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as ErrorLike;
  if (code === "42P01" || code === "PGRST205") return true;
  return (
    typeof message === "string" &&
    /could not find the table|relation .* does not exist/i.test(message)
  );
}

/** A message a person can act on, for any error a direction call throws. */
export function describeDirectionError(error: unknown): string {
  if (isMissingTableError(error)) return DIRECTION_NOT_SET_UP_MESSAGE;
  if (error && typeof error === "object") {
    const { message } = error as ErrorLike;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Sync failed.";
}

function toError(error: unknown): Error {
  return new Error(describeDirectionError(error));
}

/** Keeps only the table's writable columns; undefined values are dropped. */
export function pickColumns(
  table: DirectionTable,
  row: object
): Record<string, unknown> {
  const columns = TABLE_COLUMNS[table];
  const picked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== undefined && columns.includes(key)) picked[key] = value;
  }
  return picked;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Upserts whole rows in one statement, so a revision (close the old ambition
 * and insert its successor) lands together or not at all.
 */
async function upsertRows<T>(
  table: DirectionTable,
  userId: string,
  rows: readonly { id: string }[]
): Promise<T[]> {
  if (rows.length === 0) return [];
  const payload = rows.map(row => {
    if (!isUuid(row.id)) throw new Error("Row id must be a UUID.");
    return { ...pickColumns(table, row), id: row.id, user_id: userId };
  });
  const { data, error } = await requireSupabase()
    .from(table)
    .upsert(payload, { onConflict: "id" })
    .select("*");
  if (error) throw toError(error);
  return (data ?? []) as T[];
}

async function fetchTable<T>(table: DirectionTable, userId: string) {
  const { data, error } = await requireSupabase()
    .from(table)
    .select("*")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw toError(error);
  return (data ?? []) as T[];
}

export type DirectionData = {
  ambitions: LifeAmbitionRow[];
  experiments: CapabilityExperimentRow[];
  evidence: CapabilityEvidenceRow[];
};

export async function fetchDirection(userId: string): Promise<DirectionData> {
  const [ambitions, experiments, evidence] = await Promise.all([
    fetchTable<LifeAmbitionRow>("life_ambitions", userId),
    fetchTable<CapabilityExperimentRow>("capability_experiments", userId),
    fetchTable<CapabilityEvidenceRow>("capability_evidence", userId),
  ]);
  return { ambitions, experiments, evidence };
}

export function upsertAmbitions(
  userId: string,
  rows: readonly LifeAmbitionRow[]
) {
  return upsertRows<LifeAmbitionRow>("life_ambitions", userId, rows);
}

export function upsertExperiments(
  userId: string,
  rows: readonly CapabilityExperimentRow[]
) {
  return upsertRows<CapabilityExperimentRow>(
    "capability_experiments",
    userId,
    rows
  );
}

export function upsertEvidence(
  userId: string,
  rows: readonly CapabilityEvidenceRow[]
) {
  return upsertRows<CapabilityEvidenceRow>("capability_evidence", userId, rows);
}

/** Soft delete: the row stays in the database with archived_at set. */
export async function archiveDirectionRow(
  table: DirectionTable,
  userId: string,
  id: string,
  archivedAt: string
): Promise<void> {
  const { error } = await requireSupabase()
    .from(table)
    .update({ archived_at: archivedAt })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw toError(error);
}
