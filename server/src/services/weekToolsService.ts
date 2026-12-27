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
import { emptySplit, saveSplit, sportsOf } from "./splitService";
import { weekKey } from "./publicationService";
import type { SessionOccurrence, SessionException, SessionSplit, BoardEvent, WeekTemplate, CopyWeekRequest, CopyPreviousRequest, CopyResult, TrainingSnapshot, TrainingType } from "@shared/types";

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

// ---- copy from last week ----
/** the same wall-clock time one week later (setDate keeps the hour across a DST change) */
const weekLater = (iso: string) => {
  const d = new Date(iso);
  d.setDate(d.getDate() + 7);
  return d;
};

/** a session already has something written: a workout or a level's own workout */
const hasContent = (o: SessionOccurrence) => !!o.plannedTraining || !!o.split?.variants?.length;

/**
 * The part of a session's split that is about its content (levels' workouts, lanes, place) comes from the source;
 * what belongs to the date (who comes, one-time moves, substitute coaches) stays as the target has it.
 */
function mergedSplit(src: SessionSplit | undefined, target: SessionSplit | undefined, targetId: string): SessionSplit | null {
  if (!src && !target) return null;
  const base = target ?? emptySplit(targetId);
  const srcPlace = !!(src?.place || src?.facilityId);
  return {
    ...base,
    id: targetId,
    facilityId: srcPlace ? src?.facilityId : base.facilityId,
    place: srcPlace ? src?.place : base.place,
    perLane: src?.perLane,
    lanes: src?.lanes,
    variants: src?.variants ?? [],
  };
}

/** regular / moved group sessions of the week, keyed by group, weekday and order within the day (as keyedSessions) */
function keyedRegular(list: SessionOccurrence[], weekStart: Date): Map<string, SessionOccurrence> {
  const weekEnd = addDays(weekStart, 7);
  const mine = list
    .filter((o) => !o.personal && (o.status === "regular" || o.status === "moved"))
    .map((o) => ({ o, p: parseOccurrenceId(o.id) }))
    .filter((x): x is { o: SessionOccurrence; p: NonNullable<ReturnType<typeof parseOccurrenceId>> } => !!x.p && x.p.date >= weekStart && x.p.date < weekEnd)
    .sort((a, b) => a.p.date.getTime() - b.p.date.getTime() || a.p.slotIndex - b.p.slotIndex);
  const rank = new Map<string, number>();
  const out = new Map<string, SessionOccurrence>();
  for (const { o, p } of mine) {
    const day = `${o.groupId}|${p.date.getDay()}`;
    const r = rank.get(day) ?? 0;
    rank.set(day, r + 1);
    out.set(`${day}-${r}`, o);
  }
  return out;
}

/**
 * Copy the week before `weekStart` into it (the board's "copy from last week"). For a group (or every group when
 * none is given): each regular session's workout, levels / lanes and place go to the session on the same weekday and
 * order this week, and the one-time sessions are created again a week later. For an athlete: their personal sessions.
 * Not copied: cancellations, who comes on which day, substitute coaches, athlete adaptations, attendance and feedback.
 * A target that already has a workout is kept unless `overwrite`; running it twice does not create sessions twice.
 * mode "structure": only the one-time / personal sessions are created again, empty, with their time and sport.
 */
export async function copyPreviousWeek(req: CopyPreviousRequest, weekStart: Date): Promise<CopyResult> {
  const result: CopyResult = { written: 0, created: 0, skippedExisting: 0, unmatched: 0, source: 0 };
  const structure = req.mode === "structure";
  const opts = req.athleteId ? { athleteId: req.athleteId } : req.groupId ? { groupId: req.groupId } : {};
  const [prev, cur] = await Promise.all([getOccurrences(addDays(weekStart, -7), weekStart, opts), getOccurrences(weekStart, addDays(weekStart, 7), opts)]);

  // an athlete's view also shows their groups' sessions: those belong to the group, only the personal ones are copied
  const ours = (o: SessionOccurrence) => (req.athleteId ? !!o.personal && o.athleteId === req.athleteId : !o.personal && (!req.groupId || o.groupId === req.groupId));

  const write = async (src: SessionOccurrence, target: { id: string; startTime: string; endTime: string; split?: SessionSplit }) => {
    if (req.dryRun) return;
    const start = new Date(target.startTime);
    const end = new Date(target.endTime);
    if (src.plannedTraining) {
      await saveOccurrenceWorkout({ occurrenceId: target.id, groupId: src.personal ? null : src.groupId, athleteId: src.personal ? src.athleteId : null, start, end, training: src.plannedTraining });
    }
    const split = mergedSplit(src.split, target.split, target.id);
    if (split) await saveSplit(split);
  };

  const into = async (src: SessionOccurrence, target: SessionOccurrence) => {
    if (hasContent(target) && !req.overwrite) result.skippedExisting++;
    else {
      await write(src, target);
      result.written++;
    }
  };

  // structure only: the regular sessions are already this week's (from the group's schedule), nothing goes into them
  if (structure && !req.athleteId) result.regular = keyedRegular(cur.filter(ours), weekStart).size;

  // ---- regular group sessions: by weekday and order within the day ----
  if (!req.athleteId && !structure) {
    const targets = keyedRegular(cur.filter(ours), weekStart);
    for (const [key, src] of keyedRegular(prev.filter(ours), addDays(weekStart, -7))) {
      if (!hasContent(src)) continue;
      result.source!++;
      const target = targets.get(key);
      if (!target) result.unmatched++;
      else await into(src, target);
    }
  }

  // ---- one-time sessions: again a week later (or into the copy made by an earlier run) ----
  const extrasNow = cur.filter((o) => o.status === "extra" && ours(o));
  for (const src of prev.filter((o) => o.status === "extra" && ours(o) && o.id.startsWith("extra-"))) {
    const start = weekLater(src.startTime);
    if (start < weekStart || start >= addDays(weekStart, 7)) continue;
    result.source!++;
    const same = extrasNow.find((o) => o.groupId === src.groupId && o.athleteId === src.athleteId && new Date(o.startTime).getTime() === start.getTime());
    if (same) {
      if (structure) result.already = (result.already ?? 0) + 1;
      else await into(src, same);
      continue;
    }
    // structure only: the session keeps its sport, also when only its workout said it
    const sports = src.sports?.length ? src.sports : structure ? ([...sportsOf(src.plannedTraining)] as TrainingType[]) : undefined;
    const end = weekLater(src.endTime);
    if (!req.dryRun) {
      const copy: SessionException = {
        id: `extra-${crypto.randomUUID()}`,
        kind: "extra",
        groupId: src.personal ? undefined : src.groupId,
        athleteId: src.personal ? src.athleteId : undefined,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        title: src.title,
        timeOfDay: src.personal ? src.timeOfDay : undefined,
        sports: sports?.length ? sports : undefined,
        createdAt: new Date().toISOString(),
      };
      await upsertDoc("session_exceptions", copy.id, copy);
      if (!structure) await write(src, { id: copy.id, startTime: copy.startTime!, endTime: copy.endTime! });
    }
    result.created!++;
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
