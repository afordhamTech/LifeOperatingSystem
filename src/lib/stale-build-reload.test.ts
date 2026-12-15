import { describe, expect, it } from "vitest";
import {
  isChunkLoadError,
  shouldReloadForStaleBuild,
} from "./stale-build-reload";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("shouldReloadForStaleBuild", () => {
  it("reloads once, then not again within 30 seconds", () => {
    const storage = memoryStorage();
    expect(shouldReloadForStaleBuild(storage, 1_000_000)).toBe(true);
    expect(shouldReloadForStaleBuild(storage, 1_010_000)).toBe(false);
    expect(shouldReloadForStaleBuild(storage, 1_031_000)).toBe(true);
  });

  it("never reloads without storage to remember the last try", () => {
    expect(shouldReloadForStaleBuild(null)).toBe(false);
  });
});

describe("isChunkLoadError", () => {
  it("recognises the browsers' failed page-file messages", () => {
    expect(
      isChunkLoadError(
        new TypeError(
          "Failed to fetch dynamically imported module: https://x/assets/a.js"
        )
      )
    ).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Importing a module script failed."))
    ).toBe(true);
    expect(
      isChunkLoadError(
        new TypeError("error loading dynamically imported module")
      )
    ).toBe(true);
    expect(
      isChunkLoadError(new Error("Cannot read properties of undefined"))
    ).toBe(false);
  });
});
