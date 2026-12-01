// Writers announce Lifeee data changes with one window event, so the
// canonical AI prompt context (useCanonicalPromptContext, mounted on every
// route) can reload without each page wiring its own invalidation.

export const LIFEEE_CONTEXT_INVALIDATE_EVENT = "lifeee:prompt-context-invalidate";

export type LifeeeDataChange = {
  /**
   * An MCAT plan day's task changed outside the MCAT page (the Daily OS), so
   * the MCAT query has to refetch for its loader to reconcile the plan day.
   */
  mcatTask?: boolean;
};

export function notifyLifeeeDataChanged(change: LifeeeDataChange = {}): void {
  const target = (globalThis as { window?: { dispatchEvent?: (event: Event) => boolean } }).window;
  if (!target?.dispatchEvent || typeof CustomEvent !== "function") return;
  target.dispatchEvent(new CustomEvent(LIFEEE_CONTEXT_INVALIDATE_EVENT, { detail: { mcatTask: Boolean(change.mcatTask) } }));
}

/** True when the event says an MCAT plan day's task changed (see LifeeeDataChange). */
export function isMcatTaskChange(event: Event): boolean {
  return event instanceof CustomEvent && Boolean((event.detail as LifeeeDataChange | null)?.mcatTask);
}
