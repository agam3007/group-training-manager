/**
 * Group analytics — real numbers for the group dashboard.
 *
 * Attendance: every recorded attendance whose event belongs to the group, either
 *  - a generated group session (id `group-<groupId>-<YYYYMMDD>-<slot>`, or the legacy
 *    `group-<groupId>-<epoch ms>`), or
 *  - a stored calendar event with `groupId`.
 * Volume: planned workouts assigned to the group (deduped per start time) — NOT what
 * was actually done, which is not recorded in a structured form yet.
 */
import { isPresent } from "../utils/attendanceStatus";
import { listDocs, query, getTenantId } from "../db";
import type { GroupAnalytics, GroupSessionStat, GroupWeekVolume } from "@shared/types";

const DAY_MS = 86_400_000;

/** Date of a generated group-session id, or null when the id is not one. */
function dateFromGeneratedId(eventId: string, groupId: string): Date | null {
  const prefix = `group-${groupId}-`;
  if (!eventId.startsWith(prefix)) return null;
  const token = eventId.slice(prefix.length).split("-")[0];
  if (/^\d{8}$/.test(token)) {
    return new Date(Number(token.slice(0, 4)), Number(token.slice(4, 6)) - 1, Number(token.slice(6, 8)), 12);
  }
  if (/^\d{13}$/.test(token)) return new Date(Number(token));
  return null;
}

export function startOfWeek(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - x.getDay()); // Sunday
  return x;
}

/** Planned meters of a workout: sets x reps x distance of every distance step. */
export function workoutMeters(training: any): number {
  let total = 0;
  for (const step of training?.steps ?? []) {
    if (step.mode !== "distance" || !step.distance) continue;
    const unit = step.unit === "km" ? 1000 : step.unit === "mi" ? 1609 : 1;
    total += (step.sets || 1) * (step.reps || 1) * step.distance * unit;
  }
  return total;
}

/** Planned minutes: the workout's own duration, else the sum of its timed steps. */
export function workoutMinutes(training: any): number {
  if (training?.duration) return Number(training.duration) || 0;
  let total = 0;
  for (const step of training?.steps ?? []) {
    if (step.mode !== "time" || !step.duration) continue;
    const perUnit = step.unit === "h" ? 60 : step.unit === "s" || step.unit === "sec" ? 1 / 60 : 1;
    total += (step.sets || 1) * (step.reps || 1) * step.duration * perUnit;
  }
  return Math.round(total);
}

/**
 * Planned weekly volume of the given assignments (already filtered to one group / athlete).
 * Per-athlete assignments of the same session share a start time: a session counts once.
 */
export function weeklyVolume(assignments: any[], trainings: any[], weeks: number, now: Date): GroupWeekVolume[] {
  const firstWeek = startOfWeek(new Date(now.getTime() - (weeks - 1) * 7 * DAY_MS));
  const volume: GroupWeekVolume[] = Array.from({ length: weeks }, (_, i) => ({
    weekStart: new Date(firstWeek.getTime() + i * 7 * DAY_MS).toISOString(),
    sessions: 0,
    meters: 0,
    minutes: 0,
  }));

  const seen = new Set<string>();
  for (const a of assignments) {
    if (!a.startTime) continue;
    const start = new Date(a.startTime);
    if (start < firstWeek || start > new Date(now.getTime() + 7 * DAY_MS)) continue;
    const key = String(Math.floor(start.getTime() / 60_000));
    if (seen.has(key)) continue;
    seen.add(key);

    const week = volume.find((w) => {
      const ws = new Date(w.weekStart).getTime();
      return start.getTime() >= ws && start.getTime() < ws + 7 * DAY_MS;
    });
    if (!week) continue;
    const training = a.trainingSnapshot ?? trainings.find((t: any) => t.id === a.trainingId);
    week.sessions++;
    week.meters += workoutMeters(training);
    week.minutes += workoutMinutes(training);
  }
  return volume;
}

export async function getGroupAnalytics(groupId: string, windowDays = 60, weeks = 12): Promise<GroupAnalytics> {
  const tenantId = await getTenantId();
  const now = new Date();
  const since = new Date(now.getTime() - windowDays * DAY_MS);

  const memberRows = await query<{ athlete_id: string }>(
    `SELECT athlete_id FROM athlete_groups WHERE tenant_id = $1 AND group_id = $2 AND left_at IS NULL`,
    [tenantId, groupId]
  );
  const memberIds = memberRows.map((r) => r.athlete_id);

  // ---- attendance ----
  const [events, attendances] = await Promise.all([listDocs("events"), listDocs("attendances")]);
  const storedEventDates = new Map<string, Date>(
    events.filter((e: any) => e.groupId === groupId).map((e: any) => [e.id, new Date(e.startTime)])
  );

  const sessions = new Map<string, GroupSessionStat>();
  const perAthlete = new Map<string, { attended: number; missed: number }>(
    memberIds.map((id) => [id, { attended: 0, missed: 0 }])
  );

  for (const a of attendances) {
    const date =
      storedEventDates.get(a.eventId) ??
      dateFromGeneratedId(a.eventId, groupId);
    if (!date || date < since || date > now) continue;

    const s = sessions.get(a.eventId) ?? { eventId: a.eventId, date: date.toISOString(), attended: 0, missed: 0 };
    const mine = perAthlete.get(a.athleteId);
    if (isPresent(a.status)) {
      s.attended++;
      if (mine) mine.attended++;
    } else if (a.status === "MISSED") {
      s.missed++;
      if (mine) mine.missed++;
    }
    sessions.set(a.eventId, s);
  }

  const all = [...sessions.values()].sort((x, y) => x.date.localeCompare(y.date));
  const attendedTotal = all.reduce((n, s) => n + s.attended, 0);
  const marked = all.reduce((n, s) => n + s.attended + s.missed, 0);

  // ---- planned volume per week ----
  const [assignments, trainings] = await Promise.all([listDocs("training_assignments"), listDocs("trainings")]);
  const volume = weeklyVolume(
    assignments.filter((a: any) => a.groupId === groupId),
    trainings,
    weeks,
    now
  );

  return {
    windowDays,
    attendance: {
      rate: marked ? attendedTotal / marked : null,
      sessionsCount: all.length,
      recent: all.slice(-10),
      perAthlete: [...perAthlete.entries()].map(([athleteId, v]) => ({
        athleteId,
        ...v,
        rate: v.attended + v.missed ? v.attended / (v.attended + v.missed) : null,
      })),
    },
    volume,
  };
}
