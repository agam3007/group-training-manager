/**
 * Season plan <-> the rest of the system (doc 18 step 5).
 *  - owner resolution: a program points at a group / athlete by id (set here from the name for old data)
 *  - macro events are mirrored into goal_events (one entity for races / tests / camps)
 *  - the week context the board shows ("week 12 of 24 · Build · target 6.5 h")
 * Nothing here changes how programs, meso blocks, planned weeks or scheduled workouts are stored.
 */
import { listDocs, getDoc, upsertDoc, deleteDoc, query, getTenantId } from "../db";
import { daysUntil } from "./goalService";
import type { Program, ProgramMesoBlock, PlannedWeek, ScheduledWorkout, ProgramWeekContext, ProgramWeekMark, GoalEvent, MacroEvent } from "@shared/types";

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
export function mondayOf(d: Date): Date {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

/** Who a program belongs to: by id, or (old data) by the chosen name. */
export async function resolveOwner(program: Program): Promise<{ ownerType: "group" | "athlete"; ownerId: string } | null> {
  const ownerType = program.assigneeType === "Group" ? "group" : "athlete";
  if (program.assigneeId && (await getDoc(ownerType === "group" ? "groups" : "athletes", program.assigneeId))) {
    return { ownerType, ownerId: program.assigneeId };
  }
  const docs = (await listDocs(ownerType === "group" ? "groups" : "athletes")) as any[];
  const found = docs.find((d) => d.name === program.assigneeName);
  return found ? { ownerType, ownerId: found.id } : null;
}

/** Calendar date of a macro event: an ISO date, or "Week N, Day D" counted from the program start. */
function macroDate(ev: MacroEvent, program: Program): string | null {
  if (ISO_DAY.test(ev.date ?? "")) return ev.date.slice(0, 10);
  const m = /Week\s*(\d+),\s*Day\s*(\d+)/i.exec(ev.date ?? "");
  if (m && program.startDate && ISO_DAY.test(program.startDate)) {
    const d = mondayOf(parseDay(program.startDate));
    d.setDate(d.getDate() + (Number(m[1]) - 1) * 7 + (Number(m[2]) - 1));
    return ymd(d);
  }
  return null;
}

const KIND: Record<string, { kind: GoalEvent["kind"]; priority?: GoalEvent["priority"] }> = {
  "A-Race": { kind: "race", priority: "A" },
  "B-Race": { kind: "race", priority: "B" },
  "C-Race": { kind: "race", priority: "C" },
  Test: { kind: "test" },
  "Training Camp": { kind: "camp" },
};
const SPORT: Record<string, GoalEvent["sport"]> = { Triathlon: "triathlon", Running: "run", Swimming: "swim", Cycling: "bike" };

/**
 * Mirror a program's macro events into goal_events (id `macro-<eventId>`), keep what the coach already
 * added there (plan / review stay), and remove mirrors of events that no longer exist in the program.
 * Never throws: saving a program must not depend on this.
 */
export async function syncProgramGoals(program: Program): Promise<{ written: number; skipped: number }> {
  let written = 0;
  let skipped = 0;
  try {
    const owner = await resolveOwner(program);
    const keep = new Set<string>();
    for (const ev of program.macroEvents ?? []) {
      const date = macroDate(ev, program);
      const type = KIND[ev.type];
      if (!owner || !date || !type) {
        skipped++;
        continue;
      }
      const id = `macro-${ev.id}`;
      keep.add(id);
      const existing = (await getDoc("goal_events", id)) as GoalEvent | null;
      const end = ev.endDate && ISO_DAY.test(ev.endDate) && ev.endDate.slice(0, 10) !== date ? ev.endDate.slice(0, 10) : undefined;
      const goal: GoalEvent = {
        ...(existing ?? {}),
        id,
        kind: type.kind,
        priority: type.priority,
        title: ev.name,
        date,
        endDate: end,
        sport: SPORT[program.sport],
        location: ev.location || undefined,
        notes: ev.notes || undefined,
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        programId: program.id,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      await upsertDoc("goal_events", id, goal);
      written++;
    }
    for (const g of (await listDocs("goal_events")) as GoalEvent[]) {
      if (g.programId === program.id && g.id.startsWith("macro-") && !keep.has(g.id)) await deleteDoc("goal_events", g.id);
    }
  } catch {
    /* the program is saved either way */
  }
  return { written, skipped };
}

/** Set `assigneeId` from the chosen name (kept next to the name; old programs keep working without it). */
export async function withAssigneeId<T extends Program>(program: T): Promise<T> {
  const owner = await resolveOwner(program);
  return owner ? { ...program, assigneeId: owner.ownerId } : program;
}

const manualFormat = (focus?: string) => {
  const f = (focus ?? "").trim().toLowerCase();
  return ({ base: "Base", build: "Build", peak: "Peak", taper: "Taper", deload: "Deload" } as Record<string, string>)[f] ?? null;
};
const autoDeload = (pattern: string, indexInBlock: number) => {
  const n = indexInBlock + 1;
  return pattern === "2:1" ? n % 3 === 0 : pattern === "3:1" ? n % 4 === 0 : false;
};

async function contextFor(program: Program, ownerType: "group" | "athlete", ownerId: string, date: Date, viaGroup: boolean, now: Date): Promise<ProgramWeekContext | null> {
  if (!program.startDate || !ISO_DAY.test(program.startDate)) return null; // week-count programs have no calendar yet
  const start = mondayOf(parseDay(program.startDate));
  const n = Math.round((mondayOf(date).getTime() - start.getTime()) / (7 * DAY_MS)) + 1;
  const [blocks, weeks] = await Promise.all([listDocs("meso_blocks") as Promise<ProgramMesoBlock[]>, listDocs("planned_weeks") as Promise<PlannedWeek[]>]);
  const mine = blocks.filter((b) => b.programId === program.id).sort((a, b) => a.order - b.order || a.startWeekNumber - b.startWeekNumber);
  const total = mine.reduce((m, b) => Math.max(m, b.startWeekNumber + b.durationWeeks - 1), 0);
  if (n < 1 || n > total) return null;
  const block = mine.find((b) => n >= b.startWeekNumber && n < b.startWeekNumber + b.durationWeeks);
  if (!block) return null;
  const week = weeks.find((w) => w.mesoBlockId === block.id && w.weekNumber === n);
  const manual = manualFormat(week?.focus);

  // upcoming races / tests / camps of the owner (an athlete also has the ones of their group)
  const goals = (await listDocs("goal_events")) as GoalEvent[];
  let ownerIds = [ownerId];
  if (ownerType === "athlete") {
    const tenantId = await getTenantId();
    const rows = await query<{ group_id: string }>(`SELECT group_id FROM athlete_groups WHERE tenant_id = $1 AND athlete_id = $2 AND left_at IS NULL`, [tenantId, ownerId]);
    ownerIds = [ownerId, ...rows.map((r) => r.group_id)];
  }
  const anchors = goals
    .filter((g) => ownerIds.includes(g.ownerId) && g.kind !== "goal" && daysUntil(g.endDate ?? g.date, now) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3)
    .map((g) => ({ id: g.id, title: g.title, kind: g.kind, priority: g.priority, date: g.date, daysLeft: daysUntil(g.date, now) }));

  // the plan's empty slots of this week (a scheduled workout without content) = the week skeleton
  const scheduled = (await listDocs("scheduled_workouts")) as ScheduledWorkout[];
  const skeleton = scheduled
    .filter((w) => w.programId === program.id && w.weekNumber === n && !w.workoutLibraryId && !w.trainingSnapshot)
    .map((w) => {
      const d = new Date(start);
      d.setDate(d.getDate() + (n - 1) * 7 + (w.dayOfWeek - 1));
      return { id: w.id, date: ymd(d), dayOfWeek: w.dayOfWeek, sport: w.sport, plannedMinutes: w.plannedMinutes, focus: w.focus };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  // the plan weeks around this one: phase, target and race (the season strip)
  const priorityRank = { A: 3, B: 2, C: 1 } as const;
  const describe = (k: number): ProgramWeekContext["strip"][number] | null => {
    const b = mine.find((x) => k >= x.startWeekNumber && k < x.startWeekNumber + x.durationWeeks);
    if (!b) return null;
    const w = weeks.find((x) => x.mesoBlockId === b.id && x.weekNumber === k);
    const m = manualFormat(w?.focus);
    const monday = new Date(start);
    monday.setDate(monday.getDate() + (k - 1) * 7);
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    const races = goals.filter((g) => ownerIds.includes(g.ownerId) && g.kind === "race" && g.date >= ymd(monday) && g.date <= ymd(sunday));
    const top = races.sort((a, b2) => (priorityRank[b2.priority ?? "C"] ?? 0) - (priorityRank[a.priority ?? "C"] ?? 0))[0];
    return {
      weekNumber: k,
      monday: ymd(monday),
      phase: m && m !== "Deload" ? m : b.name,
      deload: m ? m === "Deload" : autoDeload(b.loadingPattern, k - b.startWeekNumber),
      deloadSports: w?.deloadSports?.length ? w.deloadSports : undefined,
      targetVolumeHours: w?.targetVolumeHours,
      race: top?.priority,
      state: k < n ? "done" : k === n ? "current" : "planned",
    };
  };
  const strip = [];
  for (let k = Math.max(1, n - 3); k <= Math.min(total, n + 3); k++) {
    const d = describe(k);
    if (d) strip.push(d);
  }

  return {
    programId: program.id,
    programName: program.name,
    mainGoal: program.mainGoal,
    ownerType,
    ownerId,
    viaGroup: viaGroup || undefined,
    weekNumber: n,
    totalWeeks: total,
    phase: manual && manual !== "Deload" ? manual : block.name,
    blockName: block.name,
    loadingPattern: block.loadingPattern,
    deload: manual ? manual === "Deload" : autoDeload(block.loadingPattern, n - block.startWeekNumber),
    deloadSports: week?.deloadSports?.length ? week.deloadSports : undefined,
    targetVolumeHours: week?.targetVolumeHours,
    targetDistribution: week?.targetDistribution,
    focus: week?.focus,
    anchors,
    strip,
    weekItems: scheduled.filter((w) => w.programId === program.id && w.weekNumber === n).length,
    skeleton,
  };
}

/** The programs that apply to a group / athlete (an athlete also follows their group's plans). */
async function programsOf(ownerType: "group" | "athlete", ownerId: string) {
  const programs = (await listDocs("programs")) as Program[];
  let groupIds: string[] = [];
  if (ownerType === "athlete") {
    const tenantId = await getTenantId();
    const rows = await query<{ group_id: string }>(`SELECT group_id FROM athlete_groups WHERE tenant_id = $1 AND athlete_id = $2 AND left_at IS NULL`, [tenantId, ownerId]);
    groupIds = rows.map((r) => r.group_id);
  }
  const out: { program: Program; ownerType: "group" | "athlete"; ownerId: string; viaGroup: boolean }[] = [];
  for (const p of programs) {
    const owner = await resolveOwner(p);
    if (!owner) continue;
    const direct = owner.ownerType === ownerType && owner.ownerId === ownerId;
    const viaGroup = ownerType === "athlete" && owner.ownerType === "group" && groupIds.includes(owner.ownerId);
    if (direct || viaGroup) out.push({ program: p, ownerType: owner.ownerType, ownerId: owner.ownerId, viaGroup });
  }
  return out;
}

/** The plans that apply to a group / athlete in the week of `date` (an athlete also follows their group's plan). */
export async function getWeekContexts(ownerType: "group" | "athlete", ownerId: string, date: Date, now = new Date()): Promise<ProgramWeekContext[]> {
  const out: ProgramWeekContext[] = [];
  for (const o of await programsOf(ownerType, ownerId)) {
    const c = await contextFor(o.program, o.ownerType, o.ownerId, date, o.viaGroup, now);
    if (c) out.push(c);
  }
  return out;
}

/** Phase and deload of every calendar week from `from` to `to` (Mondays), for the rows of the board's weeks view. */
export async function getWeekMarks(ownerType: "group" | "athlete", ownerId: string, from: Date, to: Date): Promise<ProgramWeekMark[]> {
  const mine = await programsOf(ownerType, ownerId);
  if (!mine.length) return [];
  const [blocks, weeks] = await Promise.all([listDocs("meso_blocks") as Promise<ProgramMesoBlock[]>, listDocs("planned_weeks") as Promise<PlannedWeek[]>]);
  const out: ProgramWeekMark[] = [];
  for (const { program } of mine) {
    if (!program.startDate || !ISO_DAY.test(program.startDate)) continue;
    const start = mondayOf(parseDay(program.startDate));
    const own = blocks.filter((b) => b.programId === program.id);
    for (let m = mondayOf(from); m <= to; m = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 7)) {
      const n = Math.round((m.getTime() - start.getTime()) / (7 * DAY_MS)) + 1;
      const b = own.find((x) => n >= x.startWeekNumber && n < x.startWeekNumber + x.durationWeeks);
      if (!b) continue;
      const w = weeks.find((x) => x.mesoBlockId === b.id && x.weekNumber === n);
      const f = manualFormat(w?.focus);
      out.push({
        monday: ymd(m),
        programId: program.id,
        weekNumber: n,
        phase: f && f !== "Deload" ? f : b.name,
        deload: f ? f === "Deload" : autoDeload(b.loadingPattern, n - b.startWeekNumber),
        deloadSports: w?.deloadSports?.length ? w.deloadSports : undefined,
      });
    }
  }
  return out;
}
