import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeTask } from "@/lib/task-system";
import { getSeedMcatTopics } from "./foundation";
import { generateMcatPhase0PlanOccurrences } from "./plan";
import type { McatPlanInstance } from "./types";

vi.mock("./repository", () => ({
  fetchActiveMcatPlanInstance: vi.fn(),
  fetchMcatPlanOccurrences: vi.fn(),
  fetchMcatTopics: vi.fn(),
  fetchMcatSessions: vi.fn(),
  fetchMcatErrors: vi.fn(),
  fetchMcatCarsEntries: vi.fn(),
  fetchMcatTasks: vi.fn(),
  rpcMarkDone: vi.fn(),
}));

const repo = await import("./repository");
const { loadMcatRawData } = await import("./loader");

const instance = { id: "plan-1", seed_start_date: "2026-06-01" } as McatPlanInstance;
const days = generateMcatPhase0PlanOccurrences("2026-06-01", { today: "2026-06-01", planInstanceId: "plan-1" });

beforeEach(() => {
  vi.mocked(repo.fetchActiveMcatPlanInstance).mockResolvedValue(instance);
  vi.mocked(repo.fetchMcatPlanOccurrences).mockResolvedValue(days);
  vi.mocked(repo.fetchMcatTopics).mockResolvedValue(getSeedMcatTopics());
  vi.mocked(repo.fetchMcatSessions).mockResolvedValue([]);
  vi.mocked(repo.fetchMcatErrors).mockResolvedValue([]);
  vi.mocked(repo.fetchMcatCarsEntries).mockResolvedValue([]);
  vi.mocked(repo.fetchMcatTasks).mockResolvedValue([]);
  vi.mocked(repo.rpcMarkDone).mockReset().mockResolvedValue({ occurrence_id: "x", task_id: null });
  vi.mocked(repo.fetchMcatPlanOccurrences).mockClear();
});

describe("loadMcatRawData (spec §14.7, §15.4)", () => {
  test("a failing critical dataset rejects the whole load", async () => {
    vi.mocked(repo.fetchMcatTopics).mockRejectedValue(new Error("topics down"));
    await expect(loadMcatRawData("user-1")).rejects.toThrow(/topics down/);
  });

  test("a failing non-critical dataset is reported and replaced with an empty list", async () => {
    vi.mocked(repo.fetchMcatErrors).mockRejectedValue(new Error("errors down"));
    const result = await loadMcatRawData("user-1");
    expect(result.failedNonCritical).toEqual(["errors"]);
    expect(result.input.errors).toEqual([]);
    expect(result.input.occurrences).toHaveLength(70);
  });

  test("a plan day whose task was finished in the Daily OS is marked done, then days are re-read", async () => {
    const task = makeTask({ title: "Study", status: "done", completed_at: "2026-06-01T18:00:00Z", mcat_occurrence_id: days[0].id });
    const inProgress = days.map((d, i) => (i === 0 ? { ...d, status: "in_progress" as const } : d));
    const reread = days.map((d, i) => (i === 0 ? { ...d, status: "completed" as const } : d));
    vi.mocked(repo.fetchMcatPlanOccurrences).mockResolvedValueOnce(inProgress).mockResolvedValueOnce(reread);
    vi.mocked(repo.fetchMcatTasks).mockResolvedValue([task]);

    const result = await loadMcatRawData("user-1");
    expect(repo.rpcMarkDone).toHaveBeenCalledWith(days[0].id, "2026-06-01T18:00:00Z");
    expect(repo.fetchMcatPlanOccurrences).toHaveBeenCalledTimes(2);
    expect(result.input.occurrences[0].status).toBe("completed");
  });

  test("a failed reconciliation is reported without failing the load", async () => {
    const task = makeTask({ title: "Study", status: "done", mcat_occurrence_id: days[0].id });
    vi.mocked(repo.fetchMcatPlanOccurrences).mockResolvedValue(days.map((d, i) => (i === 0 ? { ...d, status: "in_progress" as const } : d)));
    vi.mocked(repo.fetchMcatTasks).mockResolvedValue([task]);
    vi.mocked(repo.rpcMarkDone).mockRejectedValue(new Error("rpc down"));
    const result = await loadMcatRawData("user-1");
    expect(result.failedNonCritical).toEqual(["reconciliation"]);
  });

  test("with no active plan there are no days and nothing to reconcile", async () => {
    vi.mocked(repo.fetchActiveMcatPlanInstance).mockResolvedValue(null);
    const result = await loadMcatRawData("user-1");
    expect(result.input.planInstance).toBeNull();
    expect(result.input.occurrences).toEqual([]);
    expect(repo.fetchMcatPlanOccurrences).not.toHaveBeenCalled();
  });
});
