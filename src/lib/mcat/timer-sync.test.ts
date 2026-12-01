import { describe, expect, test } from "vitest";
import { createMcatTimerSync } from "./timer-sync";

// A page left open on one device reads the saved timer again when it comes
// back into view (fourth review). The read wins unless this page has a
// change Supabase hasn't confirmed, so it never undoes the person's own action.
describe("which timer copy a read of the saved timer keeps", () => {
  test("with nothing changed here, the saved timer wins (another device's newer timer shows)", () => {
    const sync = createMcatTimerSync();
    const done = sync.beginRead();
    expect(done()).toBe("use-saved");
  });

  test("a change made here during the read is newer than what the read returned", () => {
    const sync = createMcatTimerSync();
    const done = sync.beginRead();
    sync.saving();
    expect(done()).toBe("changed-during-read");
  });

  test("a read that began while a save was unanswered may predate it, so it doesn't win", () => {
    const sync = createMcatTimerSync();
    const answered = sync.saving();
    const done = sync.beginRead();
    answered(true);
    expect(done()).toBe("unsaved-change");
    // A read that begins after the save was confirmed sees it.
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("after a failed save, this page's copy is the newer one until a later save goes through", () => {
    const sync = createMcatTimerSync();
    sync.saving()(false);
    expect(sync.beginRead()()).toBe("unsaved-change");
    sync.saving()(true);
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("an earlier save answering late doesn't hide that the latest one failed", () => {
    const sync = createMcatTimerSync();
    const first = sync.saving();
    const second = sync.saving();
    second(false);
    first(true);
    expect(sync.beginRead()()).toBe("unsaved-change");
  });

  test("the latest save succeeding settles an earlier failed one", () => {
    const sync = createMcatTimerSync();
    const first = sync.saving();
    const second = sync.saving();
    first(false);
    second(true);
    expect(sync.beginRead()()).toBe("use-saved");
  });

  test("answering a save twice counts once", () => {
    const sync = createMcatTimerSync();
    const answered = sync.saving();
    answered(false);
    answered(true);
    expect(sync.beginRead()()).toBe("unsaved-change");
  });

  test("a new sign-in forgets earlier saves, so its read wins as before", () => {
    const sync = createMcatTimerSync();
    const stillOut = sync.saving();
    sync.saving()(false);
    sync.reset();
    expect(sync.beginRead()()).toBe("use-saved");
    // A save from before the sign-in answering now changes nothing.
    stillOut(false);
    expect(sync.beginRead()()).toBe("use-saved");
  });
});
