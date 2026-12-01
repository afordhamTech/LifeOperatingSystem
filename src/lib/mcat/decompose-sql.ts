// Builds the guarded, transactional SQL for the one-time Foundation OS
// decomposition (spec §4.5, §15.9). Each user gets one DO block whose guard —
// zero rows across all four tables — is checked once, before any insert, so
// a re-run is a no-op and a half-migrated user is impossible. The script is
// run with execute_sql (not apply_migration), so study notes never land in
// migration history.
import { normalizeMcatFoundationState } from "@/lib/mcat/foundation";
import { decomposeFoundationState } from "@/lib/mcat/decompose";

export type DecompositionBlob = { user_id: string; state: unknown };

export type DecompositionCounts = {
  userId: string;
  topics: number;
  sessions: number;
  errors: number;
  carsEntries: number;
  skipped: { sessions: number; errors: number; carsEntries: number };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOLLAR_TAG = "$mcat_decompose$";

function lit(value: string | null): string {
  if (value === null) return "null";
  if (value.includes(DOLLAR_TAG)) throw new Error("Blob text contains the reserved dollar-quote tag");
  return `'${value.replace(/'/g, "''")}'`;
}

function num(value: number | null): string {
  if (value === null) return "null";
  if (!Number.isFinite(value)) throw new Error(`Non-finite number in blob: ${value}`);
  return String(value);
}

function textArray(values: string[]): string {
  return values.length === 0 ? "'{}'::text[]" : `array[${values.map(lit).join(", ")}]::text[]`;
}

function insert(table: string, columns: string[], rows: string[][]): string {
  const values = rows.map((row) => `(${row.join(", ")})`).join(",\n      ");
  return `insert into public.${table} (${columns.join(", ")}) values\n      ${values};`;
}

export function buildDecompositionSql(blobs: DecompositionBlob[]): { sql: string; counts: DecompositionCounts[] } {
  const blocks: string[] = [];
  const counts: DecompositionCounts[] = [];

  for (const blob of blobs) {
    if (!UUID.test(blob.user_id)) throw new Error(`user_id ${JSON.stringify(blob.user_id)} is not a UUID`);
    const d = decomposeFoundationState(normalizeMcatFoundationState(blob.state));
    counts.push({
      userId: blob.user_id,
      topics: d.topics.length,
      sessions: d.sessions.length,
      errors: d.errors.length,
      carsEntries: d.carsEntries.length,
      skipped: d.skipped,
    });

    const uid = lit(blob.user_id);
    const statements: string[] = [];
    if (d.topics.length) {
      statements.push(insert(
        "mcat_topics",
        ["user_id", "topic_id", "status", "weakness", "retest_urgency", "questions_attempted",
          "questions_correct", "explanation_confidence", "retest_success", "flashcards_due",
          "last_reviewed", "last_retested", "next_review_date", "interval_days", "ease_factor",
          "last_reviewed_at"],
        d.topics.map((t) => [
          uid, lit(t.topic_id), lit(t.status), num(t.weakness), num(t.retest_urgency),
          num(t.questions_attempted), num(t.questions_correct), num(t.explanation_confidence),
          num(t.retest_success), num(t.flashcards_due), lit(t.last_reviewed), lit(t.last_retested),
          lit(t.next_review_date), num(t.interval_days), num(t.ease_factor), lit(t.last_reviewed_at),
        ]),
      ));
    }
    if (d.sessions.length) {
      statements.push(insert(
        "mcat_sessions",
        ["user_id", "occurrence_id", "date", "topic_id", "minutes", "questions_attempted",
          "questions_correct", "confidence_before", "confidence_after", "mistake_types", "notes",
          "flashcards_made"],
        d.sessions.map((s) => [
          uid, "null", lit(s.date), lit(s.topic_id), num(s.minutes), num(s.questions_attempted),
          num(s.questions_correct), num(s.confidence_before), num(s.confidence_after),
          textArray(s.mistake_types), lit(s.notes), num(s.flashcards_made),
        ]),
      ));
    }
    if (d.errors.length) {
      statements.push(insert(
        "mcat_errors",
        ["user_id", "date", "topic_id", "type", "note", "resolved"],
        d.errors.map((e) => [uid, lit(e.date), lit(e.topic_id), lit(e.type), lit(e.note), e.resolved ? "true" : "false"]),
      ));
    }
    if (d.carsEntries.length) {
      statements.push(insert(
        "mcat_cars_entries",
        ["user_id", "date", "passages", "questions_attempted", "questions_correct", "error_types", "minutes"],
        d.carsEntries.map((c) => [
          uid, lit(c.date), num(c.passages), num(c.questions_attempted), num(c.questions_correct),
          textArray(c.error_types), num(c.minutes),
        ]),
      ));
    }
    if (statements.length === 0) continue;

    blocks.push(
      `-- user ${blob.user_id}: topics=${d.topics.length} sessions=${d.sessions.length} ` +
        `errors=${d.errors.length} cars=${d.carsEntries.length}\n` +
        `do ${DOLLAR_TAG}\nbegin\n` +
        `  if not exists (select 1 from public.mcat_topics where user_id = ${uid})\n` +
        `     and not exists (select 1 from public.mcat_sessions where user_id = ${uid})\n` +
        `     and not exists (select 1 from public.mcat_errors where user_id = ${uid})\n` +
        `     and not exists (select 1 from public.mcat_cars_entries where user_id = ${uid}) then\n` +
        `    ${statements.join("\n    ")}\n` +
        `  end if;\nend\n${DOLLAR_TAG};`,
    );
  }

  const sql = blocks.length ? `begin;\n${blocks.join("\n\n")}\ncommit;\n` : "";
  return { sql, counts };
}
