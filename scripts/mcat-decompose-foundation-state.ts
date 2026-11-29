/**
 * One-time Foundation OS decomposition (spec §4.5, §15.9).
 *
 *   npx tsx scripts/mcat-decompose-foundation-state.ts <blobs.json> [--dry-run]
 *
 * <blobs.json> is the JSON array returned by
 *   select user_id, state from public.mcat_foundation_states;
 * Per-user counts go to stderr; the guarded, transactional SQL goes to stdout.
 * Review it, then run it with the Supabase MCP `execute_sql` (one call, one
 * transaction). Re-running it is a no-op. It never reads or changes `state`.
 */
import { readFileSync } from "node:fs";
import { buildDecompositionSql, type DecompositionBlob } from "../src/lib/mcat/decompose-sql";

function main(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const file = args.find((arg) => !arg.startsWith("--"));
  if (!file) {
    console.error("Usage: npx tsx scripts/mcat-decompose-foundation-state.ts <blobs.json> [--dry-run]");
    process.exit(1);
  }

  const blobs = JSON.parse(readFileSync(file, "utf8")) as DecompositionBlob[];
  const { sql, counts } = buildDecompositionSql(blobs);
  for (const c of counts) {
    const skipped = c.skipped.sessions + c.skipped.errors + c.skipped.carsEntries;
    console.error(
      `user ${c.userId}: topics=${c.topics} sessions=${c.sessions} errors=${c.errors} cars=${c.carsEntries}` +
        (skipped ? ` (skipped invalid: sessions=${c.skipped.sessions} errors=${c.skipped.errors} cars=${c.skipped.carsEntries})` : ""),
    );
  }
  if (!dryRun) process.stdout.write(sql);
}

main();
