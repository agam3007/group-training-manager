/**
 * Athlete analytics — real numbers for the athlete profile overview.
 *
 * Attendance: the athlete's recorded attendance in the window. Session dates come from
 * generated group-session ids (`group-<groupId>-<YYYYMMDD>-<slot>` or the legacy
 * `group-<groupId>-<epoch ms>`) or from the stored calendar event.
 * Volume: planned workouts assigned to the athlete (including group sessions that were
 * assigned per athlete). Not what was actually done.
 */
import { isPresent } from "../utils/attendanceStatus";
import { listDocs } from "../db";
import { weeklyVolume } from "./groupAnalyticsService";
import type { AthleteAnalytics, AthleteSessionRecord } from "@shared/types";

const DAY_MS = 86_400_000;

function dateFromGeneratedId(eventId: string): Date | null {
  const m = eventId.match(/^group-.+-(\d{8})-\d+$/);
  if (m) return new Date(Number(m[1].slice(0, 4)), Number(m[1].slice(4, 6)) - 1, Number(m[1].slice(6, 8)), 12);
  const legacy = eventId.match(/^group-.+-(\d{13})$/);
  return legacy ? new Date(Number(legacy[1])) : null;
}

export async function getAthleteAnalytics(athleteId: string, windowDays = 60, weeks = 12): Promise<AthleteAnalytics> {
  const now = new Date();
  const since = new Date(now.getTime() - windowDays * DAY_MS);

  const [events, attendances, assignments, trainings] = await Promise.all([
    listDocs("events"),
    listDocs("attendances"),
    listDocs("training_assignments"),
    listDocs("trainings"),
  ]);
  const storedDates = new Map<string, Date>(events.map((e: any) => [e.id, new Date(e.startTime)]));

  const records: AthleteSessionRecord[] = [];
  for (const a of attendances) {
    if (a.athleteId !== athleteId) continue;
    const date = storedDates.get(a.eventId) ?? dateFromGeneratedId(a.eventId);
    if (!date || date < since || date > now) continue;
    if (a.status === "EXCUSED") continue; // out of the denominator
    records.push({ eventId: a.eventId, date: date.toISOString(), status: isPresent(a.status) ? "ATTENDED" : "MISSED" });
  }
  records.sort((x, y) => x.date.localeCompare(y.date));

  const attended = records.filter((r) => r.status === "ATTENDED").length;
  const missed = records.length - attended;

  return {
    windowDays,
    attendance: {
      rate: records.length ? attended / records.length : null,
      attended,
      missed,
      recent: records.slice(-12),
    },
    volume: weeklyVolume(
      assignments.filter((a: any) => a.athleteId === athleteId),
      trainings,
      weeks,
      now
    ),
  };
}
