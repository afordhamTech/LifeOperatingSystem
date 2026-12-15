import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import type { RemoteMaterial, SchoolCourse } from "./types";
import { parseStudyPlan, type StudyPlan } from "../src/lib/study/plan";

export type Archive = {
  archives: SchoolCourse[];
  plans: StudyPlan[];
  archiveWarnings: string[];
};
const courseCode = /^[A-Z]{2,7} \d{3,4}[A-Z]?$/;
const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 24);

function excerpt(path: string, size: number) {
  if (size > 120_000_000 || !/\.(?:pdf|pptx|docx)$/i.test(path)) return "";
  const base = join(
    homedir(),
    "Library/Application Support/Life OS School Sync"
  );
  const pdf = /\.pdf$/i.test(path);
  const result = spawnSync(
    pdf ? join(base, "PDFText") : "/usr/bin/python3",
    pdf ? [path] : ["-I", join(base, "office_text.py"), path],
    {
      env: { PATH: "/usr/bin:/bin" },
      timeout: 3500,
      killSignal: "SIGKILL",
      maxBuffer: 2 * 1024 * 1024,
      encoding: "utf8",
    }
  );
  if (result.status !== 0) return "";
  return result.stdout.trim().replaceAll("\0", "").slice(0, 60000);
}

function lectures(path: string, filename: string) {
  if (lstatSync(path).size > 25_000_000) throw Error();
  const md = readFileSync(path, "utf8").replace(/\r/g, "");
  const [head, ...parts] = md.split(/^## /m);
  if (
    !head.includes("Exported from Hedy") ||
    parts.length !== Number(head.match(/(\d+) sessions? included/)?.[1])
  )
    throw Error();
  return parts.map((part, i): RemoteMaterial => {
    const [raw, day, ...body] = part.trimEnd().split("\n");
    if (
      !/^[A-Za-z]{3,9} \d{1,2}, \d{4}$/.test(day) ||
      !Number.isFinite(Date.parse(day))
    )
      throw Error();
    const date = new Date(day + " UTC").toISOString().slice(0, 10);
    return {
      id: hash(day + raw + i),
      kind: "lecture_capture",
      title: raw.trim() || "Lecture " + (i + 1),
      date,
      content: filename + "\n\n" + body.join("\n").trim(),
    };
  });
}

// Only explicitly named course folders, exported Hedy topics and Canvas source
// directories are in scope. Never follow symlinks or read a student submission.
export function savedCourses(
  downloads: string,
  old?: Partial<Archive>,
  aliases: Record<string, string> = {}
): Archive {
  const archives = new Map((old?.archives ?? []).map(c => [c.id, c]));
  const plans = new Map(
    (old?.plans ?? []).map(p => [p.course + "\n" + p.id, p])
  );
  const archiveWarnings: string[] = [];
  const school = join(downloads, "School");
  try {
    if (!lstatSync(school).isDirectory()) throw Error();
    const exports = readdirSync(downloads, { withFileTypes: true })
      .filter(f => f.isFile())
      .map(f => f.name)
      .sort()
      .reverse();
    for (const entry of readdirSync(school, { withFileTypes: true })) {
      const code = entry.name;
      if (!entry.isDirectory() || !courseCode.test(code)) continue;
      const id = "saved-" + code.replace(" ", "-");
      const prior = archives.get(id);
      const files = new Map<string, RemoteMaterial>();
      let hedy = prior?.hedy.items ?? [];
      const filename = exports.find(name => {
        const topic = name.match(/^(.+)_export_\d{8}\.md$/)?.[1];
        return (
          topic &&
          (topic === code ||
            (Object.hasOwn(aliases, topic) && aliases[topic] === code))
        );
      });
      if (filename) {
        try {
          const next = lectures(join(downloads, filename), filename);
          if (next.length >= hedy.length) hedy = next;
          else
            archiveWarnings.push(
              code + " has a smaller Hedy export. The prior copy was kept."
            );
        } catch {
          archiveWarnings.push(
            code + " Hedy export could not be read completely."
          );
        }
      }
      const root = join(school, code);
      function walk(dir: string, canvas = false, depth = 0) {
        if (depth > 12) throw Error();
        for (const f of readdirSync(dir, { withFileTypes: true })) {
          if (f.name.startsWith(".") || /submissions?/i.test(f.name)) continue;
          const path = join(dir, f.name);
          if (f.isDirectory()) {
            walk(
              path,
              canvas ||
                /^(Canvas( Sources)?|course_files_export( \(\d+\))?)$/i.test(
                  f.name
                ),
              depth + 1
            );
          } else if (f.isFile() && f.name.endsWith(" - Life OS.json")) {
            try {
              if (lstatSync(path).size > 1_000_000) throw Error();
              const plan = parseStudyPlan(
                JSON.parse(readFileSync(path, "utf8"))
              );
              if (plan.course !== code) throw Error();
              for (const step of plan.steps) delete step.completedOn;
              plans.set(code + "\n" + plan.id, plan);
            } catch {
              archiveWarnings.push("Check a saved plan for " + code + ".");
            }
          } else if (
            f.isFile() &&
            canvas &&
            /\.(pdf|pptx?|docx?|xlsx?|txt|jpg|jpeg|png|html?|mp4|mov|csv|rtf|md)$/i.test(
              f.name
            )
          ) {
            const stat = lstatSync(path);
            const key = hash(f.name + " " + stat.size);
            const modified = stat.mtime.toISOString();
            const cached = prior?.canvas.items.find(
              i => i.id === key && i.modified === modified
            );
            if (cached?.content?.startsWith("Extracted text")) {
              files.set(key, cached);
              continue;
            }
            const body = files.has(key) ? "" : excerpt(path, stat.size);
            const location =
              "In School, open " + code + "/" + relative(root, path);
            if (!files.has(key))
              files.set(key, {
                id: key,
                kind: /\.pptx?$/i.test(f.name)
                  ? "slides"
                  : /study guide/i.test(f.name)
                    ? "study_guide"
                    : "supplementary",
                title: f.name,
                modified,
                content: body
                  ? "Extracted text only. Some pages, diagrams or equations may be missing. " +
                    location +
                    "\n\n" +
                    body
                  : "File index only. " + location,
              });
          }
        }
      }
      try {
        const study = join(root, "Study");
        if (lstatSync(study, { throwIfNoEntry: false })?.isDirectory())
          walk(study);
      } catch {
        archiveWarnings.push(
          "Could not read the full " + code + " study folder."
        );
      }
      for (const item of prior?.canvas.items ?? [])
        if (!files.has(item.id)) files.set(item.id, item);
      archives.set(id, {
        id,
        name: code,
        code,
        active: false,
        term: "Saved files",
        canvas: { items: [...files.values()], warnings: [] },
        hedy: { items: hedy, warnings: [] },
      });
    }
  } catch {
    archiveWarnings.push(
      "Downloads unavailable. Kept previously indexed files."
    );
  }
  return {
    archives: [...archives.values()],
    plans: [...plans.values()],
    archiveWarnings,
  };
}
