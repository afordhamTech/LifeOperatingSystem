import { z } from "zod";
import {
  CANVAS_KINDS,
  HEDY_KINDS,
  type StudyCourseRow,
  type StudySourceRow,
} from "../study-pipeline";
import { parseStudyPlan } from "./plan";
import { portablePlan } from "./plan-library";

const text = z.string().trim().min(1).max(2048);
const warnings = z.array(text).max(500);
const batch = z.object({
  checkedAt: z.string().optional(),
  warnings,
  nextCursor: z.string().optional(),
  items: z
    .array(
      z.object({
        id: text,
        kind: text,
        title: text,
        unit: text.optional(),
        date: z.string().optional(),
        content: z.string().optional(),
        link: z.string().optional(),
        modified: z.string().optional(),
      })
    )
    .max(50000),
});
const courses = z
  .array(
    z.object({
      id: text,
      code: text,
      name: text,
      term: text.nullable(),
      active: z.boolean(),
      canvas: batch,
      hedy: batch,
    })
  )
  .max(1000);
const packet = z.object({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  course: text,
  title: text,
  file: z
    .string()
    .regex(/^[^/\\]{1,240}\.pdf$/i)
    .refine(s => [...s].every(c => c.charCodeAt(0) >= 32)),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.enum(["ready", "partial", "saved"]),
  location: text,
});
export type Packet = z.infer<typeof packet>;

export function chatAddress(raw: string) {
  try {
    const url = new URL(raw);
    if (
      url.origin !== "https://chatgpt.com" ||
      url.username ||
      url.password ||
      !/^\/(?:g\/[a-zA-Z0-9_-]+\/)?c\/[a-zA-Z0-9-]{8,100}\/?$/.test(
        url.pathname
      )
    )
      return null;
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}
const snapshot = z.object({
  packets: z.array(packet).default([]),
  schema: z.literal("life-os-sources/1"),
  checkedAt: z.iso.datetime(),
  warnings,
  courses,
  archiveWarnings: warnings.default([]),
  archives: courses.default([]),
  plans: z.array(z.unknown()).default([]),
});
function canvasLink(raw?: string) {
  if (raw)
    try {
      const url = new URL(raw);
      if (
        url.origin === "https://merceru.instructure.com" &&
        !url.username &&
        !url.password &&
        !url.search &&
        url.pathname.startsWith("/courses/")
      )
        return url.href;
    } catch {
      /* Only keep first-party course links. */
    }
  return null;
}

export function readInbox(json: unknown) {
  const data = snapshot.parse(json);
  const sources: StudySourceRow[] = [];
  const classes: StudyCourseRow[] = [];
  const problems = [...data.warnings, ...data.archiveWarnings];
  const seen = new Set<string>();
  const labels = new Map<string, string>();
  const active = data.courses.filter(c => c.active);
  const saved = data.courses.filter(c => !c.active).concat(data.archives);
  const plans = data.plans.map(value => portablePlan(parseStudyPlan(value)));
  const stamp = {
    user_id: "local-draft",
    created_at: data.checkedAt,
    updated_at: data.checkedAt,
  };
  for (const c of [...active, ...saved]) {
    const id = "sync-" + c.id;
    if (seen.has(id)) throw Error("Duplicate course.");
    seen.add(id);
    const term = c.active ? (c.term ?? "Canvas") : c.term || "Previous term";
    const label = c.code.trim().slice(0, 120);
    const count = c.canvas.items.length + c.hedy.items.length;
    const packetCount = !c.active
      ? data.packets.filter(p => p.course === label).length
      : 0;
    const planCount = plans.filter(p => p.course === label).length;
    labels.set(
      id,
      (packetCount
        ? packetCount + (packetCount === 1 ? " packet" : " packets")
        : term) +
        (count
          ? " · " + count
          : !c.active && planCount
            ? " · Plan"
            : packetCount
              ? ""
              : " · No sources")
    );
    classes.push({
      ...stamp,
      id,
      course_name: label,
      term,
      professor: null,
      hedy_ref: null,
      canvas_ref: null,
      notes: c.name,
      archived_at: null,
    });
    for (const stage of ["hedy", "canvas"] as const) {
      const b = c[stage];
      if (b.warnings.length || b.nextCursor) {
        const last = b.checkedAt
          ? " Last checked " + new Date(b.checkedAt).toLocaleString() + "."
          : "";
        const details = b.warnings.filter(w => !data.warnings.includes(w));
        if (b.nextCursor) details.push("More items queued.");
        if (details.length)
          problems.push(
            c.code + " · " + stage + " — " + details.join(" ") + last
          );
      }
      const kinds = stage === "canvas" ? CANVAS_KINDS : HEDY_KINDS;
      const ids = new Set<string>();
      for (const item of b.items) {
        if (ids.has(item.id)) throw Error("Duplicate source.");
        ids.add(item.id);
        const kind =
          kinds.find(k => k.value === item.kind)?.value ??
          (stage === "canvas" ? "supplementary" : "lecture_capture");
        sources.push({
          ...stamp,
          id: id + ":" + stage + ":" + item.id,
          course_id: id,
          stage,
          kind,
          title: item.title,
          unit: item.unit || null,
          source_date: item.date || null,
          content: item.content || null,
          link: stage === "canvas" ? canvasLink(item.link) : null,
          external_ref: "device-inbox",
        });
      }
    }
  }
  const seeds = plans.flatMap(plan => {
    const savedCourse = data.archives.find(c => c.code === plan.course);
    return savedCourse ? [{ courseId: "sync-" + savedCourse.id, plan }] : [];
  });
  return {
    classes,
    labels,
    sources,
    seeds,
    packets: data.packets,
    problems: [...new Set(problems)],
    checkedAt: data.checkedAt,
    active: active.length,
    saved: saved.length,
    lectures: sources.filter(s => s.stage === "hedy").length,
  };
}
export type Inbox = ReturnType<typeof readInbox>;
