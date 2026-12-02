import { beforeEach, describe, expect, test, vi } from "vitest";
import { createAmbitionRow, type LifeAmbitionRow } from "@/lib/ambitions";
import {
  createEvidenceRow,
  createExperimentRow,
  type CapabilityExperimentRow,
} from "@/lib/development";

// Records each builder call ("from", then the chained methods) per statement.
const calls: unknown[][] = [];
let result: { data: unknown; error: unknown } = { data: [], error: null };

function builder() {
  const chain: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["select", "eq", "is", "order", "upsert", "update"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return chain;
    };
  }
  // Awaiting the chain resolves to the configured result.
  chain.then = (resolve: unknown) =>
    Promise.resolve(result).then(resolve as (value: unknown) => unknown);
  return chain;
}

vi.mock("@/lib/supabase-client", () => ({
  hasSupabaseConfig: true,
  supabase: {
    from: (table: string) => {
      calls.push(["from", table]);
      return builder();
    },
  },
}));

const persistence = await import("@/lib/direction-persistence");
const sync = await import("@/lib/direction-sync");

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-02T10:00:00.000Z";

function ambition(id: string, userId = USER, nowIso = T0): LifeAmbitionRow {
  return createAmbitionRow(
    {
      domain: "craft",
      statement: "Explore anesthesia careers",
      goal_type: "exploration",
      horizon: null,
      why: null,
      revisit_on: null,
    },
    { id, userId, nowIso }
  );
}

function experiment(id: string, userId = USER): CapabilityExperimentRow {
  return createExperimentRow(
    {
      capability: "negotiation",
      ambition_id: null,
      objective: "Prepare for the lab meeting",
      practice: null,
      evidence_sought: null,
      review_on: null,
    },
    { id, userId, nowIso: T0 }
  );
}

beforeEach(() => {
  calls.length = 0;
  result = { data: [], error: null };
});

describe("direction persistence", () => {
  test("upserts send only allow-listed columns, by id, for the signed-in user", async () => {
    const row = { ...ambition(ID_A), sneaky: "drop me", created_at: "x" } as LifeAmbitionRow;
    result = { data: [row], error: null };
    await persistence.upsertAmbitions(USER, [row]);
    expect(calls[0]).toEqual(["from", "life_ambitions"]);
    const [method, payload, options] = calls[1] as [string, Record<string, unknown>[], unknown];
    expect(method).toBe("upsert");
    expect(options).toEqual({ onConflict: "id" });
    expect(payload).toHaveLength(1);
    expect(payload[0].user_id).toBe(USER);
    expect(payload[0].id).toBe(ID_A);
    expect(Object.keys(payload[0]).sort()).toEqual(
      [
        "closing_note",
        "domain",
        "goal_type",
        "horizon",
        "id",
        "revisit_on",
        "revised_from_id",
        "statement",
        "status",
        "user_id",
        "why",
        "archived_at",
      ].sort()
    );
  });

  test("a revision's two rows go in one statement", async () => {
    await persistence.upsertAmbitions(USER, [
      { ...ambition(ID_A), status: "revised" },
      { ...ambition(ID_B), revised_from_id: ID_A },
    ]);
    const upserts = calls.filter(call => call[0] === "upsert");
    expect(upserts).toHaveLength(1);
    expect((upserts[0][1] as unknown[]).length).toBe(2);
  });

  test("rejects ids that are not UUIDs before calling Supabase", async () => {
    await expect(
      persistence.upsertExperiments(USER, [experiment("lifeee_abc")])
    ).rejects.toThrow(/UUID/);
    expect(calls.filter(call => call[0] === "upsert")).toEqual([]);
  });

  test("an empty upsert makes no request", async () => {
    await persistence.upsertEvidence(USER, []);
    expect(calls).toEqual([]);
  });

  test("fetching filters by owner and hides archived rows", async () => {
    result = { data: [], error: null };
    await persistence.fetchDirection(USER);
    const tables = calls.filter(call => call[0] === "from").map(call => call[1]);
    expect(tables).toEqual([
      "life_ambitions",
      "capability_experiments",
      "capability_evidence",
    ]);
    expect(calls.filter(call => call[0] === "eq")).toEqual([
      ["eq", "user_id", USER],
      ["eq", "user_id", USER],
      ["eq", "user_id", USER],
    ]);
    expect(calls.filter(call => call[0] === "is")).toHaveLength(3);
  });

  test("archiving is a targeted soft delete scoped to the owner", async () => {
    await persistence.archiveDirectionRow("capability_experiments", USER, ID_A, T1);
    expect(calls).toEqual([
      ["from", "capability_experiments"],
      ["update", { archived_at: T1 }],
      ["eq", "id", ID_A],
      ["eq", "user_id", USER],
    ]);
  });

  test("a missing table becomes a message about the migration", async () => {
    result = {
      data: null,
      error: { code: "PGRST205", message: "Could not find the table 'public.life_ambitions'" },
    };
    await expect(persistence.fetchDirection(USER)).rejects.toThrow(
      persistence.DIRECTION_NOT_SET_UP_MESSAGE
    );
    expect(persistence.isMissingTableError({ code: "42P01" })).toBe(true);
    expect(
      persistence.isMissingTableError({ message: 'relation "public.x" does not exist' })
    ).toBe(true);
    expect(persistence.describeDirectionError({ message: "boom" })).toBe("boom");
    expect(persistence.describeDirectionError(null)).toBe("Sync failed.");
  });
});

describe("signed-out drafts", () => {
  test("merging uploads only drafts, re-owned by the signed-in user", () => {
    const remoteAmbition = ambition(ID_A);
    const draftAmbition = ambition(ID_B, sync.LOCAL_DRAFT_USER, T1);
    const otherAccountRow = ambition(ID_C, OTHER, T1);
    const draftExperiment = { ...experiment(ID_C, sync.LOCAL_DRAFT_USER), ambition_id: ID_B };
    const draftNote = createEvidenceRow(
      { experimentId: ID_C, observedOn: "2026-12-02", note: "Tried it" },
      { id: ID_A, userId: sync.LOCAL_DRAFT_USER, nowIso: T1 }
    );

    const { data, upload } = sync.mergeDirectionDrafts(
      { ambitions: [remoteAmbition], experiments: [], evidence: [] },
      {
        ambitions: [draftAmbition, otherAccountRow],
        experiments: [draftExperiment],
        evidence: [draftNote],
      },
      USER
    );

    expect(upload.ambitions.map(row => [row.id, row.user_id])).toEqual([[ID_B, USER]]);
    expect(upload.experiments.map(row => row.user_id)).toEqual([USER]);
    expect(upload.evidence.map(row => row.user_id)).toEqual([USER]);
    expect(data.ambitions.map(row => row.id)).toEqual([ID_A, ID_B]);
    expect(data.ambitions.every(row => row.user_id === USER)).toBe(true);
  });

  test("a draft already uploaded is not uploaded again", () => {
    const saved = ambition(ID_A, USER, T1);
    const draft = ambition(ID_A, sync.LOCAL_DRAFT_USER, T1);
    const { upload } = sync.mergeDirectionDrafts(
      { ambitions: [saved], experiments: [], evidence: [] },
      { ambitions: [draft], experiments: [], evidence: [] },
      USER
    );
    expect(upload.ambitions).toEqual([]);
  });

  test("a removed draft can't leave links that would break the sign-in upload", () => {
    const draftExperiment = {
      ...experiment(ID_B, sync.LOCAL_DRAFT_USER),
      ambition_id: ID_C,
    };
    const orphanNote = createEvidenceRow(
      { experimentId: ID_C, observedOn: "2026-12-02", note: "Tried it" },
      { id: ID_A, userId: sync.LOCAL_DRAFT_USER, nowIso: T1 }
    );
    const keptNote = createEvidenceRow(
      { experimentId: ID_B, observedOn: "2026-12-02", note: "Tried again" },
      { id: ID_C, userId: sync.LOCAL_DRAFT_USER, nowIso: T1 }
    );
    const revision = {
      ...ambition(ID_A, sync.LOCAL_DRAFT_USER),
      revised_from_id: ID_B,
    };

    const { upload } = sync.mergeDirectionDrafts(
      sync.EMPTY_DIRECTION,
      {
        ambitions: [revision],
        experiments: [draftExperiment],
        evidence: [orphanNote, keptNote],
      },
      USER
    );

    expect(upload.ambitions[0].revised_from_id).toBeNull();
    expect(upload.experiments[0].ambition_id).toBeNull();
    expect(upload.evidence.map(row => row.id)).toEqual([ID_C]);
  });

  test("leaving an account keeps drafts and drops that account's rows", () => {
    const kept = sync.draftsOnly({
      ambitions: [ambition(ID_A), ambition(ID_B, sync.LOCAL_DRAFT_USER)],
      experiments: [experiment(ID_C)],
      evidence: [],
    });
    expect(kept.ambitions.map(row => row.id)).toEqual([ID_B]);
    expect(kept.experiments).toEqual([]);
    expect(sync.hasDrafts(kept)).toBe(true);
    expect(sync.hasDrafts(sync.EMPTY_DIRECTION)).toBe(false);
  });

  test("upsertById replaces in place and appends new rows", () => {
    const a = ambition(ID_A);
    const b = ambition(ID_B);
    const changed = { ...a, statement: "Changed" };
    expect(sync.upsertById([a, b], [changed]).map(row => row.statement)).toEqual([
      "Changed",
      b.statement,
    ]);
    expect(sync.upsertById([a], [b]).map(row => row.id)).toEqual([ID_A, ID_B]);
    expect(sync.removeById([a, b], ID_A).map(row => row.id)).toEqual([ID_B]);
  });

  test("a failed save rolls back to the saved version, unless a later save replaced the row", () => {
    const a = ambition(ID_A);
    const b = ambition(ID_B);
    const changedA = { ...a, statement: "Changed" };
    const addedC = ambition(ID_C);
    const confirmed = new Map([a, b].map(row => [row.id, row]));
    const attempted = new Map([changedA, addedC].map(row => [row.id, row]));

    const optimistic = sync.upsertById([a, b], [changedA, addedC]);
    expect(sync.rollbackById(optimistic, attempted, confirmed)).toEqual([a, b]);

    // A later save of A already replaced it: the failed save leaves it alone.
    const newer = { ...a, statement: "Newer" };
    const later = sync.upsertById(optimistic, [newer]);
    expect(
      sync.rollbackById(later, attempted, confirmed).map(row => row.statement)
    ).toEqual(["Newer", b.statement]);
  });
});
