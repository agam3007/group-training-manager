/**
 * A group stores WHO its coach / level instructors are (coachId); the name is looked up from the staff list
 * every time, so renaming a person in Staff updates every screen. If the person was deleted, the last stored name stays.
 */
import { listDocs } from "../db";

export async function withStaffNames<T extends { coachId?: string; coach?: string; coachInactive?: boolean; divisions?: any[] }>(groups: T[]): Promise<T[]> {
  const staff = (await listDocs("staff")) as { id: string; name: string; active?: boolean }[];
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  // a person who is no longer active (or was deleted) is flagged, so the screens can ask for a replacement
  const inactive = (id?: string) => !!id && (!nameOf.has(id) || staff.find((s) => s.id === id)?.active === false);
  return groups.map((g) => ({
    ...g,
    coach: (g.coachId && nameOf.get(g.coachId)) || g.coach,
    coachInactive: inactive(g.coachId) || undefined,
    divisions: g.divisions?.map((d: any) => ({
      ...d,
      subgroups: d.subgroups?.map((s: any) => ({ ...s, coachName: (s.coachId && nameOf.get(s.coachId)) || s.coachName, coachInactive: inactive(s.coachId) || undefined })),
    })),
  }));
}

/** Stored names follow a rename in Staff, for the screens that read the raw group (dashboard, reports). */
export async function renameCoachEverywhere(staffId: string, name: string) {
  const { upsertDoc } = await import("../db");
  for (const g of (await listDocs("groups")) as any[]) {
    const subs = (g.divisions ?? []).some((d: any) => d.subgroups?.some((s: any) => s.coachId === staffId));
    if (g.coachId !== staffId && !subs) continue;
    await upsertDoc("groups", g.id, {
      ...g,
      coach: g.coachId === staffId ? name : g.coach,
      divisions: g.divisions?.map((d: any) => ({ ...d, subgroups: d.subgroups?.map((s: any) => (s.coachId === staffId ? { ...s, coachName: name } : s)) })),
    });
  }
}
