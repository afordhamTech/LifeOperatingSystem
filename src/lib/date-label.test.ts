import { describe, expect, it } from "vitest";
import { dateKeyDaysBefore, formatDateKeyLabel } from "@/lib/date-label";

describe("date labels", () => {
  it("labels a date key as that local day", () => {
    expect(formatDateKeyLabel("2026-12-14")).toBe("Mon, Dec 14");
    expect(formatDateKeyLabel("not a date")).toBe("not a date");
  });

  it("counts back calendar days across a month and a daylight-saving change", () => {
    expect(dateKeyDaysBefore("2026-12-15", 6)).toBe("2026-12-09");
    expect(dateKeyDaysBefore("2026-03-02", 6)).toBe("2026-02-24");
    expect(dateKeyDaysBefore("2026-11-03", 3)).toBe("2026-10-31");
  });
});
