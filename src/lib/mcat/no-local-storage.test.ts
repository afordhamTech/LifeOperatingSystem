import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// Spec §5 / §14.8: Supabase is the source of truth. The only MCAT code allowed
// to touch localStorage is the running-timer mirror.
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const ALLOWED = new Set(["src/lib/mcat/active-session-mirror.ts"]);

/** Source with comments removed, so prose mentioning the mirror doesn't count. */
function code(file: string): string {
  return readFileSync(`${ROOT}${file}`, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function sources(dir: string): string[] {
  return readdirSync(`${ROOT}${dir}`, { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(rel);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [rel] : [];
  });
}

describe("no durable MCAT data in localStorage (spec §14.8)", () => {
  test("only the timer mirror references localStorage", () => {
    const files = [
      ...sources("src/lib/mcat"),
      ...sources("src/components/mcat"),
      "src/hooks/useMcatData.ts",
      "src/hooks/useMcatControlCenter.ts",
      "src/pages/McatFoundationPage.tsx",
    ];
    const offenders = files.filter((file) => !ALLOWED.has(file) && code(file).includes("localStorage"));
    expect(offenders).toEqual([]);
  });
});
