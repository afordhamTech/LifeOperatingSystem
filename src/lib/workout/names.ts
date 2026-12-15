// Matching exercise names written different ways ("Inclined DB Press",
// "Incline dumbbell press"). Used to line up separately pasted weights and to
// find an exercise's earlier sessions. Never used to change a name.

const SYNONYMS: Record<string, string> = {
  db: "dumbbell",
  dbs: "dumbbell",
  dumbbells: "dumbbell",
  bb: "barbell",
  kb: "kettlebell",
  inclined: "incline",
  declined: "decline",
  pullup: "pullup",
  pullups: "pullup",
  chinup: "chinup",
  chinups: "chinup",
  ext: "extension",
  exts: "extension",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  rdls: "romanian deadlift",
  flys: "fly",
  flyes: "fly",
  flies: "fly",
  tri: "tricep",
  tris: "tricep",
  triceps: "tricep",
  biceps: "bicep",
  delts: "delt",
  calves: "calf",
  lat: "lat",
  lats: "lat",
};

const DROP = new Set([
  "the",
  "a",
  "an",
  "with",
  "on",
  "of",
  "and",
  "x",
  "exercise",
]);

export function nameTokens(name: string): string[] {
  const words = name
    .toLowerCase()
    .replace(/pull[\s-]+ups?/g, "pullup")
    .replace(/chin[\s-]+ups?/g, "chinup")
    .replace(/push[\s-]+ups?/g, "pushup")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const word of words) {
    if (DROP.has(word)) continue;
    const mapped =
      SYNONYMS[word] ??
      (word.length > 4 && word.endsWith("es") && /(ss|sh|ch|x)es$/.test(word)
        ? word.slice(0, -2)
        : word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word);
    out.push(...mapped.split(" "));
  }
  return out;
}

/** 0 to 1: how alike two exercise names are. */
export function nameSimilarity(a: string, b: string): number {
  const x = new Set(nameTokens(a));
  const y = new Set(nameTokens(b));
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  x.forEach(token => {
    if (y.has(token)) shared++;
  });
  const union = new Set([...x, ...y]).size;
  const jaccard = shared / union;
  // "Calf Raise" inside "Seated Calf Raise" is the same family.
  const contained =
    shared === Math.min(x.size, y.size) && Math.min(x.size, y.size) >= 2
      ? 0.8
      : 0;
  return Math.max(jaccard, contained);
}

/** The best match among `candidates`, when it's clearly the one. */
export function bestNameMatch<T>(
  name: string,
  candidates: T[],
  nameOf: (item: T) => string,
  threshold = 0.5
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const candidate of candidates) {
    const score = nameSimilarity(name, nameOf(candidate));
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = candidate;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  if (bestScore < threshold) return null;
  if (bestScore - secondScore < 0.15 && secondScore >= threshold) return null; // two equally good: don't pick
  return best;
}
