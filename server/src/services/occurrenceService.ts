/**
 * Group session occurrences (doc 18 — single source for the board).
 *
 * Expands each group's recurring schedule into dated occurrences with a STABLE id
 * (`group-<groupId>-<YYYYMMDD>-<slotIndex>`, the same id the dashboard and attendance use),
 * then applies one-time exceptions (cancel / move) and adds extra one-off sessions.
 * Weekday convention: `TrainingTime.day` = Date.getDay() (0 = Sunday).
 */
import { listDocs, query, getTenantId } from "../db";
import { attends, variantFor } from "./splitService";
import { withStaffNames } from "./staffNames";
import type { SessionOccurrence, SessionSplit, SessionException, SessionAthletePlan, SessionReport, CalendarEvent, DeviceActivity, TestRun, WatchEvent } from "@shared/types";

const DAY_MS = 24 * 60 * 60 * 1000;
// a move can pull an occurrence in from outside the requested range
const MOVE_PADDING_DAYS = 14;

export function dateKey(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

export function occurrenceId(groupId: string, d: Date, slotIndex: number): string {
  return `group-${groupId}-${dateKey(d)}-${slotIndex}`;
}

/** Inverse of occurrenceId; null if the id is not a group occurrence id. */
export function parseOccurrenceId(id: string): { groupId: string; date: Date; slotIndex: number } | null {
  const m = /^group-(.+)-(\d{4})(\d{2})(\d{2})-(\d+)$/.exec(id);
  if (!m) return null;
  return {
    groupId: m[1],
    date: new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4])),
    slotIndex: Number(m[5]),
  };
}

function atTime(day: Date, hour: number, min: number): Date {
  const d = new Date(day);
  d.setHours(hour, min, 0, 0);
  return d;
}

/** The slot a stable id points to, with its start/end on that date — or null if the schedule no longer has it. */
export async function resolveOccurrence(id: string) {
  const parsed = parseOccurrenceId(id);
  if (!parsed) return null;
  const group = (await listDocs("groups")).find((g: any) => g.id === parsed.groupId);
  const slot = group?.schedule?.[parsed.slotIndex];
  if (!group || !slot || slot.day !== parsed.date.getDay()) return null;
  return {
    group,
    start: atTime(parsed.date, slot.start.hour, slot.start.min),
    end: atTime(parsed.date, slot.end.hour, slot.end.min),
  };
}

export interface OccurrenceFilter {
  groupId?: string;
  /** athlete view: sessions of the groups the athlete belonged to on that date + their own sessions */
  athleteId?: string;
  /** also list sessions missed in the range and postponed out of it (marked `postponedOut`), for the board's placeholders */
  includePostponed?: boolean;
}

/**
 * A session moved once its time had passed was missed and postponed: it keeps the time it was missed at. Moving it again
 * keeps that time; moving it back to (or before) that time makes it a plain session again. A session with no exact hour
 * (`untimed`) is missed only once its day has ended.
 */
export function postponedAfterMove(prev: { start: Date; end: Date; untimed?: boolean; postponedFrom?: string }, newStart: Date, now = new Date()): string | undefined {
  if (prev.postponedFrom) return newStart > new Date(prev.postponedFrom) ? prev.postponedFrom : undefined;
  const end = prev.untimed ? new Date(prev.start.getFullYear(), prev.start.getMonth(), prev.start.getDate() + 1) : prev.end;
  return now >= end && newStart > prev.start ? prev.start.toISOString() : undefined;
}

export async function getOccurrences(rangeStart: Date, rangeEnd: Date, filter: OccurrenceFilter = {}): Promise<SessionOccurrence[]> {
  const { groupId, athleteId, includePostponed } = filter;
  // a session missed in the range and postponed to a date outside it: listed (marked) only when asked for
  const postponedOut = (pf: string | undefined) => !!includePostponed && !!pf && new Date(pf) >= rangeStart && new Date(pf) < rangeEnd;
  const [groups, exceptions, assignments, trainings, attendances, staffDocs, planDocs, athleteDocs, reportDocs, settingDocs, splitDocs, watchDocs, deviceDocs, runDocs] = await Promise.all([
    listDocs("groups").then(withStaffNames),
    listDocs("session_exceptions") as Promise<SessionException[]>,
    listDocs("training_assignments"),
    listDocs("trainings"),
    listDocs("attendances"),
    listDocs("staff"),
    listDocs("session_athlete_plans") as Promise<SessionAthletePlan[]>,
    listDocs("athletes"),
    listDocs("session_reports") as Promise<SessionReport[]>,
    listDocs("app_settings") as Promise<any[]>,
    listDocs("session_splits") as Promise<SessionSplit[]>,
    athleteId ? (listDocs("watch_events") as Promise<WatchEvent[]>) : Promise.resolve([] as WatchEvent[]),
    listDocs("device_activities") as Promise<DeviceActivity[]>,
    listDocs("test_runs") as Promise<TestRun[]>,
  ]);
  const reportById = new Map<string, SessionReport>(reportDocs.map((r) => [r.id, r]));
  const splitById = new Map<string, SessionSplit>(splitDocs.map((x) => [x.id, x]));
  const myVariantOf = (occId: string, group: any, training: any, slotSports?: string[]) => {
    if (!athleteId) return undefined;
    const v = variantFor(group, splitById.get(occId), training, athleteId, slotSports);
    if (!v) return undefined;
    return {
      divisionId: v.division.id,
      subgroupId: v.subgroup.id,
      subgroupName: v.subgroup.name,
      lanes: v.lanes,
      mode: v.variant?.mode ?? ("inherit" as const),
      scale: v.variant?.scale,
      note: v.variant?.note,
      training: v.variant?.training,
    };
  };

  const athleteName = new Map<string, string>(athleteDocs.map((a: any) => [a.id, a.name]));

  // feedback after a session, by occurrence id: the coach's rating of the workout, and each athlete's own (status, RPE, note)
  const coachFbByOcc = new Map<string, NonNullable<SessionOccurrence["coachFeedback"]>>();
  const feedbackByOcc = new Map<string, NonNullable<SessionOccurrence["athleteFeedback"]>>();
  for (const s of settingDocs) {
    if (typeof s.id === "string" && s.id.startsWith("wfb-")) coachFbByOcc.set(s.occurrenceId, { rating: s.rating, tags: s.tags ?? [], note: s.note });
    if (typeof s.id !== "string" || !s.id.startsWith("afb-") || !s.feedback) continue;
    feedbackByOcc.set(s.occurrenceId, [
      ...(feedbackByOcc.get(s.occurrenceId) ?? []),
      { athleteId: s.athleteId, athleteName: athleteName.get(s.athleteId) ?? "", status: s.feedback.status, rpe: s.feedback.rpe, note: s.feedback.note, performed: s.feedback.performed },
    ]);
  }
  // what the athletes' watches recorded, on the sessions they were matched to
  for (const d of deviceDocs) {
    if (!d.occurrenceId || d.ignored) continue;
    const list = feedbackByOcc.get(d.occurrenceId) ?? [];
    const own = list.find((f) => f.athleteId === d.athleteId);
    if (own) own.device = d;
    else feedbackByOcc.set(d.occurrenceId, [...list, { athleteId: d.athleteId, athleteName: athleteName.get(d.athleteId) ?? "", device: d }]);
  }
  // athlete view: the sessions on the athlete's watch
  const sentAt = new Map<string, string>();
  for (const w of watchDocs) if (w.athleteId === athleteId) sentAt.set(w.occurrenceId, w.sentAt);

  const plansByOcc = new Map<string, SessionAthletePlan[]>();
  for (const p of planDocs) plansByOcc.set(p.occurrenceId, [...(plansByOcc.get(p.occurrenceId) ?? []), p]);

  // athlete view: membership periods (history kept: an athlete may have moved groups)
  let periods: { groupId: string; from: number; to: number }[] = [];
  if (athleteId) {
    const tenantId = await getTenantId();
    const rows = await query(
      `SELECT group_id, joined_at, left_at FROM athlete_groups WHERE tenant_id = $1 AND athlete_id = $2`,
      [tenantId, athleteId]
    );
    periods = rows.map((r: any) => ({
      groupId: r.group_id,
      from: new Date(r.joined_at).getTime(),
      to: r.left_at ? new Date(r.left_at).getTime() : Infinity,
    }));
  }
  const wasMember = (gid: string, day: Date) => {
    const dayStart = day.getTime();
    const dayEnd = dayStart + DAY_MS;
    return periods.some((p) => p.groupId === gid && p.from < dayEnd && p.to >= dayStart);
  };

  // staff whose group assignment covers a session (same rule as the staff hours summary)
  const localDay = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const staffFor = (gid: string, day: Date, slotIndex: number | null): SessionOccurrence["staff"] => {
    const key = localDay(day);
    const out: NonNullable<SessionOccurrence["staff"]> = [];
    for (const s of staffDocs as any[]) {
      if (s.active === false) continue;
      const a = (s.assignments ?? []).find(
        (x: any) =>
          x.groupId === gid &&
          key >= x.from &&
          (!x.to || key <= x.to) &&
          (!x.slots || slotIndex === null || x.slots.includes(slotIndex))
      );
      if (a) out.push({ id: s.id, name: s.name, role: a.role });
    }
    return out;
  };

  // a substitute for one session (SessionSplit.coachId) stands in for its main coach
  const staffNames = new Map<string, string>((staffDocs as any[]).map((s) => [s.id, s.name]));
  const withSubstitute = (staff: SessionOccurrence["staff"], split: SessionSplit | undefined): SessionOccurrence["staff"] => {
    const id = split?.coachId;
    if (!id || !staffNames.has(id)) return staff;
    const list = staff ?? [];
    const main = list.find((x) => x.role === "responsible") ?? list.find((x) => x.role === "instructor");
    const sub = { id, name: staffNames.get(id)!, role: main?.role ?? ("responsible" as const), substitute: true, replaces: main && main.id !== id ? main.name : undefined };
    return [sub, ...list.filter((x) => x !== main && x.id !== id)];
  };

  const scoped = groupId ? groups.filter((g: any) => g.id === groupId) : groups;
  const adaptationsOf = (occId: string) =>
    (plansByOcc.get(occId) ?? []).map((p) => ({
      athleteId: p.athleteId,
      athleteName: athleteName.get(p.athleteId) ?? "",
      mode: p.mode,
      scale: p.scale,
      note: p.note,
      trainingTitle: p.training?.title,
    }));
  const excById = new Map(exceptions.map((e) => [e.id, e]));
  const attended = new Set(attendances.map((a: any) => a.eventId));
  const groupById = new Map(groups.map((g: any) => [g.id, g]));

  // a workout written for this exact session wins over the day-based guess below
  const assignedTo = new Map<string, any>();
  for (const a of assignments as any[]) if (a.occurrenceId) assignedTo.set(a.occurrenceId, a);

  const plannedFor = (occId: string, gid: string, dayStart: Date, slotStart: Date, fallbackTrainingId?: string) => {
    const exact = assignedTo.get(occId);
    if (exact) return exact.trainingSnapshot ?? trainings.find((t: any) => t.id === exact.trainingId);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    // only old calendar assignments (no occurrenceId) are matched by day: a workout written for one session
    // belongs to that session alone and must never show on the group's other sessions that day
    const planned = assignments
      .filter((a: any) => {
        if (a.occurrenceId || a.groupId !== gid || !a.startTime) return false;
        const s = new Date(a.startTime);
        return s >= dayStart && s < dayEnd;
      })
      .sort(
        (a: any, b: any) =>
          Math.abs(new Date(a.startTime).getTime() - slotStart.getTime()) -
          Math.abs(new Date(b.startTime).getTime() - slotStart.getTime())
      )[0];
    return (
      planned?.trainingSnapshot ??
      trainings.find((t: any) => t.id === (planned?.trainingId ?? fallbackTrainingId))
    );
  };

  const out: SessionOccurrence[] = [];

  // ---- recurring occurrences (+ cancel / move) ----
  const first = new Date(rangeStart.getTime() - MOVE_PADDING_DAYS * DAY_MS);
  first.setHours(0, 0, 0, 0);
  const last = new Date(rangeEnd.getTime() + MOVE_PADDING_DAYS * DAY_MS);

  for (const group of scoped as any[]) {
    const slots: any[] = Array.isArray(group.schedule) ? group.schedule : [];
    if (!slots.length) continue;
    // step by calendar date, not by 24h: a DST change would otherwise repeat a day forever
    for (let day = new Date(first); day <= last; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
      slots.forEach((slot, slotIndex) => {
        if (slot.day !== day.getDay()) return;
        const id = occurrenceId(group.id, day, slotIndex);
        const origStart = atTime(day, slot.start.hour, slot.start.min);
        const origEnd = atTime(day, slot.end.hour, slot.end.min);
        const exc = excById.get(id);

        let start = origStart;
        let end = origEnd;
        let status: SessionOccurrence["status"] = "regular";
        if (exc?.kind === "cancel") status = "cancelled";
        if (exc?.kind === "move" && exc.startTime && exc.endTime) {
          start = new Date(exc.startTime);
          end = new Date(exc.endTime);
          status = "moved";
        }
        const postponedFrom = status === "moved" ? exc?.postponedFrom : undefined;
        const away = !(start < rangeEnd && end > rangeStart);
        if (away && !postponedOut(postponedFrom)) return;
        if (athleteId && !wasMember(group.id, day)) return;
        // an athlete who comes only on some days sees only their sessions
        if (athleteId && !attends(group, splitById.get(id), athleteId, id)) return;

        out.push({
          id,
          groupId: group.id,
          groupName: group.name,
          groupColor: group.color,
          sport: group.sport,
          sports: slot.sports?.length ? slot.sports : undefined,
          coach: group.coach,
          staff: withSubstitute(staffFor(group.id, day, slotIndex), splitById.get(id)),
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          originalStartTime: status === "moved" ? origStart.toISOString() : undefined,
          postponedFrom,
          postponedOut: away || undefined,
          status,
          plannedTraining: plannedFor(id, group.id, day, origStart, slot.trainingId),
          done: attended.has(id) || undefined,
          report: reportById.get(id),
          athleteFeedback: feedbackByOcc.get(id),
          coachFeedback: coachFbByOcc.get(id),
          exceptionId: exc?.id,
          note: exc?.note,
          adaptations: adaptationsOf(id),
          myPlan: athleteId ? (plansByOcc.get(id) ?? []).find((p) => p.athleteId === athleteId) : undefined,
          split: splitById.get(id),
          myVariant: myVariantOf(id, group, plannedFor(id, group.id, day, origStart, slot.trainingId), slot.sports),
        });
      });
    }
  }

  // ---- extra one-off sessions ----
  for (const exc of exceptions) {
    if (exc.kind !== "extra" || !exc.startTime || !exc.endTime) continue;
    const start = new Date(exc.startTime);
    const end = new Date(exc.endTime);
    const away = !(start < rangeEnd && end > rangeStart);
    if (away && !postponedOut(exc.postponedFrom)) continue;
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);

    // personal session of one athlete: only in that athlete's view
    if (exc.athleteId) {
      if (athleteId !== exc.athleteId) continue;
      out.push({
        id: exc.id,
        groupId: "",
        groupName: athleteName.get(exc.athleteId) ?? "",
        personal: true,
        athleteId: exc.athleteId,
        athleteName: athleteName.get(exc.athleteId) ?? "",
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        timeOfDay: exc.timeOfDay,
        sports: exc.sports?.length ? exc.sports : undefined,
        status: "extra",
        postponedFrom: exc.postponedFrom,
        postponedOut: away || undefined,
        title: exc.title,
        plannedTraining: plannedFor(exc.id, "", dayStart, start),
        done: attended.has(exc.id) || undefined,
        athleteFeedback: feedbackByOcc.get(exc.id),
        coachFeedback: coachFbByOcc.get(exc.id),
        exceptionId: exc.id,
        note: exc.note,
      });
      continue;
    }

    if (groupId && exc.groupId !== groupId) continue;
    const group: any = exc.groupId ? groupById.get(exc.groupId) : undefined;
    if (!group) continue;
    if (athleteId && !wasMember(group.id, dayStart)) continue;
    if (athleteId && !attends(group, splitById.get(exc.id), athleteId, exc.id)) continue;
    out.push({
      id: exc.id,
      groupId: group.id,
      groupName: group.name,
      groupColor: group.color,
      sport: group.sport,
      coach: group.coach,
      staff: withSubstitute(staffFor(group.id, dayStart, null), splitById.get(exc.id)),
      sports: exc.sports?.length ? exc.sports : undefined,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      status: "extra",
      postponedFrom: exc.postponedFrom,
      postponedOut: away || undefined,
      title: exc.title,
      plannedTraining: plannedFor(exc.id, group.id, dayStart, start),
      done: attended.has(exc.id) || undefined,
      report: reportById.get(exc.id),
      athleteFeedback: feedbackByOcc.get(exc.id),
      coachFeedback: coachFbByOcc.get(exc.id),
      exceptionId: exc.id,
      note: exc.note,
      adaptations: adaptationsOf(exc.id),
      myPlan: athleteId ? (plansByOcc.get(exc.id) ?? []).find((p) => p.athleteId === athleteId) : undefined,
      split: splitById.get(exc.id),
      myVariant: myVariantOf(exc.id, group, plannedFor(exc.id, group.id, dayStart, start), exc.sports),
    });
  }

  // ---- merged athlete view: the athlete's own workouts from the old calendar (training_assignments) ----
  if (athleteId) {
    for (const a of assignments as any[]) {
      if (a.athleteId !== athleteId || a.groupId || a.occurrenceId || !a.startTime) continue;
      const start = new Date(a.startTime);
      const end = a.endTime ? new Date(a.endTime) : new Date(start.getTime() + 60 * 60 * 1000);
      if (!(start < rangeEnd && end > rangeStart)) continue;
      const training = a.trainingSnapshot ?? trainings.find((t: any) => t.id === a.trainingId);
      out.push({
        id: `assignment-${a.id}`,
        groupId: "",
        groupName: athleteName.get(athleteId) ?? "",
        personal: true,
        source: "assignment",
        athleteId,
        athleteName: athleteName.get(athleteId) ?? "",
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        status: "regular",
        title: training?.title,
        plannedTraining: training,
        note: a.notes || undefined,
      });
    }
  }

  const runById = new Map(runDocs.map((r) => [r.id, r]));
  for (const o of out) {
    const at = sentAt.get(o.id);
    if (at) o.watch = { sentAt: at };
    // a test: the athlete's workout (their own, their level's, or the session's) says so; their result comes along
    const mine = athleteId ? (o.myPlan?.mode === "replaced" ? o.myPlan.training : undefined) ?? o.myVariant?.training : undefined;
    const test = (mine ?? o.plannedTraining)?.test;
    if (test?.protocolId) {
      const who = athleteId ?? (o.personal ? o.athleteId : undefined);
      const run = who ? runById.get(`${o.id}__${who}`) : undefined;
      o.test = { protocolId: test.protocolId, name: test.name, ...(run ? { run: { status: run.status, summary: run.summary, source: run.source } } : {}) };
    }
  }
  return out.sort((a, b) => a.startTime.localeCompare(b.startTime));
}


/**
 * A (non-cancelled) occurrence as a CalendarEvent, for the dashboard and the legacy /events endpoints.
 * Keeps the stable id; `sourceId` keeps the legacy `groupSchedule-<gid>-<original start ms>` form so
 * old event_overrides still match.
 */
export function occurrenceToEvent(o: SessionOccurrence, title?: string): CalendarEvent {
  const origStart = new Date(o.originalStartTime ?? o.startTime);
  return {
    id: o.id,
    type: "groupSchedule",
    title: title ?? (o.title ? `${o.groupName} - ${o.title}` : o.groupName),
    startTime: new Date(o.startTime),
    endTime: new Date(o.endTime),
    groupId: o.groupId || undefined,
    athleteId: o.athleteId,
    plannedTraining: o.plannedTraining,
    done: o.done,
    sourceId: o.status === "extra" ? `extra-${o.id}` : `groupSchedule-${o.groupId}-${origStart.getTime()}`,
    createdAt: new Date(),
  };
}
