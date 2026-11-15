/**
 * Staff hours and monthly summaries.
 *
 * A "conducted session" is a group session that has recorded attendance (a session that
 * was marked in the field view). Its length comes from the group's weekly schedule slot
 * (generated session ids carry the slot) or from the stored calendar event.
 * A session counts for a staff member when they are assigned to that group on that date
 * (and, if the assignment is limited to certain weekly sessions, to that slot).
 * Manual hours are added on top. When several staff are assigned to the same session,
 * each of them is credited with it.
 */
import { isPresent } from "../utils/attendanceStatus";
import { listDocs } from "../db";
import type {
  Staff,
  StaffAssignment,
  StaffMonthTotals,
  StaffSessionRow,
  StaffSummary,
} from "@shared/types";

interface SessionFact {
  eventId: string;
  groupId: string;
  date: Date;
  slot: number | null;
  hours: number;
  attended: number;
  missed: number;
}

const MONTHS_BACK = 6;

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const dateKey = (d: Date) => `${monthKey(d)}-${String(d.getDate()).padStart(2, "0")}`;

const slotHours = (s: any): number => {
  if (!s?.start || !s?.end) return 1;
  const h = s.end.hour + s.end.min / 60 - (s.start.hour + s.start.min / 60);
  return h > 0 ? Math.round(h * 100) / 100 : 1;
};

/** Every conducted group session, derived once from attendance records. */
export async function loadSessions(): Promise<SessionFact[]> {
  const [attendances, events, groups] = await Promise.all([listDocs("attendances"), listDocs("events"), listDocs("groups")]);
  const groupById = new Map(groups.map((g: any) => [g.id, g]));
  const eventById = new Map(events.map((e: any) => [e.id, e]));

  const byEvent = new Map<string, { attended: number; missed: number }>();
  for (const a of attendances) {
    const cur = byEvent.get(a.eventId) ?? { attended: 0, missed: 0 };
    if (isPresent(a.status)) cur.attended++;
    else if (a.status === "MISSED") cur.missed++;
    byEvent.set(a.eventId, cur);
  }

  const sessions: SessionFact[] = [];
  for (const [eventId, counts] of byEvent) {
    let groupId: string | null = null;
    let date: Date | null = null;
    let slot: number | null = null;
    let hours = 1;

    const generated = eventId.match(/^group-(.+)-(\d{8})-(\d+)$/);
    const legacy = eventId.match(/^group-(.+)-(\d{13})$/);
    const stored = eventById.get(eventId);

    if (generated) {
      groupId = generated[1];
      const t = generated[2];
      date = new Date(Number(t.slice(0, 4)), Number(t.slice(4, 6)) - 1, Number(t.slice(6, 8)), 12);
      slot = Number(generated[3]);
      hours = slotHours(groupById.get(groupId)?.schedule?.[slot]);
    } else if (legacy) {
      groupId = legacy[1];
      date = new Date(Number(legacy[2]));
      const sameDay = (groupById.get(groupId)?.schedule ?? []).find((s: any) => s.day === date!.getDay());
      hours = slotHours(sameDay);
    } else if (stored?.groupId) {
      groupId = stored.groupId;
      date = new Date(stored.startTime);
      const h = (new Date(stored.endTime).getTime() - date.getTime()) / 3_600_000;
      hours = h > 0 ? Math.round(h * 100) / 100 : 1;
    }

    if (groupId && date && !isNaN(date.getTime())) sessions.push({ eventId, groupId, date, slot, hours, ...counts });
  }
  return sessions;
}

function covers(a: StaffAssignment, s: SessionFact): boolean {
  if (a.groupId !== s.groupId) return false;
  const day = dateKey(s.date);
  if (day < a.from) return false;
  if (a.to && day > a.to) return false;
  if (a.slots && s.slot !== null && !a.slots.includes(s.slot)) return false;
  return true;
}

/** The sessions credited to one staff member (each session once). */
export function sessionsOf(staff: Staff, all: SessionFact[]): SessionFact[] {
  return all.filter((s) => staff.assignments.some((a) => covers(a, s)));
}

const round = (n: number) => Math.round(n * 100) / 100;

function totalsFor(staff: Staff, mine: SessionFact[], month: string): StaffMonthTotals {
  const inMonth = mine.filter((s) => monthKey(s.date) === month);
  return {
    month,
    sessions: inMonth.length,
    hours: round(inMonth.reduce((n, s) => n + s.hours, 0)),
    manualHours: round(staff.manualHours.filter((m) => m.date.startsWith(month)).reduce((n, m) => n + m.hours, 0)),
  };
}

export function normalizeStaff(doc: any): Staff {
  return {
    ...doc,
    role: doc.role ?? "coach",
    active: doc.active !== false,
    responsibilities: doc.responsibilities ?? [],
    assignments: doc.assignments ?? [],
    manualHours: doc.manualHours ?? [],
    documents: doc.documents ?? [],
    monthlyNotes: doc.monthlyNotes ?? {},
  };
}

/** Current-month numbers for the staff list, computed in one pass. */
export async function listWithMonth(): Promise<(Staff & { monthHours: number; monthSessions: number })[]> {
  const [staff, sessions] = await Promise.all([listDocs("staff"), loadSessions()]);
  const month = monthKey(new Date());
  return staff.map(normalizeStaff).map((s) => {
    const totals = totalsFor(s, sessionsOf(s, sessions), month);
    return { ...s, monthHours: round(totals.hours + totals.manualHours), monthSessions: totals.sessions };
  });
}

export async function summaryFor(staff: Staff, month: string): Promise<StaffSummary> {
  const mine = sessionsOf(staff, await loadSessions());

  const [y, m] = month.split("-").map(Number);
  const history: StaffMonthTotals[] = [];
  for (let i = MONTHS_BACK - 1; i >= 0; i--) {
    history.push(totalsFor(staff, mine, monthKey(new Date(y, m - 1 - i, 1))));
  }

  const inMonth = mine.filter((s) => monthKey(s.date) === month).sort((a, b) => a.date.getTime() - b.date.getTime());
  const rows: StaffSessionRow[] = inMonth.map((s) => ({
    eventId: s.eventId,
    date: s.date.toISOString(),
    groupId: s.groupId,
    hours: s.hours,
    attendanceRate: s.attended + s.missed ? s.attended / (s.attended + s.missed) : null,
  }));

  const byGroup = new Map<string, { sessions: number; hours: number }>();
  for (const s of inMonth) {
    const cur = byGroup.get(s.groupId) ?? { sessions: 0, hours: 0 };
    cur.sessions++;
    cur.hours = round(cur.hours + s.hours);
    byGroup.set(s.groupId, cur);
  }

  const attended = inMonth.reduce((n, s) => n + s.attended, 0);
  const marked = inMonth.reduce((n, s) => n + s.attended + s.missed, 0);

  return {
    month,
    sessions: rows,
    byGroup: [...byGroup.entries()].map(([groupId, v]) => ({ groupId, ...v })),
    manual: staff.manualHours.filter((x) => x.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date)),
    totals: history[history.length - 1],
    history,
    attendanceRate: marked ? attended / marked : null,
    note: staff.monthlyNotes[month] ?? "",
  };
}
