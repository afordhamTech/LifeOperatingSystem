import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, RefreshCw } from "lucide-react";
import { readInbox, type Inbox } from "@/lib/study/inbox";
import { localPlans, changeLocalPlan } from "@/lib/study/plan-library";
import { outline, solid } from "./StudyPlanEditor";

type Folder = FileSystemDirectoryHandle & {
  queryPermission(): Promise<PermissionState>;
};
type Picker = Window & {
  showDirectoryPicker?: (opts: { mode: "read" }) => Promise<Folder>;
};
const filename = "life-os-sources.json";
const key = "course-inbox";
function stored(folder?: Folder | null) {
  return new Promise<Folder | undefined>((resolve, reject) => {
    const request = indexedDB.open("life-os-device", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("links");
    request.onerror = () => reject();
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(
        "links",
        folder === undefined ? "readonly" : "readwrite"
      );
      const table = tx.objectStore("links");
      const entry =
        folder === undefined
          ? table.get(key)
          : folder
            ? table.put(folder, key)
            : table.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve(folder === undefined ? entry.result : undefined);
      };
      tx.onabort = () => {
        db.close();
        reject();
      };
    };
  });
}

function seedPlans(inbox: Inbox) {
  const key = "lifeee.inbox-seeds.v1";
  const seen = new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]"));
  const plans = localPlans(localStorage);
  for (const { courseId, plan } of inbox.seeds) {
    const tag = courseId + ":" + plan.id;
    if (seen.has(tag)) continue;
    if (!plans.some(p => p.courseId === courseId && p.plan.id === plan.id)) {
      changeLocalPlan(localStorage, courseId, plan, null);
    }
    seen.add(tag);
    localStorage.setItem(key, JSON.stringify([...seen]));
  }
}

type Props = {
  value: Inbox | null;
  onChange: (
    data: Inbox | null,
    folder: FileSystemDirectoryHandle | null
  ) => void;
};
export default function CourseInbox({ value, onChange }: Props) {
  const [message, setMessage] = useState("");
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const folder = useRef<Folder | null>(null);
  const fingerprint = useRef("");
  const sequence = useRef(0);
  const picker = (window as Picker).showDirectoryPicker;
  const accept = useCallback(
    async (input: File, id: number, dir: FileSystemDirectoryHandle | null) => {
      if (input.size > 96 * 1024 * 1024) throw Error();
      const data = readInbox(JSON.parse(await input.text()));
      if (sequence.current !== id) return;
      fingerprint.current = input.lastModified + "-" + input.size;
      setMessage("");
      try {
        seedPlans(data);
      } catch {
        setMessage("Could not add saved schedules. Check browser storage.");
      }
      onChange(data, dir);
    },
    [onChange]
  );

  const refresh = useCallback(
    async (manual = false) => {
      const current = folder.current;
      if (!current) return;
      const id = sequence.current;
      try {
        if ((await current.queryPermission()) !== "granted") {
          if (id === sequence.current)
            setMessage("Link the folder again to restore read access.");
          return;
        }
        const input = await (await current.getFileHandle(filename)).getFile();
        if (id !== sequence.current) return;
        if (
          manual ||
          fingerprint.current !== input.lastModified + "-" + input.size
        )
          await accept(input, id, current);
      } catch {
        if (id === sequence.current)
          setMessage(
            "Could not refresh your inbox. Check the folder or link it again."
          );
      }
    },
    [accept]
  );
  const invalidate = useCallback(() => {
    sequence.current += 1;
  }, []);
  useEffect(() => {
    const id = ++sequence.current;
    if (picker)
      void stored()
        .then(handle => {
          if (!handle || id !== sequence.current) return;
          folder.current = handle;
          setLinked(true);
          void refresh();
        })
        .catch(() => {
          /* Session-only use still works without IndexedDB. */
        });
    const check = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(check, 120000);
    window.addEventListener("focus", check);
    return () => {
      invalidate();
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [picker, refresh, invalidate]);

  async function choose(input?: File) {
    const id = ++sequence.current;
    setBusy(true);
    try {
      const dir = input
        ? null
        : await (window as Picker).showDirectoryPicker!({ mode: "read" });
      if (dir && dir.name !== "Life OS Course Inbox") {
        setMessage(
          "Choose the dedicated Life OS Course Inbox folder in your home directory."
        );
        return;
      }
      const source =
        input ?? (await (await dir!.getFileHandle(filename)).getFile());
      await accept(source, id, dir);
      if (id !== sequence.current) return;
      folder.current = dir;
      setLinked(!!dir);
      try {
        await stored(dir);
      } catch {
        setMessage("Browser storage unavailable. Link again next visit.");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setMessage(
          "Choose the Life OS Course Inbox folder or its life-os-sources.json file."
        );
    } finally {
      setBusy(false);
    }
  }
  async function unlink() {
    ++sequence.current;
    folder.current = null;
    fingerprint.current = "";
    setLinked(false);
    onChange(null, null);
    setMessage("");
    try {
      await stored(null);
    } catch {
      setMessage(
        "Remove this site's folder permission in browser settings to finish unlinking."
      );
    }
  }
  return (
    <section className="card-surface p-4" aria-label="Course inbox">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold text-sm">Course inbox</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {value
              ? [
                  value.packets.length +
                    (value.packets.length === 1
                      ? " study packet"
                      : " study packets"),
                  value.saved +
                    " saved " +
                    (value.saved === 1 ? "folder" : "folders"),
                  value.lectures +
                    (value.lectures === 1 ? " lecture" : " lectures"),
                  value.sources.length -
                    value.lectures +
                    " Canvas " +
                    (value.sources.length - value.lectures === 1
                      ? "item"
                      : "items"),
                ].join(" · ")
              : "Link the Life OS Course Inbox folder on your Mac. Its contents stay on this device."}
          </p>
          {value && (
            <p className="mt-1 text-xs text-muted-foreground">
              {linked ? "Linked folder" : "One-time file"} · Snapshot from{" "}
              {new Date(value.checkedAt).toLocaleString()}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {picker && (
            <button
              className={linked ? outline : solid}
              type="button"
              disabled={busy}
              onClick={() => void choose()}
            >
              <FolderOpen size={14} />
              {linked ? "Relink folder" : "Link course inbox"}
            </button>
          )}
          {linked ? (
            <button
              className={outline}
              type="button"
              onClick={() => void refresh(true)}
            >
              <RefreshCw size={14} />
              Read latest
            </button>
          ) : (
            <button
              type="button"
              className={outline}
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              Open snapshot
            </button>
          )}
          <input
            aria-label="Open course snapshot"
            ref={file}
            type="file"
            hidden
            accept=".json"
            onChange={e => {
              const item = e.target.files?.[0];
              e.target.value = "";
              if (item) void choose(item);
            }}
          />
          {(value || linked) && (
            <button
              className={outline}
              type="button"
              onClick={() => void unlink()}
            >
              Unlink
            </button>
          )}
        </div>
      </div>
      {message && (
        <p role="status" className="mt-2 text-sm text-amber-800">
          {message}
        </p>
      )}
      {!!value?.problems.length && (
        <details
          className="mt-2 text-xs text-amber-900"
          open={value.problems.length <= 3}
        >
          <summary className="cursor-pointer font-semibold">
            Check saved materials ({value.problems.length})
          </summary>
          <ul className="mt-1 list-disc pl-4">
            {value.problems.map(p => (
              <li className="break-words" key={p}>
                {p}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          How updates and privacy work
        </summary>
        <p className="mt-2 max-w-2xl leading-relaxed">
          Create a packet in Codex, then attach its PDF in your own ChatGPT
          conversation. In Chrome, link only the Life OS Course Inbox folder.
          When you return, this page checks for newly indexed packets. You can
          also open life-os-sources.json once and use the original PDF from
          School. To reindex saved exports or packets, open Refresh Life OS in
          School/Planning. Nothing is sent to ChatGPT automatically. Unlinking
          keeps your schedules and saved chat links.
        </p>
      </details>
    </section>
  );
}
