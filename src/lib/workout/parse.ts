// Reads a workout pasted as text (an AI plan, or a log in the "1. 8 x 25 lbs"
// style) into exercises and planned sets. Deterministic, no AI.
//
// Rules it keeps:
// - Nothing is invented. A value the text doesn't state stays empty, and a
//   number with no unit keeps no unit.
// - Nothing is dropped. Lines it can't place become guidance on the exercise
//   (or on the workout), and every exercise keeps its original text.
// - When it isn't sure, it says so in `problems` instead of guessing.
import { part, type Part, type Unit } from "./types";

export type ParsedSet = {
  warmup: boolean;
  /** Null when the line looked like a set but couldn't be read. */
  parts: Part[] | null;
  source: string | null;
};

export type ParsedBlock = {
  name: string;
  sets: ParsedSet[];
  guidance: string[];
  source: string[];
  problems: string[];
};

export type ParsedWorkout = {
  title: string;
  guidance: string[];
  blocks: ParsedBlock[];
};

// ---------------------------------------------------------------------------
// Text clean-up

const NUM = String.raw`\d+(?:\.\d+)?`;
const RANGE = String.raw`${NUM}(?:\s*(?:-|to)\s*${NUM})?`;

/** Unicode and markdown noise out, spacing tidied. Words are left alone. */
export function cleanLine(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/[×✕✖]/g, "x")
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/(\d)\s*½/g, "$1.5")
    .replace(/½/g, "0.5")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*>\s*/, "")
    .replace(/^\s*(?:[-*•·▪◦‣]|\[[ xX]?\])\s+/, "")
    .replace(/^\s*(?:[-*•·▪◦‣])\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\*(.+)\*$/, "$1")
    .replace(/^_(.+)_$/, "$1");
}

function numberOf(text: string): number {
  return Number(text);
}

function unitOf(text: string): Unit | null {
  const t = text.toLowerCase();
  if (/^(lbs?|pounds?|#)$/.test(t)) return "lb";
  if (/^(kgs?|kilos?|kilograms?)$/.test(t)) return "kg";
  return null;
}

function secondsOf(value: number, unit: string): number | null {
  const u = unit.toLowerCase();
  if (/^(h|hrs?|hours?)$/.test(u)) return value * 3600;
  if (/^(mins?|minutes?)$/.test(u)) return value * 60;
  if (/^(s|secs?|seconds?)$/.test(u)) return value;
  if (u === "m") return value < 50 ? value * 60 : null; // "10 m" is minutes, "500 m" is metres
  return null;
}

// ---------------------------------------------------------------------------
// Tokens

type Tok =
  | { t: "N"; lo: number; hi: number | null; start: number; end: number }
  | {
      t: "W";
      lo: number;
      hi: number | null;
      unit: Unit;
      start: number;
      end: number;
    }
  | { t: "D"; lo: number; hi: number | null; start: number; end: number }
  | { t: "L"; raw: string; start: number; end: number }
  | { t: "X" | "A" | "F" | "S" | "R" | "B" | ","; start: number; end: number }
  | { t: "w"; raw: string; start: number; end: number };

const UNIT_RE =
  /^\s*(lbs?|pounds?|#|kgs?|kilos?|kilograms?|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|km|mi|miles?|meters?|metres?|yds?|yards?)(?![a-z])/i;

/** Words that carry no meaning of their own between numbers. */
const FILLER = new Set([
  "of",
  "in",
  "and",
  "then",
  "the",
  "a",
  "total",
  "working",
  "work",
  "straight",
  "each",
  "per",
  "approx",
  "approximately",
  "about",
  "around",
  "~",
  "-",
]);

function tokenize(text: string): Tok[] {
  const tokens: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const space = rest.match(/^[\s;:]+/);
    if (space) {
      i += space[0].length;
      continue;
    }
    const clock = rest.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/);
    if (clock) {
      const seconds =
        clock[3] != null
          ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
          : Number(clock[1]) * 60 + Number(clock[2]);
      tokens.push({
        t: "D",
        lo: seconds,
        hi: null,
        start: i,
        end: i + clock[0].length,
      });
      i += clock[0].length;
      continue;
    }
    const num = rest.match(
      new RegExp(`^(${NUM})(?:\\s*(?:-|to)\\s*(${NUM}))?`)
    );
    if (num) {
      let end = i + num[0].length;
      const lo = numberOf(num[1]);
      const hiRaw = num[2] != null ? numberOf(num[2]) : null;
      const hi = hiRaw != null && hiRaw !== lo ? hiRaw : null;
      const unitMatch = text.slice(end).match(UNIT_RE);
      if (unitMatch) {
        const unitText = unitMatch[1];
        end += unitMatch[0].length;
        const weightUnit = unitOf(unitText);
        if (weightUnit) {
          tokens.push({ t: "W", lo, hi, unit: weightUnit, start: i, end });
        } else {
          const lower = unitText.toLowerCase();
          const secs = secondsOf(lo, lower);
          if (secs != null) {
            const hiSecs = hi != null ? secondsOf(hi, lower) : null;
            tokens.push({ t: "D", lo: secs, hi: hiSecs, start: i, end });
          } else {
            tokens.push({
              t: "L",
              raw: text.slice(i, end).trim(),
              start: i,
              end,
            });
          }
        }
      } else {
        tokens.push({ t: "N", lo, hi, start: i, end });
      }
      i = end;
      continue;
    }
    const x = rest.match(/^(?:x|\*)(?![a-z])/i);
    if (x) {
      tokens.push({ t: "X", start: i, end: i + x[0].length });
      i += x[0].length;
      continue;
    }
    const at = rest.match(/^(?:@|at(?![a-z])|with(?![a-z])|using(?![a-z]))/i);
    if (at) {
      tokens.push({ t: "A", start: i, end: i + at[0].length });
      i += at[0].length;
      continue;
    }
    const forWord = rest.match(/^for(?![a-z])/i);
    if (forWord) {
      tokens.push({ t: "F", start: i, end: i + forWord[0].length });
      i += forWord[0].length;
      continue;
    }
    const sets = rest.match(/^(?:sets?|rounds?)(?![a-z])/i);
    if (sets) {
      tokens.push({ t: "S", start: i, end: i + sets[0].length });
      i += sets[0].length;
      continue;
    }
    const reps = rest.match(/^(?:reps?|repetitions?)(?![a-z])/i);
    if (reps) {
      tokens.push({ t: "R", start: i, end: i + reps[0].length });
      i += reps[0].length;
      continue;
    }
    const bw = rest.match(/^(?:bw|body\s*-?\s*weight)(?![a-z])/i);
    if (bw) {
      tokens.push({ t: "B", start: i, end: i + bw[0].length });
      i += bw[0].length;
      continue;
    }
    const sep = rest.match(/^[,/]/);
    if (sep) {
      tokens.push({ t: ",", start: i, end: i + 1 });
      i += 1;
      continue;
    }
    const word = rest.match(/^[^\s\d@,;:/]+/);
    if (word) {
      tokens.push({ t: "w", raw: word[0], start: i, end: i + word[0].length });
      i += word[0].length;
      continue;
    }
    i += 1;
  }
  // "1 hr 43 mins 25 seconds" is one duration.
  const merged: Tok[] = [];
  for (const tok of tokens) {
    const prev = merged[merged.length - 1];
    if (tok.t === "D" && prev?.t === "D" && prev.hi == null && tok.hi == null) {
      merged[merged.length - 1] = {
        ...prev,
        lo: prev.lo + tok.lo,
        end: tok.end,
      };
    } else {
      merged.push(tok);
    }
  }
  return merged;
}

function isFiller(tok: Tok): boolean {
  return (
    tok.t === "w" && FILLER.has(tok.raw.toLowerCase().replace(/[.!]+$/, ""))
  );
}

// ---------------------------------------------------------------------------
// Pieces pulled out before the numbers are read

type Extras = {
  tags: string[];
  addons: string[];
  rir: string | null;
  rpe: string | null;
  warmup: boolean;
  bodyweight: boolean;
  rest: string | null;
};

const TECHNIQUES: RegExp[] = [
  /\b1(?:\.5| 1\/2| and a half)\s*reps?\b/i,
  /\bone[- ]and[- ]a[- ]half(?:\s*reps?)?\b/i,
  /\bamrap\b/i,
  /\bas many (?:reps |rounds )?as possible\b/i,
  /\bto (?:technical |muscular )?failure\b/i,
  /\bmax(?:imum)? reps\b/i,
  /\bdrop[- ]?sets?\b/i,
  /\brest[- ]pause\b/i,
  /\bmyo[- ]?reps?\b/i,
  /\b(?:lengthened )?partials?\b/i,
  /\bcluster(?: sets?)?\b/i,
  /\bslow (?:eccentrics?|negatives?)\b/i,
  /\b\d+\s*(?:s|sec|secs|seconds?)?\s*(?:eccentric|negative|lowering|pause|hold|squeeze)\b/i,
  /\bpaused?(?: reps?)?\b/i,
  /\b\d+\s*up,?\s*\d+\s*down\b/i,
  /\btempo\s*:?\s*[\dxX](?:\s*[-/:]?\s*[\dxX]){2,3}\b/i,
  /\b[\dxX]-[\dxX]-[\dxX](?:-[\dxX])?\s*tempo\b/i,
  /\b(?:each|per)\s+(?:side|arm|leg|hand|dumbbell|db)\b/i,
  /\/\s*(?:side|arm|leg|hand)\b/i,
  /\b(?:single|one)[- ](?:arm|leg)\b/i,
  /\b(?:weight\s+)?tbd\b/i,
  /\bmachine weight unknown\b/i,
];

const RIR_AFTER = new RegExp(
  String.raw`(?:\+\s*)?(?:@\s*)?\b(${RANGE})\s*\+?\s*rir\b`,
  "i"
);
const RIR_BEFORE = new RegExp(
  String.raw`(?:\+\s*)?(?:@\s*)?\brir\s*[:=@]?\s*(${RANGE})`,
  "i"
);
const RPE_AFTER = new RegExp(String.raw`(?:@\s*)?\b(${RANGE})\s*rpe\b`, "i");
const RPE_BEFORE = new RegExp(
  String.raw`(?:@\s*)?\brpe\s*[:=@]?\s*(${RANGE})`,
  "i"
);
const REST_RE = new RegExp(
  String.raw`\brest(?:ing)?\s*(?:for\s*)?[:=]?\s*(${RANGE}\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?)\b)(?:\s*between\s+(?:sets|rounds))?`,
  "i"
);
const REST_AFTER = new RegExp(
  String.raw`(${RANGE}\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?))\s*rest\b(?:\s*between\s+(?:sets|rounds))?`,
  "i"
);
const WARMUP_RE = /\b(?:warm[- ]?ups?|wu)(?:\s+sets?)?\b/i;

function compactRange(text: string): string {
  return text.replace(/\s*(?:-|to)\s*/i, "-").trim();
}

function classifyInner(inner: string, extras: Extras): void {
  const text = inner.trim();
  if (!text) return;
  if (/^(?:warm[- ]?ups?|wu)(?:\s+sets?)?$/i.test(text)) {
    extras.warmup = true;
    return;
  }
  if (/^(?:bw|body\s*-?\s*weight(?: only)?)$/i.test(text)) {
    extras.bodyweight = true;
    return;
  }
  const rirOnly = text.match(
    new RegExp(`^(?:${RIR_AFTER.source}|${RIR_BEFORE.source})$`, "i")
  );
  if (rirOnly) {
    extras.rir = compactRange(rirOnly[1] ?? rirOnly[2]);
    return;
  }
  const rpeOnly = text.match(
    new RegExp(`^(?:${RPE_AFTER.source}|${RPE_BEFORE.source})$`, "i")
  );
  if (rpeOnly) {
    extras.rpe = compactRange(rpeOnly[1] ?? rpeOnly[2]);
    return;
  }
  const rest = text.match(
    new RegExp(`^(?:${REST_RE.source}|${REST_AFTER.source})$`, "i")
  );
  if (rest) {
    extras.rest = `Rest ${(rest[1] ?? rest[2]).trim()}`;
    return;
  }
  extras.tags.push(text);
}

/**
 * Pulls tags, RIR, RPE, rest and the warm-up marker out of `text` and returns
 * what's left for the numbers.
 */
function takeExtras(text: string, extras: Extras): string {
  let s = text.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
    classifyInner(inner, extras);
    return " ";
  });
  s = s.replace(/\[([^[\]]*)\]/g, (_m, inner: string) => {
    classifyInner(inner, extras);
    return " ";
  });
  for (const re of [RIR_AFTER, RIR_BEFORE]) {
    const m = s.match(re);
    if (m && extras.rir == null) {
      extras.rir = compactRange(m[1]);
      s = s.replace(m[0], " ");
    }
  }
  for (const re of [RPE_AFTER, RPE_BEFORE]) {
    const m = s.match(re);
    if (m && extras.rpe == null) {
      extras.rpe = compactRange(m[1]);
      s = s.replace(m[0], " ");
    }
  }
  for (const re of [REST_RE, REST_AFTER]) {
    const m = s.match(re);
    if (m) {
      extras.rest = `Rest ${m[1].trim()}`;
      s = s.replace(m[0], " ");
    }
  }
  for (const re of TECHNIQUES) {
    const m = s.match(re);
    if (m) {
      extras.tags.push(m[0].trim());
      s = s.replace(m[0], " ");
    }
  }
  const wu = s.match(WARMUP_RE);
  if (wu) {
    extras.warmup = true;
    s = s.replace(wu[0], " ");
  }
  return s.replace(/\s+/g, " ").trim();
}

function emptyExtras(): Extras {
  return {
    tags: [],
    addons: [],
    rir: null,
    rpe: null,
    warmup: false,
    bodyweight: false,
    rest: null,
  };
}

// ---------------------------------------------------------------------------
// Reading the numbers

type Reading = {
  /** Number of sets, when the text states it (prescriptions only). */
  sets: number | null;
  /** Different reps per set: "12, 10, 8". */
  repsList: number[] | null;
  part: Part;
  /** Words after the numbers, verbatim. */
  trailing: string;
  /** Text before the numbers when they don't come first (an exercise name). */
  leading: string;
};

type Mode = "set" | "plan";

function signature(tokens: Tok[]): string {
  return tokens.map(tok => tok.t).join("");
}

/**
 * The run of number-ish tokens at the start, as a signature, and where the
 * words after it begin.
 */
function leadingRun(tokens: Tok[]): { run: Tok[]; restIndex: number } {
  const run: Tok[] = [];
  let i = 0;
  for (; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.t === "w") {
      if (isFiller(tok)) continue;
      break;
    }
    run.push(tok);
  }
  return { run, restIndex: i };
}

type Match = {
  sets?: Tok;
  reps?: Tok;
  weight?: Tok;
  duration?: Tok;
  distance?: Tok;
  bodyweight?: boolean;
  repsList?: Tok[];
  used: number;
};

function matchSet(run: Tok[]): Match | null {
  const sig = signature(run);
  const at = (i: number) => run[i];
  let m: RegExpMatchArray | null;
  // 25 lbs x 8 / 25 lbs for 8 reps
  if ((m = sig.match(/^W[XF]NR?/)))
    return { weight: at(0), reps: at(2), used: m[0].length };
  // 8 x 25 lbs, 8 reps @ 25, 8 x 25
  if ((m = sig.match(/^NR?[XA](W|N)/))) {
    const repsTok = at(0);
    const weightTok = at(m[0].length - 1);
    return { reps: repsTok, weight: weightTok, used: m[0].length };
  }
  if ((m = sig.match(/^NR?[XA]?B/)))
    return { reps: at(0), bodyweight: true, used: m[0].length };
  if ((m = sig.match(/^BA?W/)))
    return { bodyweight: true, weight: at(m[0].length - 1), used: m[0].length };
  if ((m = sig.match(/^WNR?/)))
    return { weight: at(0), reps: at(1), used: m[0].length };
  if ((m = sig.match(/^(D)(L)?/)))
    return {
      duration: at(0),
      distance: m[2] ? at(1) : undefined,
      used: m[0].length,
    };
  if ((m = sig.match(/^L(D)?/)))
    return {
      distance: at(0),
      duration: m[1] ? at(1) : undefined,
      used: m[0].length,
    };
  if ((m = sig.match(/^NR?/))) return { reps: at(0), used: m[0].length };
  if ((m = sig.match(/^W/))) return { weight: at(0), used: 1 };
  if ((m = sig.match(/^B/))) return { bodyweight: true, used: 1 };
  return null;
}

function matchPlan(run: Tok[], hasTechnique: boolean): Match | null {
  const sig = signature(run);
  const at = (i: number) => run[i];
  let m: RegExpMatchArray | null;
  // 3 x 12 x 175 lbs
  if ((m = sig.match(/^NS?XNR?X(W|N)/))) {
    const offset = sig.startsWith("NS") ? 1 : 0;
    return {
      sets: at(0),
      reps: at(2 + offset),
      weight: at(m[0].length - 1),
      used: m[0].length,
    };
  }
  // 4 x 8-10 @ 25 lb, 3x12 175 lbs, 3 sets of 12 reps @ 175
  if ((m = sig.match(/^N(S?X|S)NR?[AX]?[WN]/)))
    return {
      sets: at(0),
      reps: at(m[1].length + 1),
      weight: at(m[0].length - 1),
      used: m[0].length,
    };
  if ((m = sig.match(/^N(S?X|S)NR?A?B/)))
    return {
      sets: at(0),
      reps: at(m[1].length + 1),
      bodyweight: true,
      used: m[0].length,
    };
  // 3 sets: 12, 10, 8
  if ((m = sig.match(/^N(S?X|S)N(?:,N)+R?/))) {
    const list = run
      .slice(m[1].length + 1, m[0].length)
      .filter(tok => tok.t === "N");
    return { sets: at(0), repsList: list, used: m[0].length };
  }
  // 3 x 30 s
  if ((m = sig.match(/^N(S?X|S)A?D/)))
    return { sets: at(0), duration: at(m[0].length - 1), used: m[0].length };
  // 3 x 10, 3 sets of 10 reps
  if ((m = sig.match(/^N(S?X|S)NR?/)))
    return { sets: at(0), reps: at(m[1].length + 1), used: m[0].length };
  // 12 x 155 lbs (reps x weight, sets not stated)
  if ((m = sig.match(/^NR?XW/)))
    return { reps: at(0), weight: at(m[0].length - 1), used: m[0].length };
  // 3 x BW
  if ((m = sig.match(/^N(S?X|S)B/)))
    return { sets: at(0), bodyweight: true, used: m[0].length };
  // 12, 10, 8 reps
  if ((m = sig.match(/^N(?:,N)+R?(?:[AX]?(W|N))?/))) {
    const list = run
      .slice(0, m[0].length)
      .filter((tok, i) => tok.t === "N" && !(m![1] && i === m![0].length - 1));
    const weight = m[1] ? at(m[0].length - 1) : undefined;
    return { repsList: list, weight, used: m[0].length };
  }
  // 8 reps @ 25 lb, 8 @ 25 lb
  if ((m = sig.match(/^NR(?:[AX](W|N))?/)))
    return {
      reps: at(0),
      weight: m[1] ? at(m[0].length - 1) : undefined,
      used: m[0].length,
    };
  if ((m = sig.match(/^NA(W|N)/)))
    return { reps: at(0), weight: at(2), used: m[0].length };
  // 25 lbs x 8
  if ((m = sig.match(/^W[XF]NR?/)))
    return { weight: at(0), reps: at(2), used: m[0].length };
  // 4 sets, 5 x (AMRAP)
  if ((m = sig.match(/^NS/))) return { sets: at(0), used: m[0].length };
  if (hasTechnique && (m = sig.match(/^NX/)))
    return { sets: at(0), used: m[0].length };
  if ((m = sig.match(/^(D)(L)?/)))
    return {
      duration: at(0),
      distance: m[2] ? at(1) : undefined,
      used: m[0].length,
    };
  if ((m = sig.match(/^L(D)?/)))
    return {
      distance: at(0),
      duration: m[1] ? at(1) : undefined,
      used: m[0].length,
    };
  if ((m = sig.match(/^WNR/)))
    return { weight: at(0), reps: at(1), used: m[0].length };
  if ((m = sig.match(/^W/))) return { weight: at(0), used: 1 };
  if ((m = sig.match(/^BA?W/)))
    return { bodyweight: true, weight: at(m[0].length - 1), used: m[0].length };
  if ((m = sig.match(/^B/))) return { bodyweight: true, used: 1 };
  return null;
}

function rangeOf(tok: Tok | undefined): {
  lo: number | null;
  hi: number | null;
} {
  if (!tok || !("lo" in tok)) return { lo: null, hi: null };
  return { lo: tok.lo, hi: tok.hi };
}

function partFromMatch(
  match: Match,
  extras: Extras,
  label: string | null
): Part {
  const reps = rangeOf(match.reps);
  const weight = rangeOf(match.weight);
  const duration = rangeOf(match.duration);
  return part({
    label,
    reps: reps.lo,
    repsTo: reps.hi,
    weight: weight.lo,
    weightTo: weight.hi,
    unit: match.weight && match.weight.t === "W" ? match.weight.unit : null,
    bodyweight: Boolean(match.bodyweight) || extras.bodyweight,
    seconds: duration.lo,
    secondsTo: duration.hi,
    distance:
      match.distance && match.distance.t === "L" ? match.distance.raw : null,
    tags: [...extras.tags],
    addons: [...extras.addons],
    rir: extras.rir,
    rpe: extras.rpe,
  });
}

/**
 * Reads one chunk of numbers. `leading` is non-empty when the numbers don't
 * come first, which in plan mode means the text before them names an exercise.
 */
function readNumbers(
  text: string,
  mode: Mode,
  extras: Extras,
  label: string | null
): Reading | null {
  const tokens = tokenize(text);
  // Skip words before the first number-ish token; they're a name or notes.
  const first = tokens.findIndex(tok => tok.t !== "w" && tok.t !== ",");
  if (first < 0) return null;
  // A lone leading "x" or "@" belongs to the numbers ("x 8").
  const leadingText =
    first > 0 ? text.slice(0, tokens[first].start).trim() : "";
  const fromFirst = tokens.slice(first);
  const { run, restIndex } = leadingRun(fromFirst);
  const hasTechnique = extras.tags.length > 0;
  const match = mode === "set" ? matchSet(run) : matchPlan(run, hasTechnique);
  if (!match) return null;
  // Numbers left over after the pattern are kept as text, not read. A dangling
  // "x" or "@" means the line wasn't understood ("5 x ???").
  const unusedRun = run.slice(match.used);
  if (unusedRun[0] && (unusedRun[0].t === "X" || unusedRun[0].t === "A"))
    return null;
  const trailingStartTok = unusedRun[0] ?? fromFirst[restIndex];
  const trailing = trailingStartTok
    ? tidyText(text.slice(trailingStartTok.start))
    : "";
  return {
    sets: match.sets && match.sets.t === "N" ? Math.round(match.sets.lo) : null,
    repsList: match.repsList
      ? match.repsList.map(tok => (tok.t === "N" ? tok.lo : NaN))
      : null,
    part: partFromMatch(match, extras, label),
    trailing,
    leading: leadingText,
  };
}

/** Trims separators left at either end after pieces were taken out. */
function tidyText(text: string): string {
  return text.replace(/^[\s,;:.\-|]+|[\s,;:\-|]+$/g, "").trim();
}

function hasNumbers(text: string): boolean {
  return tokenize(text).some(
    tok =>
      tok.t === "N" ||
      tok.t === "W" ||
      tok.t === "D" ||
      tok.t === "L" ||
      tok.t === "B"
  );
}

// ---------------------------------------------------------------------------
// One set line: "(Right) 15 x 15 lbs + (Left) 20 x 15 lbs", "7 x 25 lbs (1.5 reps) + 1 RIR"

const LABEL_PAREN = /^\(([^()\d]{1,30})\)\s*/;
const LABEL_SIDE = /^(right|left|r|l)\s*[:.-]\s*/i;
const LABEL_COLON = /^([A-Za-z][A-Za-z .'-]{0,24}?)\s*:\s*(?=[\d(]|bw\b)/i;

function takeLabel(chunk: string): { label: string | null; rest: string } {
  const paren = chunk.match(LABEL_PAREN);
  if (paren && !/^(?:warm[- ]?up|wu)$/i.test(paren[1].trim())) {
    return { label: paren[1].trim(), rest: chunk.slice(paren[0].length) };
  }
  const side = chunk.match(LABEL_SIDE);
  if (side && /^\s*[\d(]/.test(chunk.slice(side[0].length))) {
    return { label: side[1], rest: chunk.slice(side[0].length) };
  }
  const colon = chunk.match(LABEL_COLON);
  if (colon && !/^(set|warm[- ]?up|wu)\b/i.test(colon[1])) {
    return { label: colon[1].trim(), rest: chunk.slice(colon[0].length) };
  }
  return { label: null, rest: chunk };
}

/** Splits on " + " (spaces around), the way the logs join parts. */
function splitPlus(text: string): string[] {
  return text
    .split(/\s\+\s|\s\+(?=\d+\s*rir\b)/i)
    .map(piece => piece.trim())
    .filter(Boolean);
}

export type SetReading = {
  parts: Part[];
  warmup: boolean;
  rest: string | null;
};

/**
 * Reads one set, as written in a log or a numbered plan line. Null when the
 * text isn't a set.
 */
export function readSetLine(text: string): SetReading | null {
  const chunks = splitPlus(cleanLine(text));
  if (chunks.length === 0) return null;
  const parts: Part[] = [];
  let warmup = false;
  let rest: string | null = null;
  for (const chunk of chunks) {
    const { label, rest: body } = takeLabel(chunk);
    const extras = emptyExtras();
    const remaining = takeExtras(body, extras);
    warmup ||= extras.warmup;
    rest ??= extras.rest;
    const previous = parts[parts.length - 1];
    const reading = remaining
      ? readNumbers(remaining, "set", extras, label)
      : null;
    if (reading && !reading.leading) {
      // "BW + 25 lbs" is one part with added weight.
      if (
        previous &&
        !label &&
        previous.bodyweight &&
        previous.weight == null &&
        reading.part.weight != null &&
        reading.part.reps == null
      ) {
        previous.weight = reading.part.weight;
        previous.weightTo = reading.part.weightTo;
        previous.unit = reading.part.unit;
        continue;
      }
      if (reading.trailing) reading.part.tags.push(reading.trailing);
      parts.push(reading.part);
      continue;
    }
    if (!previous) {
      // The first chunk has to be a set.
      if (
        label &&
        !remaining &&
        (extras.tags.length || extras.rir || extras.rpe)
      ) {
        parts.push(partFromMatch({ used: 0 }, extras, label));
        continue;
      }
      return null;
    }
    // "+ 1 RIR", "+ machine weight unknown": about the part before it, kept as written.
    const onlyEffort =
      !remaining &&
      extras.tags.length === 0 &&
      !label &&
      (extras.rir != null || extras.rpe != null);
    if (onlyEffort) {
      if (extras.rir) previous.rir = extras.rir;
      if (extras.rpe) previous.rpe = extras.rpe;
    } else {
      previous.addons.push(chunk.trim());
    }
  }
  return parts.length ? { parts, warmup, rest } : null;
}

// ---------------------------------------------------------------------------
// Prescriptions: "4 x 8-10 @ 25 lb (tempo 3-1-1)"

type Prescription = {
  sets: number | null;
  repsList: number[] | null;
  part: Part;
  warmup: boolean;
  rest: string | null;
  /** Text after the numbers that wasn't read. */
  trailing: string;
  /** Text before the numbers (a name when the line didn't separate it). */
  leading: string;
  /** Further pieces: "warm-up 1 x 5 @ 45 lb, then 3 x 8 @ 25 lb". */
  more?: Prescription[];
  /** Pieces after the first that weren't numbers, verbatim. */
  notes?: string[];
};

/** Splits "a, then b" and "a; b" into separate prescriptions. */
const SEGMENT_SPLIT = /\s*(?:;|,?\s+then\b|,\s*(?=(?:warm|work|wu\b)))\s*/i;

function readPrescription(text: string): Prescription | null {
  const segments = text
    .split(SEGMENT_SPLIT)
    .map(piece => piece.trim())
    .filter(Boolean);
  if (segments.length > 1) {
    const first = readOnePrescription(segments[0]);
    if (!first) return null;
    first.more = [];
    first.notes = [];
    for (const segment of segments.slice(1)) {
      const next = readOnePrescription(segment);
      if (next && !next.leading) first.more.push(next);
      else first.notes.push(segment);
    }
    return first;
  }
  return readOnePrescription(text);
}

function readOnePrescription(text: string): Prescription | null {
  const extras = emptyExtras();
  const remaining = takeExtras(text, extras);
  if (!remaining) {
    if (extras.tags.length === 0) return null;
    return {
      sets: null,
      repsList: null,
      part: partFromMatch({ used: 0 }, extras, null),
      warmup: extras.warmup,
      rest: extras.rest,
      trailing: "",
      leading: "",
    };
  }
  const reading = readNumbers(remaining, "plan", extras, null);
  if (!reading) return null;
  return {
    sets: reading.sets,
    repsList: reading.repsList,
    part: reading.part,
    warmup: extras.warmup,
    rest: extras.rest,
    trailing: reading.trailing,
    leading: reading.leading,
  };
}

function setsFromPrescription(
  rx: Prescription,
  source: string
): { sets: ParsedSet[]; problem: string | null } {
  const make = (p: Part): ParsedSet => ({
    warmup: rx.warmup,
    parts: [p],
    source,
  });
  const clone = (p: Part): Part => ({
    ...p,
    tags: [...p.tags],
    addons: [...p.addons],
  });
  if (rx.trailing) rx.part.tags.push(rx.trailing);
  if (rx.repsList && rx.repsList.length) {
    return {
      sets: rx.repsList.map(reps =>
        make({ ...clone(rx.part), reps, repsTo: null })
      ),
      problem:
        rx.sets != null && rx.sets !== rx.repsList.length
          ? `It says ${rx.sets} sets but lists ${rx.repsList.length}.`
          : null,
    };
  }
  if (rx.sets != null && rx.sets > 0 && rx.sets <= 20) {
    return {
      sets: Array.from({ length: rx.sets }, () => make(clone(rx.part))),
      problem: null,
    };
  }
  const cardio = rx.part.seconds != null || rx.part.distance != null;
  return {
    sets: [make(clone(rx.part))],
    problem:
      cardio || rx.warmup
        ? null
        : "The number of sets wasn't stated, so there is 1. Add sets if you need more.",
  };
}

// ---------------------------------------------------------------------------
// Lines

type Numbered = { n: number; content: string } | null;

function numberedItem(line: string): Numbered {
  const m =
    line.match(/^(?:set\s*)?(\d{1,2})\s*[.):]\s+(.*)$/i) ??
    line.match(/^set\s*(\d{1,2})\s*[-–]?\s*(.*)$/i);
  if (!m) return null;
  return { n: Number(m[1]), content: m[2].trim() };
}

function lettered(line: string): { group: string; content: string } | null {
  const m =
    line.match(/^([A-Ha-h])(\d)\s*[.):-]?\s+(.*)$/) ??
    line.match(/^([A-H])()[.)]\s+(?=[A-Za-z])(.*)$/);
  return m
    ? {
        group: m[1].toUpperCase() + (m[2] ? "" : "-single"),
        content: m[3].trim(),
      }
    : null;
}

const GUIDANCE_START =
  /^(?:rest|tempo|notes?|cues?|focus|tips?|form|technique|intent|goal|target|progression|if|when|keep|use|do|don't|aim|stop|start|finish|total|duration|time|date|session|today|here|this|then|after|before|optional|substitute|swap|alternative|or)\b/i;

const PREAMBLE =
  /^(?:here(?:'s| is| are)|below|the following|today(?:'s)?\b.*:$|sure\b|okay\b|great\b)/i;

function looksLikeGuidance(text: string): boolean {
  return GUIDANCE_START.test(text) || PREAMBLE.test(text);
}

/** "Last set: 1.5 reps", "Set 4: drop to 20 lb". Which set it's about, from the end or the start. */
function setModifier(
  text: string
): { which: "last" | number; rest: string } | null {
  const last = text.match(/^(?:last|final)\s+set\s*[:,-]?\s*(.*)$/i);
  if (last) return { which: "last", rest: last[1] };
  const first = text.match(/^first\s+set\s*[:,-]?\s*(.*)$/i);
  if (first) return { which: 1, rest: first[1] };
  return null;
}

function isGroupHeader(text: string): boolean {
  return /\b(?:super\s?-?sets?|circuits?|giant sets?|tri-?sets?|paired)\b/i.test(
    text
  );
}

function groupRounds(text: string): number | null {
  const m =
    text.match(/(\d{1,2})\s*(?:rounds?|sets?|x)\b/i) ??
    text.match(/\bx\s*(\d{1,2})\b/i);
  return m ? Number(m[1]) : null;
}

/** "Incline DB Press — 4 x 8 @ 25 lb" into name and prescription, if it is one. */
function splitInline(
  text: string
): { name: string; rx: Prescription; rxText: string } | null {
  // A separator first: ":", " - ", " | ", ", " followed by numbers.
  const separators = [/\s*:\s+/, /\s+-\s+/, /\s+\|\s+/, /\s*:(?=\d)/];
  for (const sep of separators) {
    const m = text.match(sep);
    if (!m || m.index == null || m.index === 0) continue;
    const name = text.slice(0, m.index).trim();
    const rxText = text.slice(m.index + m[0].length).trim();
    if (!/[a-z]/i.test(name) || !rxText) continue;
    const rx = readPrescription(rxText);
    if (rx && !rx.leading) return { name, rx, rxText };
  }
  // Otherwise the name is the words before the first number that starts a prescription.
  const starts = [...text.matchAll(/(?:^|\s)(?=[\d(@]|bw\b)/gi)].map(
    m => (m.index ?? 0) + (m[0].length > 0 ? 1 : 0)
  );
  for (const start of starts) {
    if (start === 0) continue;
    const name = text
      .slice(0, start)
      .trim()
      .replace(/[-:,|]+$/, "")
      .trim();
    if (!/[a-z]/i.test(name)) continue;
    const rxText = text.slice(start).trim();
    const rx = readPrescription(rxText);
    if (!rx || rx.leading) continue;
    const p = rx.part;
    // A lone number isn't a prescription ("Smith machine 30 degree incline").
    const meaningful =
      rx.sets != null ||
      rx.repsList != null ||
      p.weight != null ||
      p.seconds != null ||
      p.distance != null ||
      p.bodyweight ||
      (p.reps != null && /\breps?\b|x|@/i.test(rxText));
    if (meaningful) return { name, rx, rxText };
  }
  return null;
}

/** A line of numbers with no name: "4 x 8-10 @ 25 lb", "Warm-up: 1 x 5 @ 45 lb". */
function pureRx(text: string): Prescription | null {
  const body = text.replace(/^(?:warm[- ]?ups?|wu)(?:\s+sets?)?\s*:\s*/i, m => {
    return m.replace(/:\s*$/, " ");
  });
  if (!/^\s*(?:[\d(@~]|bw\b|x\s*\d|warm|wu\b)/i.test(body)) return null;
  const rx = readPrescription(body);
  if (!rx || rx.leading) return null;
  const p = rx.part;
  const meaningful =
    rx.sets != null ||
    rx.repsList != null ||
    p.weight != null ||
    p.seconds != null ||
    p.distance != null ||
    p.bodyweight ||
    p.reps != null;
  return meaningful ? rx : null;
}

/** Splits "Lateral Raise 3x15 @ 15 lb + Rear Delt Fly 3x12 @ 30 lb" into members. */
function splitSuperset(
  text: string
): { name: string; rx: Prescription; rxText: string }[] | null {
  const pieces = text.split(/\s(?:\+|&|\/|and)\s(?=[A-Za-z])/);
  if (pieces.length < 2) return null;
  const members = pieces.map(piece =>
    splitInline(piece.replace(/^(?:super\s?-?set|circuit)\s*[:-]?\s*/i, ""))
  );
  return members.every(m => m != null)
    ? (members as { name: string; rx: Prescription; rxText: string }[])
    : null;
}

// ---------------------------------------------------------------------------
// Markdown tables

function tableToLines(rows: string[]): string[] {
  const cells = (row: string) =>
    row
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map(cell => cleanLine(cell));
  const body = rows.filter(row => !/^\s*\|?\s*:?-{2,}/.test(row));
  if (body.length < 2) return rows;
  const header = cells(body[0]).map(cell => cell.toLowerCase());
  const col = (re: RegExp) => header.findIndex(h => re.test(h));
  const nameCol = col(/exercise|movement|lift|name/);
  if (nameCol < 0) return rows;
  const setsCol = col(/^sets?\b|rounds/);
  const repsCol = col(/reps?|time|duration/);
  const weightCol = col(/weight|load|lbs?|kg/);
  const restCol = col(/rest/);
  const tempoCol = col(/tempo/);
  const effortCol = col(/rir|rpe|effort|intensity/);
  const notesCol = col(/notes?|cues?|comments?|technique/);
  return body.slice(1).map(row => {
    const c = cells(row);
    const get = (i: number) => (i >= 0 ? (c[i] ?? "").trim() : "");
    const sets = get(setsCol);
    const reps = get(repsCol);
    const weight = get(weightCol);
    let rx = "";
    if (sets && reps)
      rx = /^\d/.test(reps) ? `${sets} x ${reps}` : `${sets} sets ${reps}`;
    else if (sets) rx = `${sets} sets`;
    else if (reps) rx = reps;
    if (weight && !/^[-–—]$|^n\/?a$/i.test(weight))
      rx += /^\d/.test(weight) ? ` @ ${weight}` : ` (${weight})`;
    const extra = [
      get(tempoCol) ? `(tempo ${get(tempoCol).replace(/^tempo\s*/i, "")})` : "",
      get(effortCol)
        ? `(${/rir|rpe/i.test(get(effortCol)) ? get(effortCol) : `${header[effortCol].toUpperCase()} ${get(effortCol)}`})`
        : "",
      get(restCol) ? `(rest ${get(restCol).replace(/^rest\s*/i, "")})` : "",
      get(notesCol) ? `(${get(notesCol)})` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `${get(nameCol)} - ${rx} ${extra}`.trim();
  });
}

// ---------------------------------------------------------------------------
// The whole workout

type Line = { raw: string; text: string };

function preprocess(text: string): Line[] {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Line[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    if (/^\s*\|.*\|\s*$/.test(rawLines[i])) {
      const start = i;
      while (i + 1 < rawLines.length && /^\s*\|.*\|\s*$/.test(rawLines[i + 1]))
        i++;
      const rows = rawLines.slice(start, i + 1);
      const converted = tableToLines(rows);
      if (converted === rows) {
        rows.forEach(row =>
          out.push({ raw: row, text: cleanLine(row.replace(/\|/g, " ")) })
        );
      } else {
        const dataRows = rows
          .filter(row => !/^\s*\|?\s*:?-{2,}/.test(row))
          .slice(1);
        converted.forEach((line, k) =>
          out.push({ raw: dataRows[k] ?? line, text: cleanLine(line) })
        );
      }
      continue;
    }
    out.push({ raw: rawLines[i], text: cleanLine(rawLines[i]) });
  }
  return out;
}

function isSetLine(text: string): boolean {
  const numbered = numberedItem(text);
  if (numbered)
    return (
      /^[\d(@~]|^bw\b|^(?:right|left|r|l)\s*[:.-]\s*\d/i.test(
        numbered.content
      ) || /^(?:x|at)\s*\d/i.test(numbered.content)
    );
  return /^set\s*\d/i.test(text);
}

function isPureRxLine(text: string): boolean {
  return !numberedItem(text) && pureRx(text) != null;
}

export function parseWorkout(input: string): ParsedWorkout {
  const lines = preprocess(input);
  const result: ParsedWorkout = { title: "", guidance: [], blocks: [] };
  let current = null as ParsedBlock | null;
  /** A "Superset (3 rounds):" header waiting for its members. */
  type Member = { name: string; rx: Prescription; raw: string };
  let group = null as {
    block: ParsedBlock;
    rounds: number | null;
    members: Member[];
  } | null;
  let lastLetter = null as {
    group: string;
    block: ParsedBlock;
    members: Member[];
  } | null;
  let sawContent = false;
  let prevBlank = false;

  const nextMeaningful = (from: number): Line | null => {
    for (let j = from; j < lines.length; j++) {
      const t = lines[j].text;
      if (!t) continue;
      if (looksLikeGuidance(t) && !isSetLine(t) && !isPureRxLine(t)) continue;
      return lines[j];
    }
    return null;
  };

  const startBlock = (name: string, raw: string): ParsedBlock => {
    closeGroup();
    const block: ParsedBlock = {
      name: name.replace(/[:\s]+$/, "").trim(),
      sets: [],
      guidance: [],
      source: [raw],
      problems: [],
    };
    result.blocks.push(block);
    current = block;
    lastLetter = null;
    return block;
  };

  const addGuidance = (text: string, raw: string) => {
    if (current) {
      current.guidance.push(text);
      current.source.push(raw);
    } else {
      result.guidance.push(text);
    }
  };

  const buildGroupSets = (
    block: ParsedBlock,
    members: { name: string; rx: Prescription; raw: string }[],
    rounds: number | null
  ) => {
    const counts = members.map(m => m.rx.repsList?.length ?? m.rx.sets ?? null);
    const known = counts.filter((n): n is number => n != null);
    const n = rounds ?? (known.length ? Math.max(...known) : null);
    if (n == null)
      block.problems.push(
        "The number of rounds wasn't stated, so there is 1. Add sets if you need more."
      );
    const total = n ?? 1;
    for (let k = 0; k < total; k++) {
      const parts = members.map(m => {
        const reps = m.rx.repsList
          ? (m.rx.repsList[k] ?? null)
          : m.rx.part.reps;
        const p: Part = {
          ...m.rx.part,
          label: m.name,
          reps,
          repsTo: m.rx.repsList ? null : m.rx.part.repsTo,
          tags: [...m.rx.part.tags, ...(m.rx.trailing && k === 0 ? [] : [])],
          addons: [...m.rx.part.addons],
        };
        if (m.rx.trailing) p.tags = [...p.tags, m.rx.trailing];
        return p;
      });
      block.sets.push({
        warmup: false,
        parts,
        source: members.map(m => m.raw.trim()).join(" / "),
      });
    }
    members.forEach(m => {
      if (m.rx.rest) block.guidance.push(m.rx.rest);
    });
  };

  function closeGroup() {
    if (group) {
      if (group.members.length)
        buildGroupSets(group.block, group.members, group.rounds);
      group = null;
    }
    if (lastLetter) {
      if (lastLetter.members.length > 1) {
        lastLetter.block.name = lastLetter.members.map(m => m.name).join(" + ");
        lastLetter.block.sets = [];
        buildGroupSets(lastLetter.block, lastLetter.members, null);
      }
      lastLetter = null;
    }
  }

  const addRxSets = (block: ParsedBlock, first: Prescription, raw: string) => {
    for (const rx of [first, ...(first.more ?? [])]) {
      const { sets, problem } = setsFromPrescription(rx, raw.trim());
      if (rx.warmup) {
        const firstWork = block.sets.findIndex(s => !s.warmup);
        block.sets.splice(
          firstWork < 0 ? block.sets.length : firstWork,
          0,
          ...sets
        );
      } else {
        block.sets.push(...sets);
      }
      if (rx.rest) block.guidance.push(rx.rest);
      if (problem && !block.problems.includes(problem))
        block.problems.push(problem);
    }
    for (const note of first.notes ?? []) block.guidance.push(note);
  };

  for (let i = 0; i < lines.length; i++) {
    const { raw, text } = lines[i];
    if (!text) {
      // A blank line ends a superset's member list.
      if (group && group.members.length) closeGroup();
      prevBlank = true;
      continue;
    }
    const afterBlank = prevBlank;
    prevBlank = false;

    // "Here's your workout:" before anything else is about the workout.
    if (!sawContent && PREAMBLE.test(text)) {
      result.guidance.push(text);
      continue;
    }
    const firstContent = !sawContent;
    sawContent = true;

    // Title: the first line, when it isn't an exercise with sets under it.
    if (
      firstContent &&
      !numberedItem(text) &&
      !hasNumbersOutsideTitle(text) &&
      !isGroupHeader(text)
    ) {
      const next = nextMeaningful(i + 1);
      const nextIsSet = next
        ? isSetLine(next.text) ||
          (isPureRxLine(next.text) && !/^warm|^wu\b/i.test(next.text))
        : false;
      if (!nextIsSet || /^(?:day|week|workout|session)\b/i.test(text)) {
        result.title = text.replace(/[:\s]+$/, "");
        continue;
      }
    }

    if (/^(?:total(?: workout)? time|duration|time)\s*[:=-]/i.test(text)) {
      result.guidance.push(text);
      continue;
    }

    // A general warm-up before the first exercise is guidance, not a set.
    if (!current && /^(?:warm[- ]?ups?|wu)\b/i.test(text)) {
      result.guidance.push(text);
      continue;
    }

    // "Last set: 1.5 reps" adds to that set and stays as guidance.
    const modifier = current && !numberedItem(text) ? setModifier(text) : null;
    if (modifier && current) {
      const block: ParsedBlock = current;
      const work = block.sets.filter(s => !s.warmup && s.parts);
      const target =
        modifier.which === "last"
          ? work[work.length - 1]
          : work[modifier.which - 1];
      if (target?.parts && modifier.rest) {
        const extras = emptyExtras();
        const left = takeExtras(modifier.rest, extras);
        target.parts.forEach(p => {
          p.tags.push(...extras.tags);
          if (extras.rir) p.rir = extras.rir;
        });
        if (left) block.guidance.push(text);
      } else {
        block.guidance.push(text);
      }
      block.source.push(raw);
      continue;
    }

    // A note after a blank line that follows finished exercises is about the workout.
    const guidanceLine =
      looksLikeGuidance(text) && !isSetLine(text) && !isPureRxLine(text);
    if (
      guidanceLine &&
      afterBlank &&
      current &&
      (current as ParsedBlock).sets.length > 0 &&
      !nextMeaningful(i + 1)
    ) {
      result.guidance.push(text);
      continue;
    }

    // Lettered supersets: A1 / A2.
    const letter = lettered(text);
    if (letter) {
      const inline = splitInline(letter.content);
      const member = inline ?? { name: letter.content, rx: null };
      const sameGroup =
        lastLetter && (lastLetter as { group: string }).group === letter.group;
      if (!sameGroup) {
        closeGroup();
        const block = startBlock(member.name, raw);
        lastLetter = { group: letter.group, block, members: [] };
        if (inline) addRxSets(block, inline.rx, raw);
      } else {
        lastLetter!.block.source.push(raw);
      }
      if (inline)
        lastLetter!.members.push({ name: inline.name, rx: inline.rx, raw });
      continue;
    }

    const numbered = numberedItem(text);

    // A set line in the log style.
    if (numbered && isSetLine(text)) {
      if (!current) {
        // Sets before any exercise: keep them under an unnamed exercise.
        startBlock("Exercise", raw);
        current!.problems.push("These sets came before any exercise name.");
      } else {
        current.source.push(raw);
      }
      const reading = readSetLine(numbered.content);
      if (reading) {
        current!.sets.push({
          warmup: reading.warmup,
          parts: reading.parts,
          source: raw.trim(),
        });
        if (reading.rest) current!.guidance.push(reading.rest);
      } else {
        current!.sets.push({ warmup: false, parts: null, source: raw.trim() });
        current!.problems.push(
          `Couldn't read set ${numbered.n}: "${numbered.content}".`
        );
      }
      continue;
    }

    const content = numbered ? numbered.content : text;

    // Inside a "Superset:" group, named lines are its members.
    if (group && !numbered) {
      const inline = splitInline(content);
      if (inline) {
        group.members.push({ name: inline.name, rx: inline.rx, raw });
        group.block.source.push(raw);
        continue;
      }
    }

    // Numbers with no name belong to the exercise above.
    const rx = !numbered ? pureRx(content) : null;
    if (rx && current && !group) {
      current.source.push(raw);
      addRxSets(current, rx, raw);
      continue;
    }

    if (looksLikeGuidance(content) && !numbered) {
      addGuidance(content, raw);
      continue;
    }

    // "Superset (3 rounds):" with members on the next lines, or inline.
    if (isGroupHeader(content)) {
      const members = splitSuperset(content);
      if (members) {
        const block = startBlock(members.map(m => m.name).join(" + "), raw);
        buildGroupSets(
          block,
          members.map(m => ({ ...m, raw })),
          groupRounds(content.split(/:/)[0])
        );
        continue;
      }
      const afterColon = content.includes(":")
        ? content.slice(content.indexOf(":") + 1).trim()
        : "";
      const block = startBlock(content.replace(/:.*$/, ""), raw);
      group = { block, rounds: groupRounds(content), members: [] };
      if (afterColon) {
        const inline = splitInline(afterColon);
        if (inline)
          group.members.push({ name: inline.name, rx: inline.rx, raw });
      }
      continue;
    }

    // "Lateral Raise 3x15 + Rear Delt Fly 3x12".
    const superset = splitSuperset(content);
    if (superset) {
      const block = startBlock(superset.map(m => m.name).join(" + "), raw);
      buildGroupSets(
        block,
        superset.map(m => ({ ...m, raw })),
        null
      );
      continue;
    }

    // "Incline DB Press - 4 x 8-10 @ 25 lb".
    const inline = splitInline(content);
    if (inline) {
      const block = startBlock(inline.name, raw);
      addRxSets(block, inline.rx, raw);
      continue;
    }

    // A name on its own line: an exercise when sets follow or it's set off as a heading.
    const next = nextMeaningful(i + 1);
    const nextIsSet = next
      ? isSetLine(next.text) || isPureRxLine(next.text)
      : false;
    const heading =
      /:$/.test(content) ||
      numbered != null ||
      /^#/.test(raw.trim()) ||
      /^\*\*.*\*\*:?$/.test(raw.trim());
    if (nextIsSet || heading || !hasNumbers(content)) {
      if (!nextIsSet && !heading && current && current.sets.length === 0) {
        // Two names in a row: the first was a heading for the second.
        addGuidance(content, raw);
        continue;
      }
      if (!nextIsSet && !heading && current) {
        addGuidance(content, raw);
        continue;
      }
      startBlock(content, raw);
      continue;
    }
    addGuidance(content, raw);
  }
  closeGroup();

  // Headings that had no sets ("Main lifts:") are guidance, not exercises.
  const kept: ParsedBlock[] = [];
  for (let b = 0; b < result.blocks.length; b++) {
    const block = result.blocks[b];
    const nextBlock = result.blocks[b + 1];
    const isSectionHeading =
      block.sets.length === 0 &&
      block.guidance.length === 0 &&
      nextBlock != null &&
      /:\s*$/.test(block.source[0] ?? "");
    if (isSectionHeading) {
      nextBlock.guidance.unshift(block.name);
      nextBlock.source.unshift(...block.source);
      continue;
    }
    if (block.sets.length === 0 && !block.problems.length) {
      block.problems.push("No sets were listed. Add them when you get there.");
    }
    kept.push(block);
  }
  result.blocks = kept;
  return result;
}

function hasNumbersOutsideTitle(text: string): boolean {
  // "Day #12", "Week 3 Day 2" and "Upper A" are titles, not sets.
  const stripped = text.replace(
    /\b(?:day|week|wk|session|workout|phase|block|cycle|meso|micro)\s*#?\s*\d+/gi,
    ""
  );
  return (
    hasNumbers(stripped) &&
    /\d\s*(?:x|sets?|reps?|lbs?|kg|min|sec)/i.test(stripped)
  );
}
