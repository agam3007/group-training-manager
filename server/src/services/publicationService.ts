/**
 * Week publishing (doc 18 step 6): the coach writes the week as a draft, publishes it, and the board
 * shows whether what was published still equals what is on the board ("changes pending").
 * A publication is a snapshot per group + week, stored in app_settings (id `pub-<groupId>-<weekStart>`).
 * Recipients are the group's current athletes; sending (push / email) comes with the athlete side.
 */
import { createHash } from "crypto";
import { listDocs, getDoc, upsertDoc, query, getTenantId } from "../db";
import { getOccurrences } from "./occurrenceService";
import type { SessionOccurrence, WeekPublication, WeekPublicationStatus, PublishedSession } from "@shared/types";

export const pubId = (groupId: string, weekStart: string) => `pub-${groupId}-${weekStart}`;

export function parseWeekStart(s: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

export const weekKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const contentKey = (o: SessionOccurrence) => {
  const t = o.plannedTraining;
  return t ? createHash("md5").update(JSON.stringify({ t: t.title, d: t.duration, s: t.steps, n: t.notes })).digest("hex").slice(0, 12) : "";
};

const snapshotOf = (o: SessionOccurrence): PublishedSession => ({
  id: o.id,
  startTime: o.startTime,
  endTime: o.endTime,
  cancelled: o.status === "cancelled",
  title: o.title ?? o.plannedTraining?.title,
  contentKey: contentKey(o),
  training: o.plannedTraining,
});

/** Group sessions of one week (the group's own sessions, not athletes' personal ones). */
async function weekSessions(groupId: string | undefined, weekStart: Date): Promise<SessionOccurrence[]> {
  const end = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
  const all = await getOccurrences(weekStart, end, { groupId });
  return all.filter((o) => !o.personal && !!o.groupId);
}

async function recipientCounts(): Promise<Map<string, number>> {
  const tenantId = await getTenantId();
  const rows = await query<{ group_id: string; n: string }>(
    `SELECT group_id, COUNT(*)::text AS n FROM athlete_groups WHERE tenant_id = $1 AND left_at IS NULL GROUP BY group_id`,
    [tenantId]
  );
  return new Map(rows.map((r) => [r.group_id, Number(r.n)]));
}

/** Status of every group's week (or one group's). */
export async function getWeekStatuses(weekStart: Date, groupId?: string): Promise<WeekPublicationStatus[]> {
  const ws = weekKey(weekStart);
  const [groups, sessions, counts, settings] = await Promise.all([
    listDocs("groups") as Promise<any[]>,
    weekSessions(groupId, weekStart),
    recipientCounts(),
    listDocs("app_settings") as Promise<any[]>,
  ]);
  const pubs = new Map<string, WeekPublication>();
  for (const s of settings) if (typeof s.id === "string" && s.id.startsWith("pub-") && s.weekStart === ws) pubs.set(s.groupId, s);

  const out: WeekPublicationStatus[] = [];
  for (const g of groups) {
    if (groupId && g.id !== groupId) continue;
    const mine = sessions.filter((o) => o.groupId === g.id);
    const live = mine.filter((o) => o.status !== "cancelled");
    const withContent = live.filter((o) => !!o.plannedTraining).length;
    const pub = pubs.get(g.id);
    let state: WeekPublicationStatus["state"] = "draft";
    let changes: number | undefined;
    if (pub) {
      const was = new Map(pub.sessions.map((p) => [p.id, p]));
      const now = new Map(mine.map((o) => [o.id, snapshotOf(o)]));
      let diff = 0;
      for (const [id, n] of now) {
        const p = was.get(id);
        if (!p || p.startTime !== n.startTime || p.endTime !== n.endTime || p.cancelled !== n.cancelled || p.contentKey !== n.contentKey) diff++;
      }
      for (const id of was.keys()) if (!now.has(id)) diff++;
      state = diff ? "pending" : "published";
      changes = diff || undefined;
    }
    out.push({
      groupId: g.id,
      groupName: g.name,
      weekStart: ws,
      state,
      sessions: live.length,
      withContent,
      recipients: counts.get(g.id) ?? 0,
      publishedAt: pub?.publishedAt,
      changes,
      ready: live.length > 0 && withContent === live.length,
    });
  }
  return out;
}

/** Publish (or re-publish) one group's week: the snapshot becomes what the athletes are given. */
export async function publishWeek(groupId: string, weekStart: Date): Promise<WeekPublicationStatus | null> {
  const group = await getDoc("groups", groupId);
  if (!group) return null;
  const ws = weekKey(weekStart);
  const [sessions, counts] = await Promise.all([weekSessions(groupId, weekStart), recipientCounts()]);
  const doc: WeekPublication = {
    id: pubId(groupId, ws),
    groupId,
    weekStart: ws,
    publishedAt: new Date().toISOString(),
    recipients: counts.get(groupId) ?? 0,
    sessions: sessions.map(snapshotOf),
  };
  await upsertDoc("app_settings", doc.id, doc);
  return (await getWeekStatuses(weekStart, groupId))[0] ?? null;
}

/** "Publish everything that is ready": groups whose week has sessions, all with workouts, and is not already up to date. */
export async function publishAllReady(weekStart: Date): Promise<{ published: WeekPublicationStatus[]; skipped: number }> {
  const statuses = await getWeekStatuses(weekStart);
  const todo = statuses.filter((s) => s.ready && s.state !== "published");
  const published: WeekPublicationStatus[] = [];
  for (const s of todo) {
    const r = await publishWeek(s.groupId, weekStart);
    if (r) published.push(r);
  }
  return { published, skipped: statuses.filter((s) => s.sessions > 0 && s.state !== "published").length - published.length };
}
