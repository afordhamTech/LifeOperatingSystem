import { fork } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { collect } from "./collect";
import { savedCourses, type Archive } from "./archive";
import type { SchoolSnapshot } from "./types";

process.umask(0o077);
const home = homedir();
const root = join(home, "Library/Application Support/Life OS School Sync");
const inbox = join(home, "Life OS Course Inbox");
const target = join(inbox, "life-os-sources.json");
const mapping = join(root, "courses.json");
// macOS can pause the Downloads scan for consent. Keep the API refresh
// independent, and never send connection keys to the file scanner.
function scan(prior: Archive | null) {
  return new Promise<Archive>(resolve => {
    const child = fork(__filename, ["--files"], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const fallback = () =>
      resolve({
        archives: prior?.archives ?? [],
        plans: prior?.plans ?? [],
        archiveWarnings: [
          "Downloads could not refresh. Run Refresh Life OS from School/Planning to update saved exports.",
        ],
      });
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      fallback();
    }, 120000);
    child.once("message", (data: Archive) => {
      clearTimeout(timeout);
      resolve(data);
    });
    child.once("error", () => {
      clearTimeout(timeout);
      fallback();
    });
    child.once("exit", () => {
      clearTimeout(timeout);
      fallback();
    });
  });
}
async function run() {
  mkdirSync(inbox, { recursive: true, mode: 0o700 });
  if (!lstatSync(inbox).isDirectory()) throw Error();

  const config = existsSync(mapping)
    ? JSON.parse(readFileSync(mapping, "utf8"))
    : {};
  const prior: (SchoolSnapshot & Archive) | null = existsSync(target)
    ? JSON.parse(readFileSync(target, "utf8"))
    : null;
  if (prior && prior.schema !== "life-os-sources/1") throw Error();
  if (process.argv[2] === "--files" && process.send) {
    process.send(
      savedCourses(join(home, "Downloads"), prior ?? undefined, config.aliases)
    );
    return;
  }
  const settings = JSON.parse(readFileSync(0, "utf8"));
  const savedResult = scan(prior);
  const snapshot = await collect(prior, {
    now: new Date().toISOString(),
    canvasToken: settings.canvasToken,
    hedyToken: settings.hedyToken,
    bindings: config.bindings,
    aliases: config.aliases,
  });
  const saved = await savedResult;
  const json = JSON.stringify({ ...snapshot, ...saved });
  if (Buffer.byteLength(json) > 96 * 1024 * 1024) throw Error();
  for (const value of [settings.canvasToken, settings.hedyToken])
    if (value && json.includes(value)) throw Error();
  const tmp = target + "." + process.pid + ".tmp";
  writeFileSync(tmp, json, { flag: "wx", mode: 0o600 });
  renameSync(tmp, target);
  const active = snapshot.courses.filter(c => c.active);
  console.log(
    snapshot.checkedAt,
    "·",
    active.length,
    "active classes ·",
    saved.archives.length,
    "saved folders ·",
    saved.plans.length,
    "saved plans"
  );
  for (const message of snapshot.warnings) console.log(message);
  const pending = active.filter(
    c =>
      c.canvas.warnings.length ||
      c.hedy.warnings.length ||
      c.canvas.nextCursor ||
      c.hedy.nextCursor
  ).length;
  if (pending || saved.archiveWarnings.length)
    console.log("Open Life OS to check incomplete sources.");
  if (process.stdout.isTTY)
    console.log(
      "In Life OS → Academics → On this device, link the Life OS Course Inbox folder in your home directory."
    );
}
run().catch(() => {
  console.error(
    "Sync stopped. Check the inbox, available space and course mapping file. The previous snapshot was preserved."
  );
  process.exitCode = 1;
});
