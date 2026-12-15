import { useState } from "react";
import { FileDown, ExternalLink, MessageCircle } from "lucide-react";
import { chatAddress, type Packet } from "@/lib/study/inbox";
import { outline, solid, field } from "./StudyPlanEditor";

type Props = {
  course: string;
  courseId: string;
  packets: Packet[];
  folder: FileSystemDirectoryHandle | null;
};

function Handoff({
  course,
  courseId,
  packet,
  folder,
}: Omit<Props, "packets"> & { packet?: Packet }) {
  const key = "lifeee.chat.v1." + courseId + "." + (packet?.id ?? "course");
  const [saved, setSaved] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "{}");
      return {
        url: chatAddress(data.url) ?? "",
        digest: String(data.digest ?? ""),
      };
    } catch {
      return { url: "", digest: "" };
    }
  });
  const [value, setValue] = useState(saved.url);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  function save(remove = false) {
    const url = remove ? "" : chatAddress(value);
    if (url === null) {
      setStatus(
        "Use the private chatgpt.com conversation address from the browser bar."
      );
      return;
    }
    const next = { url, digest: packet?.digest ?? "" };
    try {
      if (remove) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
      setSaved(next);
      setValue(url);
      setEditing(false);
      setStatus("");
    } catch {
      setStatus("Browser storage is unavailable.");
    }
  }
  async function download() {
    if (!folder || !packet) return;
    setBusy(true);
    setStatus("");
    try {
      const file = await (
        await folder.getFileHandle(packet.digest + ".pdf")
      ).getFile();
      if (file.size > 300 * 1024 * 1024) throw Error();
      const bytes = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const hex = Array.from(new Uint8Array(digest), b =>
        b.toString(16).padStart(2, "0")
      ).join("");
      if (
        hex !== packet.digest ||
        new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
      )
        throw Error();
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/pdf" })
      );
      const a = document.createElement("a");
      a.download = packet.file;
      a.href = url;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setStatus("Attach the downloaded PDF in your study chat.");
    } catch {
      setStatus(
        "Could not verify this copy. Use the original PDF in School or refresh the inbox."
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card-surface p-4 space-y-2" aria-label="Study chat">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <MessageCircle size={15} />
        Study in ChatGPT
        {packet && (
          <span className="rounded-full bg-muted px-2 py-1">
            {packet.state === "saved"
              ? "Saved PDF · Coverage unchecked"
              : packet.state === "partial"
                ? "Partial coverage"
                : "Ready"}
          </span>
        )}
      </div>
      {packet && (
        <h3 className="text-sm font-semibold break-words">{packet.title}</h3>
      )}
      {saved.url ? (
        <p className="text-xs text-muted-foreground">
          {saved.digest !== packet?.digest && packet
            ? "This packet changed. Attach the latest PDF before continuing."
            : "Resume the conversation you saved in this browser."}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Attach your {course} PDF in ChatGPT. Save the conversation link here
          to pick up where you left off.
        </p>
      )}
      {packet && !folder && (
        <p className="text-xs break-all text-muted-foreground">
          School/{packet.location}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {packet && folder && (
          <button
            disabled={busy}
            className={outline}
            onClick={() => void download()}
            type="button"
          >
            <FileDown size={15} />
            {busy ? "Checking PDF…" : "Get packet PDF"}
          </button>
        )}
        <a
          className={solid}
          target="_blank"
          rel="noreferrer noopener"
          href={saved.url || "https://chatgpt.com/"}
        >
          {saved.url ? "Resume study chat" : "Open ChatGPT"}
          <ExternalLink size={14} />
        </a>
        {!editing && (
          <button
            className={outline}
            type="button"
            onClick={() => {
              setStatus("");
              setEditing(true);
            }}
          >
            {saved.url ? "Edit chat link" : "Save chat link"}
          </button>
        )}
      </div>
      {editing && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={e => {
            e.preventDefault();
            save();
          }}
        >
          <input
            type="url"
            aria-label="Private ChatGPT conversation URL"
            placeholder="https://chatgpt.com/c/…"
            className={field + " !w-auto flex-1 basis-52"}
            maxLength={1000}
            value={value}
            onChange={e => setValue(e.target.value)}
          />
          <button type="submit" className={solid}>
            Save link
          </button>
          <button
            type="button"
            className={outline}
            onClick={() => {
              setEditing(false);
              setValue(saved.url);
              setStatus("");
            }}
          >
            Cancel
          </button>
          {saved.url && (
            <button
              className={outline}
              type="button"
              onClick={() => save(true)}
            >
              Forget link
            </button>
          )}
        </form>
      )}
      {status && (
        <p role="status" className="text-xs">
          {status}
        </p>
      )}
    </section>
  );
}

export default function PacketChat({ packets, ...rest }: Props) {
  const [choice, choose] = useState("");
  const packet = packets.find(p => p.id === choice) ?? packets[0];
  return (
    <>
      {packets.length > 1 && (
        <select
          className={field}
          aria-label="Study packet"
          value={packet?.id}
          onChange={e => choose(e.target.value)}
        >
          {packets.map(p => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      )}
      <Handoff key={packet?.id ?? "course"} {...rest} packet={packet} />
    </>
  );
}
