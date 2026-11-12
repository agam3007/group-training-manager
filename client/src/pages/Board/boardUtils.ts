import type { SessionOccurrence } from "@/shared/types";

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
