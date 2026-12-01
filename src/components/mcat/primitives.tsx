import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function HeroStat({
  icon,
  label,
  value,
  sub,
  tone = "neutral",
  progress,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "warn" | "muted" | "neutral";
  progress?: number;
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : tone === "muted"
          ? "text-muted-foreground"
          : "text-foreground";
  return (
    <div className="card-surface p-3">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <span className="text-primary">{icon}</span>
        <span className="text-[10px] uppercase tracking-wider">{label}</span>
      </div>
      <div className={cn("mt-1.5 text-base font-semibold", toneClass)}>{value}</div>
      {sub ? <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div> : null}
      {typeof progress === "number" ? (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full transition-all", progress >= 100 ? "bg-emerald-600" : "bg-primary")}
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-xs">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold text-foreground" title={value}>
        {value}
      </div>
    </div>
  );
}

export function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-background/70 p-2">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold text-foreground" title={value}>
        {value}
      </div>
    </div>
  );
}

export function CountBadge({ count, tone = "neutral" }: { count: number; tone?: "warn" | "neutral" | "good" }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums",
        tone === "warn"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : tone === "good"
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {count}
    </span>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min = 0,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
}) {
  return (
    <label className="block text-[10px] uppercase tracking-wider text-muted-foreground">
      {label}
      <input
        className="input-dark mt-1 w-full"
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? value : 0}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

/** A 1–10 slider that can be left blank (null = not recorded). */
export function ConfidenceField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
      <div className="flex items-center justify-between">
        <span>{label}</span>
        {value == null ? (
          <button type="button" className="normal-case tracking-normal text-primary hover:underline" onClick={() => onChange(5)}>
            Rate it
          </button>
        ) : (
          <span className="flex items-center gap-2">
            <span className="tabular-nums">{value}/10</span>
            <button type="button" className="normal-case tracking-normal hover:underline" onClick={() => onChange(null)}>
              Clear
            </button>
          </span>
        )}
      </div>
      {value == null ? (
        <div className="mt-2 text-[11px] normal-case tracking-normal text-muted-foreground">Not recorded</div>
      ) : (
        <input
          className="slider-dark mt-2"
          type="range"
          min={1}
          max={10}
          value={value}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      )}
    </div>
  );
}
