import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import {
  readdirSync,
  readFileSync,
  lstatSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import type { RemoteMaterial, SchoolCourse } from "./types";
import { parseStudyPlan, type StudyPlan } from "../src/lib/study/plan";

type Packet = {
  id: string;
  course: string;
  title: string;
  file: string;
  digest: string;
  state: "ready" | "partial" | "saved";
  location: string;
};
export type Archive = {
  packets: Packet[];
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
  aliases: Record<string, string> = {},
  inbox?: string
): Archive {
  const archives = new Map((old?.archives ?? []).map(c => [c.id, c]));
  const plans = new Map(
    (old?.plans ?? []).map(p => [p.course + "\n" + p.id, p])
  );
  const archiveWarnings: string[] = [];
  const packets = new Map((old?.packets ?? []).map(p => [p.id, p]));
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
        const entries = readdirSync(dir, { withFileTypes: true });
        const hasManifest = entries.some(f => f.name === "study.json");
        for (const f of entries) {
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
          } else if (
            f.isFile() &&
            inbox &&
            !canvas &&
            (f.name === "study.json" ||
              (!hasManifest &&
                f.name.startsWith(code + " - ") &&
                !/answer key|draft|solutions|\(v\d+\)/i.test(f.name) &&
                /(?:Study Guide|Study Packet|Practice-First Packet|Full Context)\.pdf$/i.test(
                  f.name
                )))
          ) {
            try {
              const manifest = f.name === "study.json";
              if (manifest && lstatSync(path).size > 4_000_000) throw Error();
              const meta = manifest
                ? JSON.parse(readFileSync(path, "utf8"))
                : {
                    schema: "exam-prep/1",
                    state: "saved",
                    course: code,
                    packet: f.name,
                  };
              if (meta.schema !== "exam-prep/1") continue;
              if (
                typeof meta.course !== "string" ||
                meta.course.replace(/[-_]/g, " ") !== code ||
                (manifest && !["ready", "partial"].includes(meta.state))
              )
                throw Error();
              const file = meta.packet;
              if (
                typeof file !== "string" ||
                !/^[^/\\]{1,240}\.pdf$/i.test(file) ||
                [...file].some(c => c.charCodeAt(0) < 32) ||
                file.startsWith(".")
              )
                throw Error();
              const pdf = join(dir, file);
              const info = lstatSync(pdf);
              if (!info.isFile() || info.size > 300 * 1024 * 1024)
                throw Error();
              const body = readFileSync(pdf);
              if (body.toString("ascii", 0, 5) !== "%PDF-") throw Error();
              const digest = createHash("sha256").update(body).digest("hex");
              const expected = Array.isArray(meta.files)
                ? meta.files.find((r: { file: string }) => r?.file === file)
                    ?.sha256
                : null;
              if (expected && expected !== digest) throw Error();
              const destination = join(inbox, digest + ".pdf");
              if (!lstatSync(destination, { throwIfNoEntry: false })) {
                const tmp = destination + "." + process.pid + ".tmp";
                writeFileSync(tmp, body, { flag: "wx", mode: 0o600 });
                renameSync(tmp, destination);
              } else if (!lstatSync(destination).isFile()) throw Error();
              const packetId = hash(
                code + "/" + relative(root, manifest ? dir : pdf)
              );
              for (const [id, old] of packets)
                if (
                  old.location === code + "/" + relative(root, pdf) &&
                  id !== packetId
                )
                  packets.delete(id);
              packets.set(packetId, {
                id: packetId,
                course: code,
                title: file.slice(0, -4).replace(/^\d+ - /, ""),
                file,
                digest,
                state: meta.state,
                location: code + "/" + relative(root, pdf),
              });
            } catch {
              archiveWarnings.push(
                "Check the saved study packet for " +
                  code +
                  ". The last indexed version was kept."
              );
            }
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
    packets: [...packets.values()],
    plans: [...plans.values()],
    archiveWarnings,
  };
}
