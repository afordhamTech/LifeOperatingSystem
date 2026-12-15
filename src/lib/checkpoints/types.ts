// A checkpoint is the owner's own note about where a line of work stopped.
// The body is stored exactly as written; only the thread is a guess.
export type CheckpointSource = "app" | "share";

export type Checkpoint = {
  id: string;
  thread: string;
  body: string;
  source: CheckpointSource;
  saved_at: string;
  updated_at: string;
  archived_at: string | null;
};

/** A checkpoint as this device holds it, with its sync bookkeeping. */
export type StoredCheckpoint = Checkpoint & {
  /** A change made here that the account hasn't confirmed yet. */
  pending?: boolean;
  /** Deleted here; kept as a marker until the account confirms the delete. */
  deleted?: boolean;
  /** The account has confirmed this row at least once. */
  synced?: boolean;
};

export const MAX_BODY_LENGTH = 20_000;
export const MAX_THREAD_LENGTH = 80;
export const GENERAL_THREAD = "General";
