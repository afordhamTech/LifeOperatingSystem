// Academics: get to the real course files quickly, keep a sentence about
// where studying stopped, and carry that into a study chat. Courses come
// from the course folder itself and from the notes; there is nothing to set
// up, classify or plan here. ChanceTheory sits alongside, kept apart from
// coursework.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { copyText, knownThreads, savedLabel } from "@/components/checkpoints/helpers";
import { ResumeButtons, StorageLine, ThreadPicker } from "@/components/checkpoints/shared";
import { CourseMaterials } from "@/components/school/CourseMaterials";
import { courseFileNames, folderHint } from "@/components/school/materials";
import { FolderStatus } from "@/components/school/FolderStatus";
import { useCheckpoints } from "@/hooks/useCheckpoints";
import { useSchoolFileOpener, useSchoolFolder } from "@/hooks/useSchoolFolder";
import {
  CHANCE_THEORY_THREAD,
  chanceTheoryNotes,
  courseResumeMessage,
  courseThreads,
  formatMinutes,
  isChanceTheoryThread,
  mentionedMinutes,
  notesForCourse,
} from "@/lib/academics/notes";
import { describeAge, resumeMessage } from "@/lib/checkpoints/format";
import { latestPerThread } from "@/lib/checkpoints/merge";
import type { CheckpointStore } from "@/lib/checkpoints/store";
import { guessThread } from "@/lib/checkpoints/thread";
import { GENERAL_THREAD, type StoredCheckpoint } from "@/lib/checkpoints/types";
import type { Course } from "@/lib/school/catalog";
import type { SchoolSnapshot, SchoolStore } from "@/lib/school/store";

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function NoteBody({ note }: { note: StoredCheckpoint }) {
  const minutes = mentionedMinutes(note.body);
  return (
    <>
      <p className="whitespace-pre-wrap break-words text-sm text-foreground">{note.body}</p>
      {minutes !== null ? <p className="mt-1 text-xs text-muted-foreground">{formatMinutes(minutes)} mentioned</p> : null}
    </>
  );
}

function Composer({
  store,
  threads,
  fixedThread,
  fallbackThread,
  placeholder,
  label,
}: {
  store: CheckpointStore;
  threads: string[];
  fixedThread?: string;
  fallbackThread?: string | null;
  placeholder: string;
  label: string;
}) {
  const [body, setBody] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const guessed = useMemo(() => guessThread(body, threads), [body, threads]);
  const thread =
    fixedThread ?? chosen ?? (guessed === GENERAL_THREAD && fallbackThread ? fallbackThread : guessed);

  function save() {
    const result = store.save({ body, thread, source: "app" });
    if (result.status === "saved") {
      setBody("");
      setChosen(null);
      toast(`Saved under ${result.item.thread}`, {
        action: { label: "Undo", onClick: () => store.remove(result.item.id) },
      });
    } else if (result.status === "duplicate") {
      toast("That note is already saved.");
    } else {
      toast.error(result.reason);
    }
  }

  return (
    <div className="space-y-2">
      <textarea
        aria-label={label}
        className="input-dark min-h-[4.5rem] w-full resize-y"
        placeholder={placeholder}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && body.trim()) save();
        }}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {fixedThread ? null : (
          <>
            <span className="text-muted-foreground">Saving under</span>
            <ThreadPicker label="Course for this note" value={thread} options={threads} onChange={setChosen} />
          </>
        )}
        <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={!body.trim()} onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}

type CourseRow = { code: string; course: Course | null; notes: StoredCheckpoint[] };

function CourseList({
  rows,
  selected,
  now,
  onSelect,
}: {
  rows: CourseRow[];
  selected: string | null;
  now: Date;
  onSelect: (code: string) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => {
        const latest = row.notes[0];
        const minutes = latest ? mentionedMinutes(latest.body) : null;
        const active = selected?.toLowerCase() === row.code.toLowerCase();
        return (
          <li key={row.code}>
            <button
              type="button"
              className={`flex w-full flex-wrap items-baseline justify-between gap-x-3 py-2 text-left ${active ? "text-primary" : "text-foreground"}`}
              aria-current={active ? "true" : undefined}
              onClick={() => onSelect(row.code)}
            >
              <span className="text-sm font-medium">{row.code}</span>
              <span className="text-xs text-muted-foreground">
                {latest ? `last note ${describeAge(new Date(latest.saved_at), now)}` : "no notes yet"}
                {minutes !== null ? ` · ${formatMinutes(minutes)} mentioned` : ""}
                {row.course ? "" : " · no folder"}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function CoursePanel({
  row,
  snapshot,
  folder,
  store,
  now,
  onClose,
}: {
  row: CourseRow;
  snapshot: SchoolSnapshot;
  folder: SchoolStore;
  store: CheckpointStore;
  now: Date;
  onClose: () => void;
}) {
  const [showEarlier, setShowEarlier] = useState(false);
  const [latest, ...earlier] = row.notes;
  const files = row.course ? courseFileNames(row.course, snapshot) : [];
  const message = courseResumeMessage(row.code, row.notes, files, savedLabel);
  return (
    <section className="card-surface space-y-4 p-4" aria-label={row.code}>
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-foreground">{row.code}</h2>
        <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={onClose}>
          Close
        </button>
      </header>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Where you left off{latest ? ` · ${describeAge(new Date(latest.saved_at), now)}` : ""}
        </h3>
        <div className="mt-1">{latest ? <NoteBody note={latest} /> : <p className="text-sm text-muted-foreground">No note yet.</p>}</div>
        <ResumeButtons message={message} what="note" />
        {earlier.length > 0 ? (
          <div className="mt-2">
            <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowEarlier((v) => !v)}>
              {showEarlier ? "Hide earlier notes" : `Earlier notes (${earlier.length})`}
            </button>
            {showEarlier ? (
              <ol className="mt-2 space-y-3 border-t border-border pt-3">
                {earlier.map((note) => (
                  <li key={note.id}>
                    <p className="text-xs text-muted-foreground">{savedLabel(note.saved_at)}</p>
                    <div className="mt-1">
                      <NoteBody note={note} />
                    </div>
                    <div className="mt-1 flex gap-3 text-xs">
                      <button type="button" className="font-medium text-primary" onClick={() => copyText(resumeMessage(note, savedLabel(note.saved_at)))}>
                        Copy
                      </button>
                      <button
                        type="button"
                        className="font-medium status-red"
                        onClick={() => {
                          const removed = store.remove(note.id);
                          if (removed) toast("Note deleted", { action: { label: "Undo", onClick: () => store.restore(removed) } });
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : null}
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Files</h3>
        <div className="mt-2">
          {snapshot.status !== "ready" ? (
            <p className="text-sm text-muted-foreground">{folderHint(snapshot)}</p>
          ) : row.course ? (
            <CourseMaterials course={row.course} snapshot={snapshot} folder={folder} />
          ) : (
            <p className="text-sm text-muted-foreground">
              There's no {row.code} folder in “{snapshot.folderName}”. Notes for it still collect here.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function ChanceTheorySection({
  items,
  store,
  threads,
  now,
}: {
  items: StoredCheckpoint[];
  store: CheckpointStore;
  threads: string[];
  now: Date;
}) {
  const [showEarlier, setShowEarlier] = useState(false);
  const notes = chanceTheoryNotes(items);
  const latest = latestPerThread(notes);
  const earlier = notes.filter((note) => !latest.some((item) => item.id === note.id));
  return (
    <section className="card-surface space-y-3 p-4" aria-label="ChanceTheory">
      <header>
        <h2 className="text-lg font-semibold text-foreground">ChanceTheory</h2>
        <p className="text-xs text-muted-foreground">
          Where each investigation stopped and what is still open. The thinking itself happens in your ChanceTheory chat.
        </p>
      </header>
      {latest.length === 0 ? (
        <p className="text-sm text-muted-foreground">No ChanceTheory notes yet.</p>
      ) : (
        latest.map((note) => (
          <article key={note.id} aria-label={`${note.thread} note`}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {note.thread === CHANCE_THEORY_THREAD ? "Where you left off" : note.thread} · {describeAge(new Date(note.saved_at), now)}
            </h3>
            <div className="mt-1">
              <NoteBody note={note} />
            </div>
            <ResumeButtons message={resumeMessage(note, savedLabel(note.saved_at))} what="note" />
          </article>
        ))
      )}
      {earlier.length > 0 ? (
        <div>
          <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowEarlier((v) => !v)}>
            {showEarlier ? "Hide earlier notes" : `Earlier notes (${earlier.length})`}
          </button>
          {showEarlier ? (
            <ol className="mt-2 space-y-3 border-t border-border pt-3">
              {earlier.map((note) => (
                <li key={note.id}>
                  <p className="text-xs text-muted-foreground">{savedLabel(note.saved_at)}</p>
                  <div className="mt-1">
                    <NoteBody note={note} />
                  </div>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
      <Composer
        store={store}
        threads={threads}
        fixedThread={CHANCE_THEORY_THREAD}
        placeholder="Where did the investigation stop? What's still open, and what can you now do without help?"
        label="ChanceTheory note"
      />
    </section>
  );
}

export default function AcademicsPage() {
  const now = useMinuteClock();
  const { snapshot: files, folder } = useSchoolFolder();
  const { snapshot: notes, store, sessionLoading } = useCheckpoints();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const selected = search.get("course");

  // Links from before the redesign (plan steps, device mode) belong to Study tools.
  useEffect(() => {
    if (search.has("studyCourse") || search.has("device")) {
      navigate(`/academics/study-tools?${search.toString()}`, { replace: true });
    }
  }, [navigate, search]);
  const panel = useRef<HTMLDivElement>(null);
  const open = useSchoolFileOpener(files, folder);

  const catalog = files.catalog;
  const folderCodes = useMemo(() => catalog?.courses.map((course) => course.code) ?? [], [catalog]);
  const codes = useMemo(() => courseThreads(notes.items, folderCodes), [notes.items, folderCodes]);
  const threads = useMemo(() => {
    const list = [...codes, ...knownThreads(notes.items).filter((thread) => !codes.includes(thread))];
    if (!list.includes(CHANCE_THEORY_THREAD)) list.push(CHANCE_THEORY_THREAD);
    return list;
  }, [codes, notes.items]);

  const rows = useMemo(() => {
    const byCode = new Map(catalog?.courses.map((course) => [course.code.toLowerCase(), course]) ?? []);
    return codes
      .filter((code) => !isChanceTheoryThread(code))
      .map((code) => ({
        code,
        course: byCode.get(code.toLowerCase()) ?? null,
        notes: notesForCourse(notes.items, { code }, codes),
      }));
  }, [catalog, codes, notes.items]);
  const current = rows.filter((row) => !row.course?.archived);
  const archived = rows.filter((row) => row.course?.archived);
  // A course picked earlier stays open even when its folder can't be read
  // right now, so the page says why instead of the course vanishing.
  const selectedRow: CourseRow | null = selected
    ? (rows.find((row) => row.code.toLowerCase() === selected.toLowerCase()) ?? {
        code: selected,
        course: null,
        notes: notesForCourse(notes.items, { code: selected }, codes),
      })
    : null;

  function select(code: string | null) {
    setSearch(code ? { course: code } : {}, { replace: false });
    if (code) window.setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  const pages = catalog?.pages ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-foreground">Academics</h1>
        <FolderStatus snapshot={files} folder={folder} now={now} />
      </header>

      <section className="card-surface space-y-2 p-4" aria-label="Study note">
        <Composer
          store={store}
          threads={threads}
          fallbackThread={selectedRow?.code ?? null}
          placeholder="What did you study, or where did you leave off? One sentence is enough."
          label="Study note"
        />
        <StorageLine snapshot={notes} sessionLoading={sessionLoading} noun="notes" />
      </section>

      <div ref={panel}>
        {selectedRow ? (
          <CoursePanel
            key={selectedRow.code}
            row={selectedRow}
            snapshot={files}
            folder={folder}
            store={store}
            now={now}
            onClose={() => select(null)}
          />
        ) : null}
      </div>

      <section aria-label="Courses">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Courses</h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {files.status === "ready"
              ? `No course folders found in “${files.folderName}”. Folders named like a course code (BIO 101) or holding a "packets" folder show up here.`
              : "Courses appear here from your course folder and from your notes."}
          </p>
        ) : (
          <CourseList rows={current} selected={selected} now={now} onSelect={select} />
        )}
        {archived.length > 0 ? (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm text-muted-foreground">Archived ({archived.length})</summary>
            <CourseList rows={archived} selected={selected} now={now} onSelect={select} />
          </details>
        ) : null}
      </section>

      {pages.length > 0 ? (
        <section aria-label="Pages">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pages in your folder</h2>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {pages.map((page) => (
              <li key={page.path}>
                <button type="button" className="text-sm text-primary underline-offset-2 hover:underline" onClick={() => void open(page.path)}>
                  {page.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ChanceTheorySection items={notes.items} store={store} threads={threads} now={now} />

      <p className="text-xs text-muted-foreground">
        The earlier study pipeline, plans and course inbox are under{" "}
        <Link to="/academics/study-tools" className="font-medium text-primary underline-offset-2 hover:underline">
          Study tools
        </Link>{" "}
        until you decide whether to keep them. Anything saved there is untouched.
      </p>
    </div>
  );
}
