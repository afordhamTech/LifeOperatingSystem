// Writers announce Lifeee data changes with one window event, so the
// canonical AI prompt context (useCanonicalPromptContext, mounted on every
// route) can reload without each page wiring its own invalidation.

export const LIFEEE_CONTEXT_INVALIDATE_EVENT = "lifeee:prompt-context-invalidate";

// Other tabs and windows of the app on this device hear about MCAT task
// changes here, so an /mcat page open elsewhere moves on too.
export const LIFEEE_OTHER_TABS_CHANNEL = "lifeee:data-changes";

export type LifeeeDataChange = {
  /**
   * An MCAT plan day's task changed outside the MCAT page (the Daily OS), so
   * the MCAT query has to refetch for its loader to reconcile the plan day.
   * Other tabs refetch too.
   */
  mcatTask?: boolean;
};

function dispatchHere(change: LifeeeDataChange): void {
  const target = (globalThis as { window?: { dispatchEvent?: (event: Event) => boolean } }).window;
  if (!target?.dispatchEvent || typeof CustomEvent !== "function") return;
  target.dispatchEvent(new CustomEvent(LIFEEE_CONTEXT_INVALIDATE_EVENT, { detail: { mcatTask: Boolean(change.mcatTask) } }));
}

type MessageListener = (event: { data: unknown }) => void;

/** The part of BroadcastChannel used here (browsers and Node have it). */
type Channel = {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: MessageListener): void;
  removeEventListener(type: "message", listener: MessageListener): void;
  /** Node only: don't keep the process alive for the channel (tests). */
  unref?: () => void;
};

// One channel per tab, for sending and receiving: a channel never receives
// its own messages, so a tab doesn't hear its own changes twice.
let channel: Channel | null | undefined;

function otherTabs(): Channel | null {
  if (channel === undefined) {
    try {
      const Open = (globalThis as unknown as { BroadcastChannel?: new (name: string) => Channel }).BroadcastChannel;
      channel = typeof Open === "function" ? new Open(LIFEEE_OTHER_TABS_CHANNEL) : null;
      channel?.unref?.();
    } catch {
      channel = null;
    }
  }
  return channel;
}

export function notifyLifeeeDataChanged(change: LifeeeDataChange = {}): void {
  dispatchHere(change);
  if (!change.mcatTask) return;
  try {
    otherTabs()?.postMessage({ mcatTask: true } satisfies LifeeeDataChange);
  } catch {
    // A closed or unavailable channel only costs the other tabs' refresh.
  }
}

/**
 * Repeats MCAT task changes announced in other tabs as this tab's own event,
 * until the returned function is called. Nothing is sent on, so it can't echo.
 */
export function listenForOtherTabsChanges(): () => void {
  const incoming = otherTabs();
  if (!incoming) return () => undefined;
  const onMessage: MessageListener = (event) => {
    if ((event.data as LifeeeDataChange | null)?.mcatTask) dispatchHere({ mcatTask: true });
  };
  incoming.addEventListener("message", onMessage);
  return () => incoming.removeEventListener("message", onMessage);
}

/** True when the event says an MCAT plan day's task changed (see LifeeeDataChange). */
export function isMcatTaskChange(event: Event): boolean {
  return event instanceof CustomEvent && Boolean((event.detail as LifeeeDataChange | null)?.mcatTask);
}
