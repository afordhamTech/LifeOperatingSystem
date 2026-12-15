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
import { savedCourses, type Archive } from "./archive";

process.umask(0o077);
const home = homedir();
const root = join(home, "Library/Application Support/Life OS School Sync");
const inbox = join(home, "Life OS Course Inbox");
const target = join(inbox, "life-os-sources.json");
const mapping = join(root, "courses.json");

function run() {
  mkdirSync(inbox, { recursive: true, mode: 0o700 });
  if (!lstatSync(inbox).isDirectory()) throw Error();
  const config = existsSync(mapping)
    ? JSON.parse(readFileSync(mapping, "utf8"))
    : {};
  const prior: (Archive & { schema: string }) | undefined = existsSync(target)
    ? JSON.parse(readFileSync(target, "utf8"))
    : undefined;
  if (prior && prior.schema !== "life-os-sources/1") throw Error();
  const saved = savedCourses(
    join(home, "Downloads"),
    prior,
    config.aliases,
    inbox
  );
  const checkedAt = new Date().toISOString();
  const json = JSON.stringify({
    schema: "life-os-sources/1",
    courses: [],
    warnings: [],
    checkedAt,
    ...saved,
  });
  if (Buffer.byteLength(json) > 96 * 1024 * 1024) throw Error();
  const tmp = target + "." + process.pid + ".tmp";
  writeFileSync(tmp, json, { flag: "wx", mode: 0o600 });
  renameSync(tmp, target);
  console.log(
    "Local Life OS index ·",
    saved.archives.length,
    "course folders ·",
    saved.plans.length,
    "plans ·",
    saved.packets.length,
    "packets"
  );
  for (const issue of saved.archiveWarnings) console.log(issue);
}
try {
  run();
} catch {
  console.error(
    "Unable to refresh the local course index. Check folder access, available space and course files. The previous index was kept."
  );
  process.exitCode = 1;
}
