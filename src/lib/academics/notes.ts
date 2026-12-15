// Study notes are checkpoints: one or two sentences in the owner's own words
// ("Studied BIO 101 for 45 minutes. Still need entropy."), kept as written.
// Nothing here turns a note into a score, a task or a deadline. The only
// things read out of the text are which course it is about (the checkpoint
// thread) and a length of time when the note states one.
import { resumeMessage } from "@/lib/checkpoints/format";
import { sortCheckpoints } from "@/lib/checkpoints/merge";
import type { StoredCheckpoint } from "@/lib/checkpoints/types";
import type { Course } from "@/lib/school/catalog";

export const CHANCE_THEORY_THREAD = "ChanceTheory";

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

const WORD_AMOUNTS = Object.keys(NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const AMOUNT = String.raw`(${WORD_AMOUNTS}|\d+(?:\.\d+)?)`;
const UNIT_TOKEN = new RegExp(
  String.raw`\b${AMOUNT}(\s*-?\s*)(hours|hour|hrs|hr|h|minutes|minute|mins|min|m)\b`,
  "gi",
);

function amount(value: string): number {
  const lower = value.toLowerCase();
  return NUMBER_WORDS[lower] ?? Number(lower);
}

/**
 * Minutes the note itself states ("45 minutes", "1.5 hours", "1h 30m",
 * "an hour and a half", "half an hour"). Null when it states none: a note
 * without a time says nothing about how long the studying took. A bare
 * "h" or "m" only counts when it is written against the number ("2h",
 * "30m"), so "5 m/s" in a physics note isn't read as five minutes.
 */
export function mentionedMinutes(text: string): number | null {
  const lower = text.toLowerCase();
  const andAHalf = new RegExp(String.raw`\b${AMOUNT}\s*-?\s*(?:hours?|hrs?) and a half\b`).exec(lower);
  if (andAHalf) return Math.round((amount(andAHalf[1]) + 0.5) * 60);
  if (/\bhalf an? hour\b/.test(lower)) return 30;

  const tokens = [...lower.matchAll(UNIT_TOKEN)].filter(
    (match) => match[3].length > 1 || match[2] === "",
  );
  const first = tokens[0];
  if (!first) return null;
  const value = amount(first[1]);
  if (!Number.isFinite(value)) return null;
  if (first[3].startsWith("h")) {
    const end = (first.index ?? 0) + first[0].length;
    const next = tokens[1];
    const between = next ? lower.slice(end, next.index ?? end) : "";
    const minutes =
      next && next[3].startsWith("m") && /^[\s,]*(?:and\s*)?$/.test(between) ? amount(next[1]) : 0;
    return Math.round(value * 60 + minutes);
  }
  return Math.round(value);
}

/** 45 → "45 min", 90 → "1 h 30 min", 120 → "2 h". */
export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

export function isChanceTheoryThread(thread: string): boolean {
  return /^chance\s*theory\b/i.test(thread.trim());
}

/** Does a checkpoint thread belong to this course? ("ABC" counts for "ABC 101" when no other ABC course exists.) */
export function threadMatchesCourse(thread: string, course: Pick<Course, "code">, allCodes: readonly string[]): boolean {
  const name = thread.trim().toLowerCase();
  const code = course.code.toLowerCase();
  if (name === code) return true;
  const prefix = code.split(" ")[0];
  if (name !== prefix) return false;
  return allCodes.filter((other) => other.toLowerCase().split(" ")[0] === prefix).length === 1;
}

function live(items: readonly StoredCheckpoint[]): StoredCheckpoint[] {
  return sortCheckpoints(items.filter((item) => !item.deleted && !item.archived_at));
}

export function notesForCourse(
  items: readonly StoredCheckpoint[],
  course: Pick<Course, "code">,
  allCodes: readonly string[],
): StoredCheckpoint[] {
  return live(items).filter((item) => threadMatchesCourse(item.thread, course, allCodes));
}

export function chanceTheoryNotes(items: readonly StoredCheckpoint[]): StoredCheckpoint[] {
  return live(items).filter((item) => isChanceTheoryThread(item.thread));
}

/** Course codes from the folder plus any course the notes mention, folder first. */
export function courseThreads(items: readonly StoredCheckpoint[], folderCodes: readonly string[]): string[] {
  const known = new Map<string, string>();
  for (const code of folderCodes) known.set(code.toLowerCase(), code);
  for (const item of live(items)) {
    const thread = item.thread.trim();
    if (/^[A-Za-z]{2,5} \d{3}[A-Za-z]?$/.test(thread) && !known.has(thread.toLowerCase())) {
      known.set(thread.toLowerCase(), thread);
    }
  }
  return [...known.values()];
}

/**
 * The text that opens a study chat on a course: where the owner left off,
 * a couple of earlier notes, and the names of the files they have, so the
 * chat knows what can be attached. Notes are marked as notes, not facts.
 */
export function courseResumeMessage(
  courseCode: string,
  notes: readonly StoredCheckpoint[],
  fileNames: readonly string[],
  label: (iso: string) => string,
): string {
  const [latest, ...earlier] = notes;
  const lines: string[] = [];
  if (latest) {
    lines.push(resumeMessage({ thread: courseCode, body: latest.body }, label(latest.saved_at)));
  } else {
    lines.push(`I'm picking up ${courseCode}. I haven't saved a note about where I left off.`);
  }
  const shown = earlier.slice(0, 2);
  if (shown.length > 0) {
    lines.push("", "Earlier notes:");
    for (const note of shown) lines.push(`- ${label(note.saved_at)}: ${note.body.trim().replace(/\s+/g, " ")}`);
  }
  if (fileNames.length > 0) {
    const listed = fileNames.slice(0, 15);
    const more = fileNames.length - listed.length;
    lines.push(
      "",
      `Files I have for ${courseCode} (I can attach any of them): ${listed.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`,
    );
  }
  return lines.join("\n");
}
