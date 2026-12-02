import { MCAT_PHASE_REGISTRY } from "@/lib/mcat/phase-0-template";
import { cn } from "@/lib/utils";

/** The MCAT prep phases: Phase 0 active, later phases locked. */
export function RoadmapCard() {
  return (
    <section>
      <p className="text-xs text-muted-foreground">
        Phase 0 builds the foundation; later phases unlock after the Phase 0 checkpoint.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {MCAT_PHASE_REGISTRY.map((phase) => {
          const isActive = phase.status === "active";
          return (
            <li
              key={phase.template_key}
              className={cn("rounded-md border p-3", isActive ? "border-primary/40 bg-primary/5" : "border-border bg-muted/30")}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-foreground">{phase.phase_name}</div>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                    isActive ? "bg-primary text-primary-foreground" : "border border-border bg-background text-muted-foreground",
                  )}
                >
                  {isActive ? "Active" : "Locked"}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{phase.purpose}</p>
              {!phase.can_seed ? (
                <p className="mt-1 text-[11px] italic text-muted-foreground">{phase.unlock_hint ?? "Locked until the Phase 0 checkpoint."}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
