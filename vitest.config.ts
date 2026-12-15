import { configDefaults, defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

const ALL_TESTS = ["api/**/*.test.ts", "api/**/*.spec.ts", "src/**/*.test.ts", "src/**/*.spec.ts"];

// These files boot embedded Postgres (PGlite, WASM) and replay every
// migration in beforeAll. Running several at once starved the fast unit
// tests of CPU (a 20 ms pure test once hit the 5 s timeout), so they get
// their own project and run one file at a time.
const SQL_TESTS = [
  "src/lib/mcat/sql/**/*.test.ts",
  "src/lib/mcat/decompose-sql.test.ts",
  "src/lib/checkpoints/sql/**/*.test.ts",
];

export default defineConfig({
  root: templateRoot,
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "src"),
      "@contracts": path.resolve(templateRoot, "contracts"),
      "@assets": path.resolve(templateRoot, "attached_assets"),
    },
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ALL_TESTS, exclude: [...configDefaults.exclude, ...SQL_TESTS] },
      },
      {
        extends: true,
        test: { name: "sql", include: SQL_TESTS, fileParallelism: false, hookTimeout: 60_000 },
      },
    ],
  },
});
