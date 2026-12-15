import { saveStatusText } from "@/lib/workout/save-status";
import type { WorkoutSnapshot } from "@/lib/workout/store";
import { cn } from "@/lib/utils";

export function SaveStatus({
  snapshot,
  sessionId,
  className,
}: {
  snapshot: WorkoutSnapshot;
  sessionId: string | null;
  className?: string;
}) {
  const { text, tone } = saveStatusText(snapshot, sessionId);
  return (
    <span
      data-testid="save-status"
      title={snapshot.errorMessage ?? undefined}
      className={cn(
        "inline-flex items-center gap-1.5 text-xs",
        tone === "ok" && "text-[#4f7d5a]",
        tone === "wait" && "text-muted-foreground",
        tone === "warn" && "text-[#9a7330]",
        tone === "bad" && "font-semibold text-[#c97a73]",
        className
      )}
    >
      <span
        className={cn(
          "h-2 w-2 rounded-full",
          tone === "ok" && "bg-[#6a9a74]",
          tone === "wait" && "bg-muted-foreground/50",
          tone === "warn" && "bg-[#c39a4e]",
          tone === "bad" && "bg-[#c97a73]"
        )}
      />
      {text}
    </span>
  );
}
