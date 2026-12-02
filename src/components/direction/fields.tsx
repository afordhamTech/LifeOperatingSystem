import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A labelled form field. The label is wired to the control by id. */
export function Field({
  label,
  hint,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  optional?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-foreground">
        {label}
        {optional ? (
          <span className="ml-1 font-normal text-muted-foreground">
            (optional)
          </span>
        ) : null}
      </label>
      {children(id)}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export const textAreaClass = "input-dark h-auto min-h-[72px] resize-y py-2";

/** A small text button for secondary actions inside cards. */
export function LinkButton({
  children,
  onClick,
  disabled,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "rounded-md px-1.5 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
    >
      {children}
    </button>
  );
}

/** Sync problems and unsaved drafts, shared by both pages. */
export function DirectionNotices({
  syncError,
  draftCount,
  hasSupabaseConfig,
  onRetry,
}: {
  syncError: string | null;
  draftCount: number;
  hasSupabaseConfig: boolean;
  onRetry: () => void;
}) {
  return (
    <>
      {syncError ? (
        <div
          role="alert"
          className="notice-warning flex flex-wrap items-center justify-between gap-2"
        >
          <span>{syncError}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </div>
      ) : null}
      {draftCount > 0 ? (
        <p className="notice-soft" role="status">
          {draftCount === 1 ? "1 unsaved item is" : `${draftCount} unsaved items are`}{" "}
          {hasSupabaseConfig
            ? "kept in this tab until you sign in, then saved to your account. Closing or reloading the tab clears them."
            : "kept in this tab only. Closing or reloading the tab clears them."}
        </p>
      ) : null}
    </>
  );
}
