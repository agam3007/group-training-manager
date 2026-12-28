import type { ExecutionStatus, SessionOccurrence } from "@/shared/types";
import { getLoadMethod } from "@/load/loadEngine";
import { addDays, canFeedback, currentFeedback, effective } from "./boardUtils";

/**
 * One place for the board's load numbers (the week strip, the weeks view, the side panel), so they always agree.
 * planned = the load engine on what was planned for them; done = on what the feedback says was done (RPE when given,
 * else by zones; half for "partly", nothing for "not done"); actual = done when there is feedback, else planned.
 */
export interface SessionLoad {
  planned: number;
  done: number;
  actual: number;
  /** the session is over (feedback can be written) */
  past: boolean;
  /** feedback with a status or an RPE */
  given: boolean;
  status?: ExecutionStatus;
  rpe?: number;
  note?: string;
}

export type LoadAthlete = { id: string; name: string };

export function sessionLoad(s: SessionOccurrence, athlete?: LoadAthlete, methodId?: string): SessionLoad {
  const m = getLoadMethod(methodId);
  if (s.status === "cancelled") return { planned: 0, done: 0, actual: 0, past: false, given: false };
  const { training, scale } = effective(s, !!athlete);
  const base = { ...s, plannedTraining: training };
  const planned = m.of(base) * scale;
  if (!canFeedback(s)) return { planned, done: 0, actual: planned, past: false, given: false };
  const { fb } = currentFeedback(s, athlete);
  const given = !!(fb.status || fb.rpe);
  let done = 0;
  if (given && fb.status !== "not_done") {
    done = m.done(base, fb.rpe, fb.performed) * (fb.performed ? 1 : scale) * (fb.status === "partial" ? 0.5 : 1);
  }
  return { planned, done, actual: given ? done : planned, past: true, given, status: fb.status, rpe: fb.rpe, note: fb.note };
}

export interface WeekLoadSum {
  monday: Date;
  planned: number;
  done: number;
  /** what the week really was: done where there is feedback, planned elsewhere */
  actual: number;
  sessions: number;
}

/** Sums per week; `weeks` are the weeks' first days (Sunday 00:00). */
export function weekSums(sessions: SessionOccurrence[], weeks: Date[], athlete?: LoadAthlete): WeekLoadSum[] {
  const out = weeks.map((monday) => ({ monday, planned: 0, done: 0, actual: 0, sessions: 0 }));
  for (const s of sessions) {
    const t = new Date(s.startTime).getTime();
    const w = out.find((x) => t >= x.monday.getTime() && t < addDays(x.monday, 7).getTime());
    if (!w || s.status === "cancelled") continue;
    const l = sessionLoad(s, athlete);
    w.planned += l.planned;
    w.done += l.done;
    w.actual += l.actual;
    w.sessions += 1;
  }
  return out;
}

/** The 4 weeks before `weekStart`. */
export const prevWeeks = (weekStart: Date, n = 4) => Array.from({ length: n }, (_, i) => addDays(weekStart, -7 * (n - i)));

/**
 * The week's load against the average of the weeks before it (acute : chronic). Weeks with no load are left out of
 * the average; with fewer than 2 such weeks there is no ratio yet.
 */
export function loadRatio(value: number, before: WeekLoadSum[]): number | null {
  const prev = before.map((w) => w.actual).filter((v) => v > 0);
  if (prev.length < 2 || value <= 0) return null;
  const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
  return avg > 0 ? value / avg : null;
}

/** below 0.8 a light week, up to 1.3 fine, up to 1.5 a sharp rise, above it a risk */
export const ratioTone = (r: number | null): "" | "low" | "ok" | "warn" | "bad" =>
  r === null ? "" : r < 0.8 ? "low" : r <= 1.3 ? "ok" : r <= 1.5 ? "warn" : "bad";

/** points are whole numbers, hours one decimal */
export const fmtLoad = (n: number, methodId?: string) => (getLoadMethod(methodId).id === "srpe" ? Math.round(n).toString() : (Math.round(n * 10) / 10).toString());
