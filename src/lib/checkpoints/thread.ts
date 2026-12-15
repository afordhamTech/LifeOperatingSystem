// Which line of work a checkpoint continues: a guess from the owner's own
// words, shown next to the Save button so one tap can change it. It never
// invents a course and falls back to "General" rather than guessing wildly.
import { GENERAL_THREAD, MAX_THREAD_LENGTH } from "./types";

const CHANCE_THEORY = /\bCT-(?:CP|EXP|OBS)-?\d+|\bchance\s*theory\b|\bdaily command\b/i;
const MCAT = /\bMCAT\b|\bCARS\b|\bAAMC\b|\bUWorld\b/i;
const CONNEX = /\bconn[ei]x\b|\bmuconnex\b/i;

// Uppercase course codes such as "PHY 141", "BIO171" or "HON-200". The
// number can't start with 0, which keeps "CP-006" out.
const COURSE_UPPER = /\b([A-Z]{2,4})[ -]?([1-9]\d{2}[A-Z]?)\b/;
// Lowercase is accepted only for common department prefixes, so "page 123"
// or "room 101" never become a course.
const COURSE_ANY_CASE =
  /\b(bio|chem|chm|phy|phys|int|hon|math|mat|psy|eng|soc|his|hist|phil|econ|stat|cs|csc|nur|bmb|ana)[ -]?([1-9]\d{2}[a-z]?)\b/i;
const NOT_COURSES = new Set(["CP", "CT", "EXP", "OBS", "FL", "AM", "PM", "UTC", "EST", "EDT", "GMT", "PR", "ID", "PAGE", "ROOM", "UNIT", "STEP", "PART", "WEEK", "DAY"]);

/** Tidy a thread name: trimmed, single spaces, course codes upper case. */
export function normalizeThread(name: string): string {
  const tidy = name.replace(/\s+/g, " ").trim().slice(0, MAX_THREAD_LENGTH).trim();
  if (!tidy) return GENERAL_THREAD;
  const course = tidy.match(/^([A-Za-z]{2,4})[ -]?([1-9]\d{2}[A-Za-z]?)$/);
  return course ? `${course[1].toUpperCase()} ${course[2].toUpperCase()}` : tidy;
}

/** The existing spelling when a name matches a known thread, ignoring case. */
export function matchKnownThread(name: string, known: readonly string[]): string {
  const tidy = normalizeThread(name);
  return known.find((thread) => thread.toLowerCase() === tidy.toLowerCase()) ?? tidy;
}

function findCourse(text: string): string | null {
  const upper = text.match(new RegExp(COURSE_UPPER, "g")) ?? [];
  for (const hit of upper) {
    const parts = hit.match(COURSE_UPPER);
    if (parts && !NOT_COURSES.has(parts[1])) return `${parts[1]} ${parts[2]}`;
  }
  const any = text.match(COURSE_ANY_CASE);
  return any ? `${any[1].toUpperCase()} ${any[2].toUpperCase()}` : null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Guess the thread for a checkpoint from its text and the threads in use. */
export function guessThread(body: string, known: readonly string[] = []): string {
  const text = body.trim();
  if (!text) return GENERAL_THREAD;
  const firstLine = text.split("\n", 1)[0];

  // An explicit label wins: "Thread: Connex" or "MCAT: did passage 3".
  const label = firstLine.match(/^\s*thread\s*:\s*(.+)$/i);
  if (label) return matchKnownThread(label[1], known);
  const prefix = firstLine.match(/^\s*([^:\n]{2,40}):/);
  if (prefix) {
    const named = known.find((thread) => thread.toLowerCase() === normalizeThread(prefix[1]).toLowerCase());
    if (named) return named;
  }

  if (CHANCE_THEORY.test(text)) return matchKnownThread("ChanceTheory", known);
  if (MCAT.test(text)) return matchKnownThread("MCAT", known);
  if (CONNEX.test(text)) return matchKnownThread("Connex", known);

  const course = findCourse(text);
  if (course) return matchKnownThread(course, known);

  // A known thread mentioned anywhere, longest name first ("BIO 171 lab"
  // before "BIO 171").
  const mentioned = [...known]
    .filter((thread) => thread !== GENERAL_THREAD)
    .sort((a, b) => b.length - a.length)
    .find((thread) => new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(thread)}($|[^A-Za-z0-9])`, "i").test(text));
  return mentioned ?? GENERAL_THREAD;
}
