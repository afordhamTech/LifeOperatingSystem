// One line that says where the course files are and whether this browser
// can open them, with the one button that moves it forward. It never shows
// a folder it hasn't actually read.
import { useRef } from "react";
import { toast } from "sonner";
import { describeAge } from "@/lib/checkpoints/format";
import type { SchoolSnapshot, SchoolStore } from "@/lib/school/store";

function plural(count: number, word: string): string {
  return `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;
}

export function FolderStatus({
  snapshot,
  folder,
  now,
  compact = false,
}: {
  snapshot: SchoolSnapshot;
  folder: SchoolStore;
  now: Date;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const name = snapshot.folderName ? `“${snapshot.folderName}”` : "your folder";

  const chooseButton = (label: string) =>
    snapshot.canRemember ? (
      <button
        type="button"
        className="btn-primary px-3 py-1.5 text-xs"
        onClick={() => {
          void folder.connect().then((ok) => {
            if (ok) toast.success("Folder connected");
          });
        }}
      >
        {label}
      </button>
    ) : snapshot.canChooseForVisit ? (
      <>
        <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => input.current?.click()}>
          {label}
        </button>
        <input
          ref={input}
          type="file"
          className="hidden"
          aria-label="Course folder"
          multiple
          {...{ webkitdirectory: "", directory: "" }}
          onChange={(event) => {
            const files = event.target.files;
            if (files) void folder.chooseForVisit(files);
            event.target.value = "";
          }}
        />
      </>
    ) : null;

  let line: React.ReactNode;
  let actions: React.ReactNode = null;
  switch (snapshot.status) {
    case "starting":
      line = "Looking for your course folder…";
      break;
    case "unsupported":
      line =
        "This browser can't open folders on a computer. Your course files stay on the computer that has them: open Life OS in Chrome or Edge there to open them from here.";
      break;
    case "none":
      line = snapshot.canRemember
        ? "Life OS opens your course files where they are. Choose the folder that holds them once and this browser remembers it. Nothing is uploaded."
        : "This browser can open your course folder for this visit only (Chrome and Edge remember it). Nothing is uploaded.";
      actions = chooseButton(snapshot.canRemember ? "Choose folder" : "Open folder");
      break;
    case "needs-permission":
      line = `Life OS remembers ${name}. The browser asks before Life OS reads it again; pick “Allow on every visit” to skip this next time.`;
      actions = (
        <>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-xs"
            onClick={() => {
              void folder.allow();
            }}
          >
            Allow
          </button>
          {chooseButton("Choose another folder")}
        </>
      );
      break;
    case "reading":
      line = `Reading ${name}…`;
      break;
    case "ready": {
      const counts = snapshot.catalog
        ? `${plural(snapshot.catalog.fileCount, "file")}${snapshot.truncated ? " (stopped listing at the limit)" : ""}`
        : "";
      const when = snapshot.readAt ? `read ${describeAge(new Date(snapshot.readAt), now)}` : "";
      line = `${name}: ${[counts, when].filter(Boolean).join(", ")}.${snapshot.sourceKind === "this-visit" ? " Open for this visit only." : ""}`;
      actions = compact ? null : (
        <>
          <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => void folder.refresh()}>
            Read again
          </button>
          <button
            type="button"
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => {
              void folder.disconnect().then(() => toast("Life OS forgot the folder. Your files weren't touched."));
            }}
          >
            Forget folder
          </button>
        </>
      );
      break;
    }
    case "missing":
      line = snapshot.message ?? `Life OS can't find ${name}.`;
      actions = chooseButton("Choose it again");
      break;
    case "error":
      line = `Couldn't read ${name}: ${snapshot.message ?? "unknown error"}`;
      actions = (
        <>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void folder.refresh()}>
            Try again
          </button>
          {chooseButton("Choose folder")}
        </>
      );
      break;
  }

  const tone = snapshot.status === "missing" || snapshot.status === "error" ? "status-red" : "text-muted-foreground";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" role="status" aria-label="Course folder">
      <p className={`text-sm ${tone}`}>{line}</p>
      {snapshot.message && snapshot.status !== "missing" && snapshot.status !== "error" ? (
        <p className="w-full text-xs status-yellow">{snapshot.message}</p>
      ) : null}
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}
