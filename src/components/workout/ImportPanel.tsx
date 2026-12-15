import { useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { PLANNER_INSTRUCTION } from "@/lib/workout/instruction";

export function ImportPanel({
  onImport,
  onEmpty,
  onCopy,
}: {
  onImport: (text: string) => void;
  onEmpty: () => void;
  onCopy: (text: string, what: string) => void;
}) {
  const [text, setText] = useState("");
  const [pasteFailed, setPasteFailed] = useState(false);
  const canRead =
    typeof navigator !== "undefined" && !!navigator.clipboard?.readText;

  return (
    <section className="mx-auto max-w-xl space-y-3" data-testid="import-panel">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Workout</h1>
        <p className="text-sm text-muted-foreground">
          Paste the workout from your training chat. Weights included or not.
        </p>
      </div>
      {canRead ? (
        <button
          type="button"
          onClick={async () => {
            try {
              const clip = await navigator.clipboard.readText();
              if (clip.trim()) {
                setText(clip);
                setPasteFailed(false);
              }
            } catch {
              setPasteFailed(true);
            }
          }}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-base text-foreground"
        >
          <ClipboardPaste size={18} /> Paste from clipboard
        </button>
      ) : null}
      {pasteFailed ? (
        <p className="text-xs text-muted-foreground">
          The browser didn't allow reading the clipboard. Long-press the box and
          paste.
        </p>
      ) : null}
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        rows={10}
        aria-label="Workout text"
        data-testid="import-text"
        placeholder={
          "Day #13\n\nIncline DB Press\n1. 5 x 45 lbs (warm-up)\n2. 8 x 25 lbs\n..."
        }
        className="w-full rounded-xl border border-border bg-background p-3 font-mono text-sm text-foreground"
      />
      <button
        type="button"
        disabled={!text.trim()}
        data-testid="import-read"
        onClick={() => onImport(text)}
        className="h-14 w-full rounded-2xl bg-primary text-lg font-semibold text-primary-foreground disabled:opacity-50"
      >
        Read workout
      </button>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <button
          type="button"
          className="text-primary"
          onClick={() => onCopy(PLANNER_INSTRUCTION, "Format instructions")}
        >
          Copy format instructions for your planning chat
        </button>
        <button type="button" className="text-primary" onClick={onEmpty}>
          Start without a plan
        </button>
      </div>
    </section>
  );
}
