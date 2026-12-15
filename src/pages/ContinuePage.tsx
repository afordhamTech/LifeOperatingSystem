// Continue: save where a line of work stopped, and pick it up again in any
// AI chat with one tap. Experiment 1 of the Dec 2026 redesign: Life OS as the
// state that chats and the phone read from, not a place to work.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCheckpoints } from "@/hooks/useCheckpoints";
import { describeAge, resumeMessage } from "@/lib/checkpoints/format";
import { chatGptUrl, claudeUrl, fitsInLink, readCaptureFragment, readLinkUrl } from "@/lib/checkpoints/links";
import { latestPerThread, sortCheckpoints } from "@/lib/checkpoints/merge";
import { fetchReadLink, replaceReadLink, turnOffReadLink, type ReadLink } from "@/lib/checkpoints/read-link";
import type { CheckpointSnapshot, CheckpointStore } from "@/lib/checkpoints/store";
import { guessThread, normalizeThread } from "@/lib/checkpoints/thread";
import { GENERAL_THREAD, type StoredCheckpoint } from "@/lib/checkpoints/types";

const NEW_THREAD = "__new__";

function savedLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "an unknown time"
    : date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function copyText(text: string, quiet = false) {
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

function knownThreads(items: readonly StoredCheckpoint[]): string[] {
  const names = new Set<string>();
  for (const item of sortCheckpoints(items.filter((row) => !row.deleted && !row.archived_at))) names.add(item.thread);
  return [...names];
}

function StorageLine({ snapshot, sessionLoading }: { snapshot: CheckpointSnapshot; sessionLoading: boolean }) {
  if (sessionLoading) return <p className="text-xs text-muted-foreground">Checking your sign-in…</p>;
  const pending = snapshot.pendingCount;
  switch (snapshot.storage) {
    case "device":
      return (
        <p className="text-xs text-muted-foreground">
          Saved on this device only.{" "}
          <Link to="/login" className="font-medium text-primary underline-offset-2 hover:underline">
            Sign in
          </Link>{" "}
          to keep checkpoints in your account and reach them from your other devices.
        </p>
      );
    case "checking":
      return <p className="text-xs text-muted-foreground">Checking your account…</p>;
    case "account":
      return (
        <p className="text-xs text-muted-foreground">
          {pending > 0 ? `Saving ${pending} change${pending === 1 ? "" : "s"} to your account…` : "Everything here is saved in your account."}
        </p>
      );
    case "no-table":
      return (
        <p className="text-xs status-yellow">
          Saved on this device only. Account storage for checkpoints isn't switched on yet, so other devices can't see
          these. They'll move to your account once it is.
        </p>
      );
    case "offline":
      return (
        <p className="text-xs status-yellow">
          Can't reach your account right now. {pending > 0 ? `${pending} change${pending === 1 ? " is" : "s are"} saved here and will go up when you're back online.` : ""}
        </p>
      );
    case "error":
      return (
        <p className="text-xs status-red">
          Your account answered with an error, so recent changes are only on this device: {snapshot.errorMessage}
        </p>
      );
  }
}

function ThreadPicker({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: string[];
  onChange: (thread: string) => void;
  label: string;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const all = useMemo(() => {
    const list = [...options];
    if (!list.includes(value)) list.unshift(value);
    if (!list.includes(GENERAL_THREAD)) list.push(GENERAL_THREAD);
    return list;
  }, [options, value]);

  if (adding) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          autoFocus
          aria-label="New thread name"
          className="input-dark h-9 w-40"
          value={draft}
          placeholder="Thread name"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && draft.trim()) {
              onChange(normalizeThread(draft));
              setAdding(false);
              setDraft("");
            }
            if (event.key === "Escape") setAdding(false);
          }}
        />
        <button
          type="button"
          className="btn-secondary h-9 px-3 py-1 text-xs"
          disabled={!draft.trim()}
          onClick={() => {
            onChange(normalizeThread(draft));
            setAdding(false);
            setDraft("");
          }}
        >
          Use
        </button>
      </span>
    );
  }
  return (
    <select
      aria-label={label}
      className="input-dark h-9 w-auto max-w-[12rem] py-1"
      value={value}
      onChange={(event) => {
        if (event.target.value === NEW_THREAD) setAdding(true);
        else onChange(event.target.value);
      }}
    >
      {all.map((thread) => (
        <option key={thread} value={thread}>
          {thread}
        </option>
      ))}
      <option value={NEW_THREAD}>New thread…</option>
    </select>
  );
}

function ResumeButtons({ item }: { item: StoredCheckpoint }) {
  const message = resumeMessage(item, savedLabel(item.saved_at));
  const inLink = fitsInLink(message);
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <a
        className="btn-primary px-3 py-1.5 text-xs"
        href={chatGptUrl(message)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => copyText(message, true)}
      >
        Copy and open ChatGPT
      </a>
      <a
        className="btn-secondary px-3 py-1.5 text-xs"
        href={claudeUrl(message)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => copyText(message, true)}
      >
        Copy and open Claude
      </a>
      <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => copyText(message)}>
        Copy
      </button>
      {!inLink ? (
        <p className="w-full text-xs text-muted-foreground">Long checkpoint: the chat opens empty, so paste it there.</p>
      ) : null}
    </div>
  );
}

function CheckpointEditor({
  item,
  threads,
  store,
}: {
  item: StoredCheckpoint;
  threads: string[];
  store: CheckpointStore;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">Thread</span>
      <ThreadPicker
        label="Move this checkpoint to thread"
        value={item.thread}
        options={threads}
        onChange={(thread) => {
          if (thread !== item.thread && !store.setThread(item.id, thread)) toast.error("Couldn't change it on this device.");
        }}
      />
      <button
        type="button"
        className="rounded-lg px-2 py-1 font-medium status-red hover:bg-rose-50"
        onClick={() => {
          const removed = store.remove(item.id);
          if (!removed) return toast.error("Couldn't delete it on this device.");
          toast("Checkpoint deleted", { action: { label: "Undo", onClick: () => store.restore(removed) } });
        }}
      >
        Delete
      </button>
    </div>
  );
}

function ThreadCard({
  latest,
  history,
  threads,
  store,
  now,
  signedIn,
}: {
  latest: StoredCheckpoint;
  history: StoredCheckpoint[];
  threads: string[];
  store: CheckpointStore;
  now: Date;
  signedIn: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  const [editing, setEditing] = useState(false);
  const long = latest.body.length > 280 || latest.body.split("\n").length > 4;
  return (
    <article className="card-surface p-4" aria-label={`${latest.thread} checkpoint`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-foreground">{latest.thread}</h3>
        <span className="text-xs text-muted-foreground">
          {describeAge(new Date(latest.saved_at), now)}
          {signedIn && latest.pending ? " · not in your account yet" : ""}
        </span>
      </header>
      <p className={`mt-2 whitespace-pre-wrap break-words text-sm text-foreground ${expanded ? "" : "line-clamp-4"}`}>
        {latest.body}
      </p>
      {long ? (
        <button
          type="button"
          className="mt-1 text-xs font-medium text-primary"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      ) : null}
      <ResumeButtons item={latest} />
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {history.length > 0 ? (
          <button type="button" className="font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowEarlier((v) => !v)}>
            {showEarlier ? "Hide earlier" : `Earlier (${history.length})`}
          </button>
        ) : null}
        <button type="button" className="font-medium text-muted-foreground hover:text-foreground" onClick={() => setEditing((v) => !v)}>
          {editing ? "Done editing" : "Edit"}
        </button>
        <button
          type="button"
          className="font-medium text-muted-foreground hover:text-foreground"
          onClick={() => {
            if (!store.setThreadHidden(latest.thread, true)) return toast.error("Couldn't hide it on this device.");
            toast(`${latest.thread} hidden`, {
              action: { label: "Undo", onClick: () => store.setThreadHidden(latest.thread, false) },
            });
          }}
        >
          Hide thread
        </button>
      </div>
      {editing ? <CheckpointEditor item={latest} threads={threads} store={store} /> : null}
      {showEarlier ? (
        <ol className="mt-3 space-y-3 border-t border-border pt-3">
          {history.map((item) => (
            <li key={item.id}>
              <p className="text-xs text-muted-foreground">{savedLabel(item.saved_at)}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground line-clamp-6">{item.body}</p>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                <button type="button" className="font-medium text-primary" onClick={() => copyText(resumeMessage(item, savedLabel(item.saved_at)))}>
                  Copy
                </button>
              </div>
              {editing ? <CheckpointEditor item={item} threads={threads} store={store} /> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}

function ReadLinkPanel({
  userId,
  storage,
  now,
}: {
  userId: string | null;
  storage: CheckpointSnapshot["storage"];
  now: Date;
}) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "ready" | "error"; link: ReadLink | null; message?: string }>({
    status: "idle",
    link: null,
  });
  const [open, setOpen] = useState(false);
  const usable = Boolean(userId) && storage !== "no-table" && storage !== "device";

  useEffect(() => {
    if (!open || !usable || state.status !== "idle") return;
    setState({ status: "loading", link: null });
    fetchReadLink().then(
      (link) => setState({ status: "ready", link }),
      (error: unknown) =>
        setState({ status: "error", link: null, message: error instanceof Error ? error.message : "Couldn't check your link." }),
    );
  }, [open, usable, state.status]);

  const url = state.link ? readLinkUrl(window.location.origin, state.link.token) : null;
  const instruction = url
    ? `Before we start, open ${url} and continue from my latest checkpoint for the thread we're working on.`
    : "";

  async function makeLink() {
    if (!userId) return;
    setState((previous) => ({ ...previous, status: "loading" }));
    try {
      setState({ status: "ready", link: await replaceReadLink(userId) });
    } catch (error) {
      setState({ status: "error", link: null, message: error instanceof Error ? error.message : "Couldn't make a link." });
    }
  }

  async function turnOff() {
    if (!userId) return;
    setState((previous) => ({ ...previous, status: "loading" }));
    try {
      await turnOffReadLink(userId);
      setState({ status: "ready", link: null });
      toast("Link turned off. Anyone who had it can no longer read your checkpoints.");
    } catch (error) {
      setState((previous) => ({ ...previous, status: "error", message: error instanceof Error ? error.message : "Couldn't turn it off." }));
    }
  }

  return (
    <details className="card-surface p-4" onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-sm font-semibold text-foreground">Private link for AI chats</summary>
      <div className="mt-3 space-y-3 text-sm text-foreground">
        <p className="text-muted-foreground">
          A chat that can open web links reads your newest checkpoint from each of your 10 most recent threads, so you
          don't paste anything. Nothing else is in it. Anyone who has the link can read those checkpoints, so keep it in
          your own chats and turn it off whenever you like.
        </p>
        {!usable ? (
          <p className="text-muted-foreground">
            {userId ? "Available once account storage for checkpoints is switched on." : "Sign in to make a private link."}
          </p>
        ) : state.status === "loading" || state.status === "idle" ? (
          <p className="text-muted-foreground">Checking…</p>
        ) : state.status === "error" ? (
          <p className="status-red">Couldn't reach your link settings: {state.message}</p>
        ) : url && state.link ? (
          <>
            <p className="break-all rounded-lg bg-muted px-3 py-2 font-mono-data text-xs">{url}</p>
            <p className="text-xs text-muted-foreground">
              {state.link.last_read_at
                ? `Last opened ${describeAge(new Date(state.link.last_read_at), now)}.`
                : "Not opened yet. When a chat reads it, this line will say when."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => copyText(url)}>
                Copy link
              </button>
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => copyText(instruction)}>
                Copy a line for your chat
              </button>
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={makeLink}>
                Make a new link
              </button>
              <button type="button" className="rounded-xl px-3 py-1.5 text-xs font-semibold status-red hover:bg-rose-50" onClick={turnOff}>
                Turn off
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              The line reads: “{instruction}” Paste it into a chat, or into the instructions of a chat that runs on a schedule.
            </p>
          </>
        ) : (
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={makeLink}>
            Make a private link
          </button>
        )}
      </div>
    </details>
  );
}

function PhoneSetup() {
  const origin = typeof window === "undefined" ? "https://chancetheory.app" : window.location.origin;
  return (
    <details className="card-surface p-4">
      <summary className="cursor-pointer text-sm font-semibold text-foreground">Save from your iPhone's share sheet</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-foreground">
        <li>Open the Shortcuts app and tap + to make a shortcut. Name it “Save to Life OS”.</li>
        <li>Open its settings (the i button) and turn on Show in Share Sheet. Let it receive Text.</li>
        <li>
          Add the action <strong>URL Encode</strong> on the Shortcut Input. Then add <strong>Text</strong> with{" "}
          <span className="break-all font-mono-data text-xs">{origin}/continue#capture=</span> followed by the URL Encoded
          Text. Finish with <strong>Open URLs</strong>.
        </li>
        <li>
          In ChatGPT or Claude, select the checkpoint text, tap Share, then “Save to Life OS”. It saves straight away and
          offers Undo.
        </li>
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        The share sheet opens Safari, so sign in to Life OS once in Safari as well. The text travels after the # in the
        link, so it never reaches the server's logs. To put Life OS on your home screen, open it in Safari, tap Share,
        then Add to Home Screen.
      </p>
    </details>
  );
}

export default function ContinuePage() {
  const { snapshot, store, userId, sessionLoading } = useCheckpoints();
  const [body, setBody] = useState("");
  const [chosenThread, setChosenThread] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const threads = useMemo(() => knownThreads(snapshot.items), [snapshot.items]);
  const visible = useMemo(() => snapshot.items.filter((item) => !item.deleted), [snapshot.items]);
  const latest = useMemo(() => latestPerThread(visible), [visible]);
  const hiddenThreads = useMemo(
    () => [...new Set(visible.filter((item) => item.archived_at).map((item) => item.thread))].filter((name) => !threads.includes(name)),
    [visible, threads],
  );

  // A share-sheet Shortcut opens /continue#capture=<text>. Once we know whose
  // checkpoints these are, save the text and clear the fragment so a reload
  // can't save it twice.
  useEffect(() => {
    if (sessionLoading || snapshot.owner !== userId) return;
    const text = readCaptureFragment(window.location.hash);
    if (!text) return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    const result = store.save({ body: text, thread: guessThread(text, threads), source: "share" });
    if (result.status === "duplicate") toast("Already saved a moment ago.");
    else if (result.status === "failed") toast.error(result.reason);
  }, [sessionLoading, snapshot.owner, userId, store, threads]);

  const guessedThread = useMemo(() => guessThread(body, threads), [body, threads]);
  const thread = chosenThread ?? guessedThread;

  function save() {
    const result = store.save({ body, thread, source: "app" });
    if (result.status === "failed") return toast.error(result.reason);
    if (result.status === "duplicate") return toast("Already saved a moment ago.");
    setBody("");
    setChosenThread(null);
    const where = snapshot.owner ? "" : " on this device";
    toast(`Saved to ${result.item.thread}${where}`, {
      action: { label: "Undo", onClick: () => store.remove(result.item.id) },
    });
    textareaRef.current?.focus();
  }

  const shared = snapshot.lastShareId ? visible.find((item) => item.id === snapshot.lastShareId) ?? null : null;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-24 lg:pt-2">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-foreground">Continue</h1>
        <p className="text-sm text-muted-foreground">Save where you stopped. Pick it up in any chat with one tap.</p>
        <StorageLine snapshot={snapshot} sessionLoading={sessionLoading} />
      </header>

      {snapshot.deviceOnlyCount > 0 ? (
        <section className="card-surface flex flex-wrap items-center gap-3 p-4 text-sm" aria-label="Checkpoints saved before sign-in">
          <p className="min-w-[12rem] flex-1">
            {snapshot.deviceOnlyCount} checkpoint{snapshot.deviceOnlyCount === 1 ? " was" : "s were"} saved on this device
            before you signed in.
          </p>
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => store.moveDeviceItems()}>
            Move to my account
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => store.keepDeviceItems()}>
            Leave them here
          </button>
        </section>
      ) : null}

      {shared ? (
        <section className="card-surface flex flex-wrap items-center gap-2 p-4 text-sm" aria-live="polite">
          <span className="font-medium">Saved from your share sheet to</span>
          <ThreadPicker
            label="Thread for the shared checkpoint"
            value={shared.thread}
            options={threads}
            onChange={(name) => store.setThread(shared.id, name)}
          />
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => {
              store.remove(shared.id);
              store.dismissLastShare();
            }}
          >
            Undo
          </button>
          <button type="button" className="ml-auto text-xs text-muted-foreground" onClick={() => store.dismissLastShare()}>
            Dismiss
          </button>
        </section>
      ) : null}

      <section className="card-surface space-y-3 p-4" aria-label="Save a checkpoint">
        <label htmlFor="checkpoint-body" className="sr-only">
          Checkpoint
        </label>
        <textarea
          id="checkpoint-body"
          ref={textareaRef}
          className="input-dark min-h-[6rem] resize-y py-3 leading-relaxed"
          placeholder="Paste a checkpoint from a chat, or say where you stopped and what's next."
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && body.trim()) {
              event.preventDefault();
              save();
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            Thread
            <ThreadPicker
              label="Thread for this checkpoint"
              value={thread}
              options={threads}
              onChange={(name) => setChosenThread(name)}
            />
          </span>
          <button type="button" className="btn-primary" disabled={!body.trim()} onClick={save}>
            Save
          </button>
        </div>
      </section>

      <section className="space-y-3" aria-label="Where you left off">
        {latest.length === 0 ? (
          <p className="px-1 text-sm text-muted-foreground">
            {snapshot.storage === "checking" ? "Loading your checkpoints…" : "No checkpoints yet. The next time you stop partway through something, save where you are."}
          </p>
        ) : (
          latest.map((item) => (
            <ThreadCard
              key={item.thread}
              latest={item}
              history={sortCheckpoints(visible.filter((row) => row.thread === item.thread && row.id !== item.id && !row.archived_at))}
              threads={threads}
              store={store}
              now={now}
              signedIn={snapshot.owner !== null}
            />
          ))
        )}
        {hiddenThreads.length > 0 ? (
          <div className="px-1 text-xs text-muted-foreground">
            <button type="button" className="font-medium hover:text-foreground" onClick={() => setShowHidden((v) => !v)}>
              {showHidden ? "Hide the hidden threads" : `Hidden threads (${hiddenThreads.length})`}
            </button>
            {showHidden ? (
              <ul className="mt-2 space-y-1">
                {hiddenThreads.map((name) => (
                  <li key={name} className="flex items-center gap-3">
                    <span className="text-foreground">{name}</span>
                    <button type="button" className="font-medium text-primary" onClick={() => store.setThreadHidden(name, false)}>
                      Show again
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      <ReadLinkPanel userId={userId} storage={snapshot.storage} now={now} />
      <PhoneSetup />
    </div>
  );
}
