import type { Group, SessionSplit } from "@/shared/types";

/**
 * Who comes to which session. Most athletes come to every session of their group; some come only on some days (e.g. once
 * a week). Their days are kept on the group (`Group.attendDays`), and one session can change it once (`SessionSplit.attend`).
 */

type T = (key: string) => string;

/** the weekdays the group trains on, in week order */
export const groupDays = (g?: Group): number[] => [...new Set((g?.schedule ?? []).map((s) => s.day))].sort((a, b) => a - b);

/** the athlete's own days; undefined = every session */
export const daysOf = (g: Group | undefined, athleteId: string): number[] | undefined => {
  const d = g?.attendDays?.[athleteId];
  return d?.length ? d : undefined;
};

/** the group's attendDays with one athlete's days changed (every group day = every session = nothing kept) */
export function withDays(g: Group, athleteId: string, days: number[] | undefined): Record<string, number[]> {
  const next = { ...(g.attendDays ?? {}) };
  const all = groupDays(g);
  if (!days?.length || (all.length && all.every((d) => days.includes(d)) && days.every((d) => all.includes(d)))) delete next[athleteId];
  else next[athleteId] = [...new Set(days)].sort((a, b) => a - b);
  return next;
}

/** the weekday a session belongs to: a moved session keeps the day of its slot */
export function slotDay(occ: { id: string; startTime: string }): number {
  const m = /^group-.+-(\d{4})(\d{2})(\d{2})-\d+$/.exec(occ.id);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay() : new Date(occ.startTime).getDay();
}

/**
 * The athlete is expected at this session: a one-time change, else their days (no days = every session). A one-off
 * extra session belongs to no weekday: everyone, unless changed for it. Same rule on the server (`attends` in splitService).
 */
export function comesTo(g: Group | undefined, split: Pick<SessionSplit, "attend"> | null | undefined, athleteId: string, occ: { id: string; startTime: string }): boolean {
  const once = split?.attend?.[athleteId];
  if (once !== undefined) return once;
  const days = daysOf(g, athleteId);
  if (!days || !isSlot(occ.id)) return true;
  return days.includes(slotDay(occ));
}

/** a session of the group's weekly schedule (not a one-off extra) */
export const isSlot = (occId: string) => /^group-.+-\d{8}-\d+$/.test(occId);

/** athletes kept on a day the group no longer trains on: athleteId → their days */
export function strandedOf(g: Group | undefined, members?: string[]): Record<string, number[]> {
  const days = new Set(groupDays(g));
  const out: Record<string, number[]> = {};
  for (const [id, d] of Object.entries(g?.attendDays ?? {})) {
    if (members && !members.includes(id)) continue;
    if (d.length && d.some((x) => !days.has(x))) out[id] = d;
  }
  return out;
}

/**
 * New days after the group's days changed: a kept day stays, a removed day goes to the added day in the same place
 * (Monday + Thursday → Wednesday + Saturday: Monday → Wednesday, Thursday → Saturday). Nothing to offer = no day.
 */
export function suggestDays(days: number[], oldDays: number[], newDays: number[]): number[] {
  const removed = oldDays.filter((d) => !newDays.includes(d));
  const added = newDays.filter((d) => !oldDays.includes(d));
  const out = new Set<number>();
  for (const d of days) {
    if (newDays.includes(d)) out.add(d);
    else {
      const to = added[removed.indexOf(d)];
      if (to !== undefined) out.add(to);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** "ב׳, ה׳" */
export const dayShort = (d: number, t: T) => {
  const s = t(`day.short.${d}`);
  return /[\u0590-\u05FF]$/.test(s) ? `${s}׳` : s;
};
export const daysText = (days: number[], t: T) => days.map((d) => dayShort(d, t)).join(", ");
