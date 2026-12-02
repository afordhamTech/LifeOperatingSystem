import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createDefaultMcatFoundationState } from "./foundation";
import { buildDecompositionSql } from "./decompose-sql";
import { createMcatTestDb, type McatTestDb } from "./sql/test-db";

let t: McatTestDb;

beforeAll(async () => {
  t = await createMcatTestDb();
}, 60_000);

afterAll(async () => {
  await t?.db.close();
});

function activeAccountBlob() {
  const state = createDefaultMcatFoundationState();
  const [a, b, c] = state.topics;
  state.topics[0] = { ...a, status: "Learning now", questionsAttempted: 8, questionsCorrect: 6 };
  state.topics[1] = { ...b, flashcardsDue: 2 };
  state.topics[2] = { ...c, lastReviewed: "2026-05-10" };
  state.sessions = [1, 2].map((n) => ({
    id: `s${n}`, date: `2026-05-0${n}`, topicId: a.id, minutes: 30, questionsAttempted: 4, questionsCorrect: 3,
    confidenceBefore: 4, confidenceAfter: 6, mistakeTypes: ["Concept gap" as const], notes: "O'Brien's trick", flashcardsMade: 1,
  }));
  state.errors = [1, 2, 3, 4].map((n) => ({
    id: `e${n}`, date: "2026-05-03", topicId: a.id, type: "Concept gap" as const, note: `error ${n}`, resolved: n === 4,
  }));
  return state;
}

async function countsFor(userId: string) {
  await t.asAdmin();
  const { rows } = await t.db.query<{ topics: number; sessions: number; errors: number; cars: number }>(
    `select (select count(*)::int from public.mcat_topics where user_id = $1) as topics,
            (select count(*)::int from public.mcat_sessions where user_id = $1) as sessions,
            (select count(*)::int from public.mcat_errors where user_id = $1) as errors,
            (select count(*)::int from public.mcat_cars_entries where user_id = $1) as cars`,
    [userId],
  );
  return rows[0];
}

describe("buildDecompositionSql against Postgres (spec §15.9)", () => {
  test("inserts every row once per user, skips users who already have rows, and is safe to re-run", async () => {
    const active = await t.createUser();
    const untouched = await t.createUser();
    const alreadyMigrated = await t.createUser();
    await t.asAdmin();
    await t.db.query(
      "insert into public.mcat_errors (user_id, date, topic_id, type) values ($1, '2026-05-01', 'x', 'Concept gap')",
      [alreadyMigrated],
    );

    const { sql, counts } = buildDecompositionSql([
      { user_id: active, state: activeAccountBlob() },
      { user_id: untouched, state: createDefaultMcatFoundationState() },
      { user_id: alreadyMigrated, state: activeAccountBlob() },
    ]);
    expect(counts.find((c) => c.userId === active)).toMatchObject({ topics: 3, sessions: 2, errors: 4, carsEntries: 0 });

    await t.asAdmin();
    await t.db.exec(sql);
    expect(await countsFor(active)).toEqual({ topics: 3, sessions: 2, errors: 4, cars: 0 });
    expect(await countsFor(untouched)).toEqual({ topics: 0, sessions: 0, errors: 0, cars: 0 });
    expect(await countsFor(alreadyMigrated)).toEqual({ topics: 0, sessions: 0, errors: 1, cars: 0 });

    await t.db.exec(sql);
    expect(await countsFor(active)).toEqual({ topics: 3, sessions: 2, errors: 4, cars: 0 });

    const notes = await t.db.query<{ notes: string }>(
      "select notes from public.mcat_sessions where user_id = $1 limit 1",
      [active],
    );
    expect(notes.rows[0].notes).toBe("O'Brien's trick");
  });

  test("rejects a user id that is not a UUID", () => {
    expect(() => buildDecompositionSql([{ user_id: "x'; drop table users; --", state: {} }])).toThrow(/not a UUID/);
  });
});
