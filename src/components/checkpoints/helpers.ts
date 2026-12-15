// Plain helpers for the checkpoint pages: dates as people read them,
// copying to the clipboard, and the threads in use.
import { toast } from "sonner";
import { sortCheckpoints } from "@/lib/checkpoints/merge";
import type { StoredCheckpoint } from "@/lib/checkpoints/types";

export function savedLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "an unknown time"
    : date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function copyText(text: string, quiet = false) {
  if (!navigator.clipboard) {
    toast.error("This browser won't copy automatically. Select the text and copy it.");
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => {
      if (!quiet) toast.success("Copied");
    },
    () => toast.error("Couldn't copy. Select the text and copy it."),
  );
}

export function knownThreads(items: readonly StoredCheckpoint[]): string[] {
  const names = new Set<string>();
  for (const item of sortCheckpoints(items.filter((row) => !row.deleted && !row.archived_at))) names.add(item.thread);
  return [...names];
}
