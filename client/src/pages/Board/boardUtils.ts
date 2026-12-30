import type { DeviceActivity, SessionOccurrence, TimeOfDay, TrainingSnapshot, TrainingType } from "@/shared/types";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_GROUP_COLOR = "#2563EB";

/** Sunday 00:00 of the week containing `d` (week starts on Sunday, doc 17 §6). */
export function startOfWeek(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  s.setDate(s.getDate() - s.getDay());
  return s;
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** ISO week number (Mon-based, as printed on calendars). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
export const toDateInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const toTimeInput = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** Combine "YYYY-MM-DD" + "HH:MM" (local) into a Date. */
export function fromInputs(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

export const fmtTime = (iso: string) => toTimeInput(new Date(iso));

/** Nominal start (minutes from midnight) of a session with no exact hour: sorts them in the day. */
export const TOD_START: Record<TimeOfDay, number> = { day: 0, morning: 7 * 60, noon: 12 * 60, evening: 18 * 60 };

/** Start / end of a session with no exact hour on `day`, lasting `minutes`. */
export function todRange(day: Date, tod: TimeOfDay, minutes: number): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(0, TOD_START[tod], 0, 0);
  return { start, end: new Date(start.getTime() + Math.max(5, minutes) * 60000) };
}

/** "🏃 Run · Not planned yet": a session with no workout says what sport it will be, when one was set. */
export const SESSION_SPORTS: TrainingType[] = ["swim", "run", "bike", "gym"];
export const SPORT_ICON: Record<string, string> = { swim: "🏊", run: "🏃", bike: "🚴", gym: "🏋️" };

/** A known sport from a group's free-text `sport` ("swim" / "run" / "bike"), else none. */
export const asSport = (s?: string): TrainingType | undefined => (SESSION_SPORTS.includes(s as TrainingType) ? (s as TrainingType) : undefined);

/** "Run · Not planned yet" (the block's sport mark already shows the icon) */
export const emptyText = (s: Pick<SessionOccurrence, "sports">, t: (k: string) => string) =>
  s.sports?.length ? `${s.sports.map((sp) => t(`lib.sport.${sp}`)).join(" + ")} · ${t("board.noPlan")}` : t("board.noPlan");

/**
 * The sports a session is: its workout's (own type + every multi-sport set) once written, else the sports set on the
 * session (its schedule slot or the one-time session), else the group's sport ("" when none is known).
 */
export function sessionSports(s: SessionOccurrence, training?: TrainingSnapshot): string[] {
  if (training) {
    const set = new Set<string>([training.type, ...(training.steps ?? []).map((x) => x.sport)].filter((x): x is NonNullable<typeof x> => !!x));
    if (set.size) return [...set];
  }
  if (s.sports?.length) return s.sports;
  return [asSport(s.sport) ?? s.sport ?? ""];
}

/** The workout shown for a session: in an athlete's view their own one when they do another workout. */
export const shownTraining = (s: SessionOccurrence, athleteView: boolean) => (athleteView && s.myPlan?.mode === "replaced" ? s.myPlan.training ?? s.plannedTraining : s.plannedTraining);

/** "18:00–19:00", or "Morning" / "During the day" for a personal session with no exact hour. */
export const whenText = (s: Pick<SessionOccurrence, "startTime" | "endTime" | "timeOfDay">, t: (k: string) => string) =>
  s.timeOfDay ? t(`tod.${s.timeOfDay}`) : `${fmtTime(s.startTime)}–${fmtTime(s.endTime)}`;

/** The session is in the past; one with no exact hour is over when its day is. */
export function isOver(s: Pick<SessionOccurrence, "startTime" | "endTime" | "timeOfDay">): boolean {
  if (!s.timeOfDay) return new Date(s.endTime).getTime() <= Date.now();
  const dayEnd = new Date(s.startTime);
  dayEnd.setHours(24, 0, 0, 0);
  return dayEnd.getTime() <= Date.now();
}

/** a session can get feedback once it is over (not a cancelled one, nor a workout of the old calendar) */
export const canFeedback = (occ: SessionOccurrence) => isOver(occ) && occ.status !== "cancelled" && !occ.source;

/** Average RPE of the athletes who reported one. */
export function athletesRpe(occ: SessionOccurrence): { avg: string; count: number } | null {
  const list = (occ.athleteFeedback ?? []).flatMap((f) => (f.rpe ? [f.rpe] : []));
  return list.length ? { avg: (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1), count: list.length } : null;
}

export interface Placed {
  occ: SessionOccurrence;
  lane: number;
  lanes: number;
}

/**
 * Side-by-side layout for overlapping sessions of one day: each cluster of
 * overlapping sessions is split into equal-width lanes.
 */
export function placeDay(items: SessionOccurrence[]): Placed[] {
  const sorted = [...items].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const out: Placed[] = [];
  let cluster: { occ: SessionOccurrence; lane: number }[] = [];
  let clusterEnd = 0;
  let laneEnds: number[] = [];

  const flush = () => {
    const lanes = laneEnds.length;
    cluster.forEach((c) => out.push({ ...c, lanes }));
    cluster = [];
    laneEnds = [];
  };

  for (const occ of sorted) {
    const s = new Date(occ.startTime).getTime();
    const e = new Date(occ.endTime).getTime();
    if (cluster.length && s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(e);
    } else {
      laneEnds[lane] = e;
    }
    cluster.push({ occ, lane });
    clusterEnd = Math.max(clusterEnd, e);
  }
  if (cluster.length) flush();
  return out;
}

/**
 * What a session holds for the one who does it: in an athlete's view their own workout ("replaced") or the group's at
 * their % ("adapted"); otherwise the session's workout.
 */
export function effective(s: SessionOccurrence, athleteView: boolean): { training?: TrainingSnapshot; scale: number } {
  if (athleteView && s.myPlan?.mode === "replaced") return { training: s.myPlan.training ?? s.plannedTraining, scale: 1 };
  if (athleteView && s.myPlan?.mode === "adapted") return { training: s.plannedTraining, scale: (s.myPlan.scale ?? 100) / 100 };
  return { training: s.plannedTraining, scale: 1 };
}

/** Who the feedback is about and what is already written: one athlete (personal session / athlete filter) or the whole session. */
export function currentFeedback(occ: SessionOccurrence, athlete?: { id: string; name: string }) {
  const who = occ.personal && occ.athleteId ? { id: occ.athleteId, name: occ.athleteName ?? "" } : athlete;
  // the rating is of the session's workout: not asked about one athlete of a group session
  const rates = !who || !!occ.personal;
  const own = who ? occ.athleteFeedback?.find((f) => f.athleteId === who.id) : occ.report;
  const rated = rates ? occ.coachFeedback : undefined;
  const fb = { status: own?.status, rpe: own?.rpe, rating: rated?.rating, tags: rated?.tags ?? [], note: own?.note ?? rated?.note, performed: own?.performed };
  // the workout the feedback is about: one athlete's own workout or level's when the board shows them, else the session's
  const planned = who && !occ.personal ? ((occ.myPlan?.mode === "replaced" && occ.myPlan.training) || occ.myVariant?.training || occ.plannedTraining) : occ.plannedTraining;
  return { who, rates, fb, planned, given: !!(fb.status || fb.rpe || fb.rating || fb.note) };
}

/** what the watch recorded for this session, for the athlete the board shows (a personal session: its athlete) */
export function deviceOf(occ: SessionOccurrence, athleteId?: string): DeviceActivity | undefined {
  const who = occ.personal && occ.athleteId ? occ.athleteId : athleteId;
  if (!who) return undefined;
  return occ.athleteFeedback?.find((f) => f.athleteId === who)?.device;
}
