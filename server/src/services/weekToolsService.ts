/**
 * Week tools of the coach's board (wireframe weekly-plan): copy / apply a week, week templates, the week note,
 * and non-training events. Templates, notes and events live in app_settings (ids `wtpl-`, `wnote-`, `bevt-`).
 *
 * Matching sessions between weeks / groups: by weekday and order within the day (the first session of a Monday
 * goes to the first session of the target's Monday). A session with no match is reported, never forced.
 */
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import { getOccurrences, parseOccurrenceId, resolveOccurrence } from "./occurrenceService";
import { saveOccurrenceWorkout } from "./sessionWorkoutService";
import { weekKey } from "./publicationService";
import type { SessionOccurrence, BoardEvent, WeekTemplate, CopyWeekRequest, CopyResult, TrainingSnapshot } from "@shared/types";

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The group's own sessions of a week that can carry a workout (regular / moved, not cancelled), keyed by weekday-order. */
async function keyedSessions(groupId: string, weekStart: Date): Promise<Map<string, SessionOccurrence>> {
  const all = await getOccurrences(weekStart, addDays(weekStart, 7), { groupId });
  const mine = all
    .filter((o) => !o.personal && o.groupId === groupId && (o.status === "regular" || o.status === "moved"))
    .map((o) => ({ o, p: parseOccurrenceId(o.id) }))
    .filter((x): x is { o: SessionOccurrence; p: NonNullable<ReturnType<typeof parseOccurrenceId>> } => !!x.p)
    .sort((a, b) => a.p.date.getTime() - b.p.date.getTime() || a.p.slotIndex - b.p.slotIndex);
  const rank = new Map<number, number>();
  const out = new Map<string, SessionOccurrence>();
  for (const { o, p } of mine) {
    const day = p.date.getDay();
    const r = rank.get(day) ?? 0;
    rank.set(day, r + 1);
    out.set(`${day}-${r}`, o);
  }
  return out;
}

/** Scale the volume of a workout (distance / duration of every step and the total), reps stay. */
export function scaleTraining(t: any, factor: number): any {
  if (!factor || factor === 1) return t;
  const round = (n: number) => Math.max(1, Math.round(n / 5) * 5 || Math.round(n));
  return {
    ...t,
    duration: typeof t.duration === "number" ? Math.round(t.duration * factor) : t.duration,
    steps: (t.steps ?? []).map((s: any) => ({
      ...s,
      distance: typeof s.distance === "number" ? round(s.distance * factor) : s.distance,
      duration: typeof s.duration === "number" ? Math.round(s.duration * factor * 10) / 10 : s.duration,
    })),
    notes: t.notes,
  };
}

async function applyItems(groupId: string, weekStart: Date, items: { key: string; training: any }[], overwrite: boolean, result: CopyResult) {
  const targets = await keyedSessions(groupId, weekStart);
  for (const it of items) {
    const target = targets.get(it.key);
    if (!target) {
      result.unmatched++;
      continue;
    }
    if (target.plannedTraining && !overwrite) {
      result.skippedExisting++;
      continue;
    }
    const occ = await resolveOccurrence(target.id);
    if (!occ) {
      result.unmatched++;
      continue;
    }
    await saveOccurrenceWorkout({ occurrenceId: target.id, groupId, start: occ.start, end: occ.end, training: it.training });
    result.written++;
  }
}

const itemsOf = (sessions: Map<string, SessionOccurrence>) =>
  [...sessions.entries()].filter(([, o]) => !!o.plannedTraining).map(([key, o]) => ({ key, training: o.plannedTraining as TrainingSnapshot }));

/** Copy one group's week into following weeks of the same group and / or the same week of other groups. */
export async function copyWeek(req: CopyWeekRequest, weekStart: Date): Promise<CopyResult> {
  const result: CopyResult = { written: 0, skippedExisting: 0, unmatched: 0 };
  const items = itemsOf(await keyedSessions(req.groupId, weekStart));
  for (let w = 1; w <= Math.min(req.weeksAhead, 26); w++) await applyItems(req.groupId, addDays(weekStart, 7 * w), items, req.overwrite, result);
  const factor = req.scalePercent / 100;
  for (const gid of req.otherGroupIds) {
    if (gid === req.groupId) continue;
    await applyItems(gid, weekStart, items.map((i) => ({ key: i.key, training: scaleTraining(i.training, factor) })), req.overwrite, result);
  }
  return result;
}

// ---- templates ----
export async function listTemplates(): Promise<WeekTemplate[]> {
  return ((await listDocs("app_settings")) as any[]).filter((s) => typeof s.id === "string" && s.id.startsWith("wtpl-")).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveTemplate(name: string, groupId: string, weekStart: Date): Promise<WeekTemplate | null> {
  const items = itemsOf(await keyedSessions(groupId, weekStart)).map(({ key, training }) => {
    const [day, order] = key.split("-").map(Number);
    return { dayOfWeek: day, order, training };
  });
  if (!items.length) return null;
  const group: any = await getDoc("groups", groupId);
  const tpl: WeekTemplate = { id: `wtpl-${crypto.randomUUID()}`, name, sport: group?.sport, createdAt: new Date().toISOString(), items };
  await upsertDoc("app_settings", tpl.id, tpl);
  return tpl;
}

export async function applyTemplate(templateId: string, groupId: string, weekStart: Date, overwrite: boolean): Promise<CopyResult | null> {
  const tpl = (await getDoc("app_settings", templateId)) as WeekTemplate | null;
  if (!tpl || !templateId.startsWith("wtpl-")) return null;
  const result: CopyResult = { written: 0, skippedExisting: 0, unmatched: 0 };
  await applyItems(groupId, weekStart, tpl.items.map((i) => ({ key: `${i.dayOfWeek}-${i.order}`, training: i.training })), overwrite, result);
  return result;
}

export const deleteTemplate = async (id: string) => {
  if (!id.startsWith("wtpl-")) return;
  await deleteDoc("app_settings", id);
};

// ---- week note (shown on the board; the athlete side will show it after publishing) ----
export const noteId = (groupId: string, weekStart: string) => `wnote-${groupId}-${weekStart}`;

export async function getNote(groupId: string, weekStart: Date): Promise<string> {
  const d: any = await getDoc("app_settings", noteId(groupId, weekKey(weekStart)));
  return d?.text ?? "";
}

export async function setNote(groupId: string, weekStart: Date, text: string): Promise<string> {
  const id = noteId(groupId, weekKey(weekStart));
  if (!text.trim()) await deleteDoc("app_settings", id);
  else await upsertDoc("app_settings", id, { id, groupId, weekStart: weekKey(weekStart), text: text.trim().slice(0, 2000) });
  return text.trim();
}

// ---- events ----
export async function listEvents(from: Date, to: Date): Promise<BoardEvent[]> {
  return ((await listDocs("app_settings")) as any[])
    .filter((s) => typeof s.id === "string" && s.id.startsWith("bevt-"))
    .filter((e: BoardEvent) => new Date(e.startTime) < to && new Date(e.endTime) > from)
    .sort((a: BoardEvent, b: BoardEvent) => a.startTime.localeCompare(b.startTime));
}

export async function saveEvent(input: Partial<BoardEvent>, id?: string): Promise<BoardEvent> {
  const existing = id ? ((await getDoc("app_settings", id)) as BoardEvent | null) : null;
  const ev: BoardEvent = {
    id: existing?.id ?? `bevt-${crypto.randomUUID()}`,
    type: input.type?.trim() || "other",
    title: String(input.title ?? "").trim(),
    startTime: String(input.startTime),
    endTime: String(input.endTime),
    groupIds: Array.isArray(input.groupIds) ? input.groupIds.map(String) : [],
    athleteIds: Array.isArray(input.athleteIds) ? input.athleteIds.map(String) : [],
    instructorId: input.instructorId || undefined,
    note: input.note?.trim() || undefined,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await upsertDoc("app_settings", ev.id, ev);
  return ev;
}

export const deleteEvent = async (id: string) => {
  if (!id.startsWith("bevt-")) return;
  await deleteDoc("app_settings", id);
};
