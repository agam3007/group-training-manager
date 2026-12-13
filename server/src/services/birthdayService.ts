import { listDocs } from "../db";

export interface BirthdayItem {
  kind: "athlete" | "staff";
  id: string;
  name: string;
  /** YYYY-MM-DD of the upcoming birthday */
  date: string;
  /** 0 = today */
  daysLeft: number;
  /** age they turn; null when the year is unknown */
  turning: number | null;
}

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Next occurrence (today included) of a birthday, or null for a bad date. 29 Feb falls on 28 Feb in non-leap years. */
function nextBirthday(birthDate: string, now: Date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate ?? "");
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const at = (y: number) => {
    const leap = new Date(y, 1, 29).getMonth() === 1;
    return new Date(y, month - 1, month === 2 && day === 29 && !leap ? 28 : day);
  };
  let next = at(today.getFullYear());
  if (next < today) next = at(today.getFullYear() + 1);

  return { next, daysLeft: Math.round((next.getTime() - today.getTime()) / DAY_MS), turning: next.getFullYear() - year };
}

/** Birthdays in the next `days` days (today included) for active athletes and staff, soonest first. */
export async function getUpcomingBirthdays(days = 7, now = new Date()): Promise<BirthdayItem[]> {
  const [athletes, staff] = await Promise.all([listDocs("athletes"), listDocs("staff")]);

  const people = [
    ...athletes.filter((a: any) => a.status !== "inactive").map((a: any) => ({ kind: "athlete" as const, id: a.id, name: a.name, birthDate: a.birthDate })),
    ...staff.filter((s: any) => s.active !== false).map((s: any) => ({ kind: "staff" as const, id: s.id, name: s.name, birthDate: s.birthDate })),
  ];

  const out: BirthdayItem[] = [];
  for (const p of people) {
    const b = p.birthDate ? nextBirthday(p.birthDate, now) : null;
    if (!b || b.daysLeft > days) continue;
    out.push({ kind: p.kind, id: p.id, name: p.name, date: ymd(b.next), daysLeft: b.daysLeft, turning: b.turning > 0 ? b.turning : null });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
}
