import { describe, expect, test } from "vitest";
import {
  ambitionsDueForRevisit,
  buildRevision,
  changedDirectionHistory,
  closeAmbition,
  createAmbitionRow,
  groupActiveAmbitionsByDomain,
  keepAmbition,
  normalizeAmbitionDraft,
  reopenAmbition,
  upcomingRevisitDate,
  validateAmbitionDraft,
  type AmbitionDraft,
  type LifeAmbitionRow,
} from "@/lib/ambitions";
import {
  REVIEW_EVIDENCE_CHOICES,
  addDaysToDateKey,
  applyExperimentReview,
  capabilitiesInFocus,
  createEvidenceRow,
  createExperimentRow,
  experimentsForAmbition,
  groupEvidenceByExperiment,
  isReviewDue,
  relinkExperimentsToRevision,
  shouldMentionConcentration,
  splitExperiments,
  updateExperimentRow,
  validateExperimentDraft,
  type CapabilityExperimentRow,
  type ExperimentDraft,
} from "@/lib/development";

const T0 = "2026-12-01T10:00:00.000Z";
const T1 = "2026-12-02T10:00:00.000Z";
const USER = "11111111-1111-4111-8111-111111111111";

function draft(overrides: Partial<AmbitionDraft> = {}): AmbitionDraft {
  return {
    domain: "health",
    statement: "Become substantially stronger",
    goal_type: "capability",
    horizon: "annual",
    why: null,
    revisit_on: null,
    ...overrides,
  };
}

function ambition(id: string, overrides: Partial<LifeAmbitionRow> = {}): LifeAmbitionRow {
  return {
    ...createAmbitionRow(draft(), { id, userId: USER, nowIso: T0 }),
    ...overrides,
  };
}

function experimentDraft(overrides: Partial<ExperimentDraft> = {}): ExperimentDraft {
  return {
    capability: "communication",
    ambition_id: null,
    objective: "Tell the story of my shadowing day well",
    practice: "Dinner with friends",
    evidence_sought: "They ask follow-up questions",
    review_on: "2026-12-16",
    ...overrides,
  };
}

function experiment(
  id: string,
  overrides: Partial<CapabilityExperimentRow> = {}
): CapabilityExperimentRow {
  return {
    ...createExperimentRow(experimentDraft(), { id, userId: USER, nowIso: T0 }),
    ...overrides,
  };
}

describe("ambition drafts", () => {
  test("only the statement and domain are required", () => {
    expect(validateAmbitionDraft(draft({ goal_type: null, horizon: null }))).toBeNull();
    expect(validateAmbitionDraft(draft({ statement: "   " }))).toMatch(/few words/);
    expect(validateAmbitionDraft(draft({ statement: "x".repeat(501) }))).toMatch(/500/);
    expect(
      validateAmbitionDraft(draft({ domain: "career" as AmbitionDraft["domain"] }))
    ).toMatch(/domain/);
  });

  test("normalising trims text and drops unknown vocabulary", () => {
    expect(
      normalizeAmbitionDraft(
        draft({
          statement: "  Explore anesthesia paths  ",
          why: "   ",
          goal_type: "nonsense" as AmbitionDraft["goal_type"],
          revisit_on: "",
        })
      )
    ).toEqual({
      domain: "health",
      statement: "Explore anesthesia paths",
      goal_type: null,
      horizon: "annual",
      why: null,
      revisit_on: null,
    });
  });

  test("a new ambition is active with no score or state of any kind", () => {
    const row = createAmbitionRow(draft(), { id: "a1", userId: USER, nowIso: T0 });
    expect(row.status).toBe("active");
    expect(Object.keys(row).some(key => /score|evidence|rating/.test(key))).toBe(false);
  });
});

describe("changing direction", () => {
  test("a revision closes the old version and links the new one to it", () => {
    const old = ambition("a1", { revisit_on: "2026-12-01" });
    const { closed, next } = buildRevision(
      old,
      draft({ statement: "Explore CAA and physician paths", goal_type: "exploration" }),
      { id: "a2", nowIso: T1, closingNote: "  Shadowed a CAA  " }
    );
    expect(closed).toMatchObject({
      id: "a1",
      status: "revised",
      closing_note: "Shadowed a CAA",
      revisit_on: null,
      updated_at: T1,
    });
    expect(next).toMatchObject({
      id: "a2",
      status: "active",
      revised_from_id: "a1",
      user_id: USER,
      statement: "Explore CAA and physician paths",
      created_at: T1,
    });
  });

  test("concluding and setting aside are neutral closes; a note is optional", () => {
    const row = ambition("a1", { revisit_on: "2026-12-01" });
    expect(closeAmbition(row, "concluded", { nowIso: T1 })).toMatchObject({
      status: "concluded",
      closing_note: null,
      revisit_on: null,
    });
    expect(
      closeAmbition(row, "set_aside", { nowIso: T1, revisitOn: "2027-01-15" })
    ).toMatchObject({ status: "set_aside", revisit_on: "2027-01-15" });
    expect(reopenAmbition(closeAmbition(row, "set_aside", { nowIso: T1 }), { nowIso: T1 }))
      .toMatchObject({ status: "active", revisit_on: null });
  });

  test("keep sets or clears the next revisit date", () => {
    const row = ambition("a1", { revisit_on: "2026-12-01" });
    expect(keepAmbition(row, { nowIso: T1, revisitOn: "2027-03-01" }).revisit_on).toBe("2027-03-01");
    expect(keepAmbition(row, { nowIso: T1, revisitOn: null }).revisit_on).toBeNull();
  });

  test("due revisits include active and set-aside ambitions whose date has come", () => {
    const rows = [
      ambition("due-active", { revisit_on: "2026-12-02" }),
      ambition("due-set-aside", { status: "set_aside", revisit_on: "2026-11-20" }),
      ambition("future", { revisit_on: "2026-12-03" }),
      ambition("none"),
      ambition("concluded", { status: "concluded", revisit_on: "2026-11-01" }),
      ambition("archived", { revisit_on: "2026-11-01", archived_at: T1 }),
    ];
    expect(ambitionsDueForRevisit(rows, "2026-12-02").map(row => row.id)).toEqual([
      "due-set-aside",
      "due-active",
    ]);
  });

  test("grouping and history leave archived rows out", () => {
    const rows = [
      ambition("h1"),
      ambition("c1", { domain: "craft" }),
      ambition("old", { status: "revised", updated_at: T1 }),
      ambition("gone", { archived_at: T1 }),
    ];
    const grouped = groupActiveAmbitionsByDomain(rows);
    expect(grouped.get("health")?.map(row => row.id)).toEqual(["h1"]);
    expect(grouped.get("craft")?.map(row => row.id)).toEqual(["c1"]);
    expect(grouped.has("finance")).toBe(false);
    expect(changedDirectionHistory(rows).map(row => row.id)).toEqual(["old"]);
  });
});

describe("capability experiments", () => {
  test("a draft needs a capability and a concrete objective", () => {
    expect(validateExperimentDraft(experimentDraft())).toBeNull();
    expect(validateExperimentDraft(experimentDraft({ objective: " " }))).toMatch(/able to do/);
    expect(
      validateExperimentDraft(
        experimentDraft({ capability: "charisma" as ExperimentDraft["capability"] })
      )
    ).toMatch(/capability/);
  });

  test("a new experiment starts unassessed and in focus", () => {
    const row = experiment("e1");
    expect(row).toMatchObject({
      status: "active",
      evidence_state: "unassessed",
      outcome: null,
      independent_now: null,
    });
    expect(
      updateExperimentRow(row, experimentDraft({ practice: "  " }), { nowIso: T1 })
    ).toMatchObject({ practice: null, updated_at: T1, evidence_state: "unassessed" });
  });

  test("you can't choose 'unassessed' at a review", () => {
    expect(REVIEW_EVIDENCE_CHOICES).not.toContain("unassessed");
    expect(REVIEW_EVIDENCE_CHOICES).toContain("unknown");
  });

  test("a review records what you can now do and what happens next", () => {
    const row = experiment("e1");
    const continued = applyExperimentReview(
      row,
      {
        outcome: "Told it twice",
        independent_now: "Tell it without notes",
        evidence_state: "improving",
        next: "continue",
        review_on: "2026-12-30",
      },
      { nowIso: T1 }
    );
    expect(continued).toMatchObject({
      status: "active",
      evidence_state: "improving",
      outcome: "Told it twice",
      independent_now: "Tell it without notes",
      review_on: "2026-12-30",
    });
    const completed = applyExperimentReview(
      continued,
      {
        outcome: "",
        independent_now: "",
        evidence_state: "stable",
        next: "complete",
        review_on: "2027-01-01",
      },
      { nowIso: T1 }
    );
    // A blank outcome keeps the last one; the "on your own" field starts
    // filled in, so clearing it means it no longer holds.
    expect(completed).toMatchObject({
      status: "completed",
      evidence_state: "stable",
      outcome: "Told it twice",
      independent_now: null,
      review_on: null,
    });
    expect(
      applyExperimentReview(row, { ...continued, next: "stop", review_on: null, evidence_state: "unknown", outcome: null, independent_now: null }, { nowIso: T1 }).status
    ).toBe("stopped");
  });

  test("focus is the active experiments, soonest review first", () => {
    const rows = [
      experiment("late", { review_on: "2026-12-20" }),
      experiment("undated", { review_on: null }),
      experiment("soon", { review_on: "2026-12-05" }),
      experiment("paused", { status: "paused", updated_at: T0 }),
      experiment("done", { status: "completed", updated_at: T1 }),
      experiment("archived", { archived_at: T1 }),
    ];
    const { focus, notInFocus } = splitExperiments(rows);
    expect(focus.map(row => row.id)).toEqual(["soon", "late", "undated"]);
    expect(notInFocus.map(row => row.id)).toEqual(["done", "paused"]);
    expect([...capabilitiesInFocus(rows)]).toEqual(["communication"]);
  });

  test("review is due on or after the review date, only while in focus", () => {
    expect(isReviewDue(experiment("a", { review_on: "2026-12-02" }), "2026-12-02")).toBe(true);
    expect(isReviewDue(experiment("b", { review_on: "2026-12-03" }), "2026-12-02")).toBe(false);
    expect(isReviewDue(experiment("c", { review_on: null }), "2026-12-02")).toBe(false);
    expect(
      isReviewDue(experiment("d", { review_on: "2026-11-01", status: "paused" }), "2026-12-02")
    ).toBe(false);
  });

  test("concentration is mentioned only once three are already in focus", () => {
    const two = [experiment("a"), experiment("b"), experiment("p", { status: "paused" })];
    expect(shouldMentionConcentration(two)).toBe(false);
    expect(shouldMentionConcentration([...two, experiment("c")])).toBe(true);
  });

  test("evidence notes group per experiment, newest first", () => {
    const note = (id: string, experimentId: string, observedOn: string) =>
      createEvidenceRow(
        { experimentId, observedOn, note: ` ${id} ` },
        { id, userId: USER, nowIso: T0 }
      );
    const grouped = groupEvidenceByExperiment([
      note("n1", "e1", "2026-12-01"),
      note("n2", "e1", "2026-12-03"),
      note("n3", "e2", "2026-12-02"),
      { ...note("n4", "e1", "2026-12-04"), archived_at: T1 },
    ]);
    expect(grouped.get("e1")?.map(row => row.id)).toEqual(["n2", "n1"]);
    expect(grouped.get("e1")?.[0].note).toBe("n2");
    expect(grouped.get("e2")?.map(row => row.id)).toEqual(["n3"]);
  });

  test("experiments linked to an ambition are the active ones", () => {
    const rows = [
      experiment("a", { ambition_id: "amb" }),
      experiment("b", { ambition_id: "amb", status: "completed" }),
      experiment("c", { ambition_id: "other" }),
    ];
    expect(experimentsForAmbition(rows, "amb").map(row => row.id)).toEqual(["a"]);
  });

  test("date keys add days across month and year ends", () => {
    expect(addDaysToDateKey("2026-12-25", 14)).toBe("2027-01-08");
    expect(addDaysToDateKey("2027-02-27", 2)).toBe("2027-03-01");
  });
});

describe("revisions and revisit dates", () => {
  test("a form keeps a revisit date still to come and blanks one already due", () => {
    expect(upcomingRevisitDate("2027-03-01", "2026-12-02")).toBe("2027-03-01");
    expect(upcomingRevisitDate("2026-12-02", "2026-12-02")).toBe("");
    expect(upcomingRevisitDate("2026-11-20", "2026-12-02")).toBe("");
    expect(upcomingRevisitDate(null, "2026-12-02")).toBe("");
  });

  test("running experiments follow a revised ambition; finished ones stay as history", () => {
    const rows = [
      experiment("running", { ambition_id: "old" }),
      experiment("paused", { ambition_id: "old", status: "paused" }),
      experiment("done", { ambition_id: "old", status: "completed" }),
      experiment("archived", { ambition_id: "old", archived_at: T0 }),
      experiment("other", { ambition_id: "elsewhere" }),
    ];
    const moved = relinkExperimentsToRevision(rows, "old", "new", { nowIso: T1 });
    expect(moved.map(row => row.id)).toEqual(["running", "paused"]);
    expect(moved.every(row => row.ambition_id === "new" && row.updated_at === T1)).toBe(true);
    expect(experimentsForAmbition([...rows, ...moved], "new").map(row => row.id)).toEqual([
      "running",
    ]);
  });
});
