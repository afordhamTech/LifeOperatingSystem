// Pieces shared by the pages that save and resume checkpoints (Continue,
// Academics): where the checkpoints are stored, the thread picker, and the
// buttons that copy a resume message into a chat.
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { chatGptUrl, claudeUrl, fitsInLink } from "@/lib/checkpoints/links";
import type { CheckpointSnapshot } from "@/lib/checkpoints/store";
import { normalizeThread } from "@/lib/checkpoints/thread";
import { GENERAL_THREAD } from "@/lib/checkpoints/types";
import { copyText } from "./helpers";

const NEW_THREAD = "__new__";

export function StorageLine({
  snapshot,
  sessionLoading,
  noun = "checkpoints",
}: {
  snapshot: CheckpointSnapshot;
  sessionLoading: boolean;
  noun?: string;
}) {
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
          to keep {noun} in your account and reach them from your other devices.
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
          Saved on this device only. Account storage for {noun} isn't switched on yet, so other devices can't see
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

export function ThreadPicker({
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

export function ResumeButtons({ message, what = "checkpoint" }: { message: string; what?: string }) {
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
      <p className="w-full text-xs text-muted-foreground">
        {inLink
          ? "Both buttons copy it too, so if the chat opens empty, just paste."
          : `Long ${what}: the chat opens empty, so paste it there.`}
      </p>
    </div>
  );
}
