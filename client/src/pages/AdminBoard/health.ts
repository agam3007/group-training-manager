import type { SessionOccurrence } from "@/shared/types";
import { totalLoad } from "@/load/loadEngine";

/** The health layer of the admin board (doc 18 §7): what needs the manager's attention this week. */
export type Issue = "noContent" | "noStaff" | "conflict";

/** a session with no workout is flagged only when it starts soon */
export const SOON_HOURS = 72;
/** planned hours further than this from the plan's target are flagged */
export const DEVIATION = 0.25;

const live = (o: SessionOccurrence) => o.status !== "cancelled" && !o.personal && !!o.groupId;

/** Issues per session id. Past sessions are never flagged (nothing to do about them). */
export function sessionIssues(sessions: SessionOccurrence[], now: Date): Map<string, Issue[]> {
  const out = new Map<string, Issue[]>();
  const add = (id: string, issue: Issue) => out.set(id, [...(out.get(id) ?? []), issue]);
  const soon = now.getTime() + SOON_HOURS * 3_600_000;
  const mine = sessions.filter(live);

  for (const o of mine) {
    const start = new Date(o.startTime).getTime();
    if (start < now.getTime()) continue;
    if (!o.plannedTraining && start <= soon) add(o.id, "noContent");
    if (!o.staff?.length) add(o.id, "noStaff");
  }

  // an instructor in two sessions at the same time
  const byStaff = new Map<string, SessionOccurrence[]>();
  for (const o of mine) for (const s of o.staff ?? []) byStaff.set(s.id, [...(byStaff.get(s.id) ?? []), o]);
  for (const list of byStaff.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (new Date(a.startTime) < new Date(b.endTime) && new Date(b.startTime) < new Date(a.endTime)) {
          for (const o of [a, b]) if (!(out.get(o.id) ?? []).includes("conflict")) add(o.id, "conflict");
        }
      }
    }
  }
  return out;
}

/** Planned hours of the week's group sessions (the season plan's target is in hours, whatever the load method). */
export const plannedHours = (sessions: SessionOccurrence[]): number => totalLoad(sessions.filter(live), "duration");

export const sessionHours = (s: SessionOccurrence) => (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 3_600_000;

/** true when planned hours are far from the plan's target (the system marks it, never changes the plan) */
export const deviates = (planned: number, target?: number) => !!target && Math.abs(planned / target - 1) > DEVIATION;
