import { describe, expect, test } from "vitest";
import { deriveMcatStatus } from "./control-center-status";

const ok = { hasUser: true, isPending: false, isError: false, hasData: true, failedNonCritical: [] as string[] };

describe("deriveMcatStatus (spec §14.7)", () => {
  test("no user → unauthenticated", () => expect(deriveMcatStatus({ ...ok, hasUser: false })).toBe("unauthenticated"));
  test("first load with no data → loading", () => expect(deriveMcatStatus({ ...ok, isPending: true, hasData: false })).toBe("loading"));
  test("critical fetch failed with no usable data → error", () => expect(deriveMcatStatus({ ...ok, isError: true, hasData: false })).toBe("error"));
  test("a refetch failed but cached data is shown → stale", () => expect(deriveMcatStatus({ ...ok, isError: true, hasData: true })).toBe("stale"));
  test("a non-critical fetch failed → partial", () => expect(deriveMcatStatus({ ...ok, failedNonCritical: ["sessions"] })).toBe("partial"));
  test("everything loaded → ready", () => expect(deriveMcatStatus(ok)).toBe("ready"));
});
