/**
 * The athlete side of publishing (doc 18 step 6): an athlete's week is built ONLY from what the coach published
 * (the publication snapshot), plus the athlete's own adaptations and personal sessions, plus the feedback (RPE)
 * the athlete reports after a session. Drafts and unpublished changes never reach this view.
 * Feedback is stored in app_settings (id `afb-<occurrenceId>-<athleteId>`).
 */
import { listDocs, getDoc, upsertDoc, query, getTenantId } from "../db";
import { getOccurrences } from "./occurrenceService";
import { attends, variantFor } from "./splitService";
import { pubId, weekKey } from "./publicationService";
import type { AthleteWeek, AthleteWeekSession, AthleteFeedback, WeekPublication, SessionAthletePlan, SessionSplit } from "@shared/types";

export const feedbackId = (occId: string, athleteId: string) => `afb-${occId}-${athleteId}`;

export async function getAthleteWeek(athleteId: string, weekStart: Date): Promise<AthleteWeek | null> {
  const athlete: any = await getDoc("athletes", athleteId);
  if (!athlete) return null;
  const ws = weekKey(weekStart);
  const end = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
  const tenantId = await getTenantId();

  // groups the athlete belonged to at some point this week
  const rows = await query<{ group_id: string; joined_at: string; left_at: string | null }>(
    `SELECT group_id, joined_at, left_at FROM athlete_groups WHERE tenant_id = $1 AND athlete_id = $2`,
    [tenantId, athleteId]
  );
  const mine = rows.filter((r) => new Date(r.joined_at) < end && (!r.left_at || new Date(r.left_at) >= weekStart));
  const groupDocs = (await listDocs("groups")) as any[];
  const [plans, settings, splitDocs] = await Promise.all([
    listDocs("session_athlete_plans") as Promise<SessionAthletePlan[]>,
    listDocs("app_settings") as Promise<any[]>,
    listDocs("session_splits") as Promise<SessionSplit[]>,
  ]);
  const splitById = new Map(splitDocs.map((x) => [x.id, x]));
  const planByOcc = new Map(plans.filter((p) => p.athleteId === athleteId).map((p) => [p.occurrenceId, p]));
  const feedbackByOcc = new Map<string, AthleteFeedback>();
  for (const s of settings) if (typeof s.id === "string" && s.id.startsWith("afb-") && s.athleteId === athleteId) feedbackByOcc.set(s.occurrenceId, s.feedback);
  const pubs = new Map<string, WeekPublication>();
  for (const s of settings) if (typeof s.id === "string" && s.id.startsWith("pub-") && s.weekStart === ws) pubs.set(s.groupId, s);

  const sessions: AthleteWeekSession[] = [];
  const groups: AthleteWeek["groups"] = [];

  for (const g of new Set(mine.map((r) => r.group_id))) {
    const group = groupDocs.find((x) => x.id === g);
    if (!group) continue;
    const pub = pubs.get(g);
    groups.push({ groupId: g, groupName: group.name, published: !!pub, publishedAt: pub?.publishedAt });
    if (!pub) continue;
    const periods = mine.filter((r) => r.group_id === g);
    for (const p of pub.sessions) {
      const t = new Date(p.startTime).getTime();
      if (!periods.some((r) => new Date(r.joined_at).getTime() <= t && (!r.left_at || new Date(r.left_at).getTime() >= t))) continue;
      // only the athlete's days (and one-time changes of this session)
      if (!attends(group, splitById.get(p.id), athleteId, p.id)) continue;
      const plan = planByOcc.get(p.id);
      // the athlete's level in this session (a personal plan wins over the level's version)
      const lv = variantFor(group, splitById.get(p.id), p.training, athleteId);
      const lvVariant = !plan ? lv?.variant : undefined;
      sessions.push({
        id: p.id,
        startTime: p.startTime,
        endTime: p.endTime,
        groupId: g,
        groupName: group.name,
        groupColor: group.color,
        cancelled: p.cancelled,
        title: plan?.mode === "replaced" ? plan.training?.title ?? p.title : lvVariant?.mode === "replaced" ? lvVariant.training?.title ?? p.title : p.title,
        training:
          plan?.mode === "replaced" && plan.training
            ? plan.training
            : lvVariant?.mode === "replaced" && lvVariant.training
              ? lvVariant.training
              : (p.training as any),
        adaptation: plan
          ? { mode: plan.mode, scale: plan.scale, note: plan.note }
          : lvVariant?.mode === "scaled"
            ? { mode: "adapted", scale: lvVariant.scale, note: lvVariant.note }
            : undefined,
        level: lv ? { name: lv.subgroup.name, lanes: lv.lanes, note: lvVariant?.mode === "replaced" ? lvVariant.note : undefined } : undefined,
        feedback: feedbackByOcc.get(p.id),
      });
    }
  }

  // the athlete's own extra sessions (written for them personally, not part of a group publication)
  for (const o of await getOccurrences(weekStart, end, { athleteId })) {
    if (!o.personal || o.athleteId !== athleteId || o.source) continue;
    sessions.push({
      id: o.id,
      startTime: o.startTime,
      endTime: o.endTime,
      timeOfDay: o.timeOfDay,
      groupId: "",
      groupName: "",
      cancelled: o.status === "cancelled",
      personal: true,
      title: o.title ?? o.plannedTraining?.title,
      training: o.plannedTraining,
      feedback: feedbackByOcc.get(o.id),
    });
  }

  sessions.sort((a, b) => a.startTime.localeCompare(b.startTime));
  return { athleteId, athleteName: athlete.name, weekStart: ws, groups, sessions };
}

/** What the athlete reports (RPE + note). Keeps the completion status and the workout as done, which are only set from the board. */
export async function saveFeedback(athleteId: string, occId: string, rpe: number, note?: string): Promise<AthleteFeedback> {
  const existing: any = await getDoc("app_settings", feedbackId(occId, athleteId));
  return writeFeedback(athleteId, occId, { status: existing?.feedback?.status, rpe, note, performed: existing?.feedback?.performed });
}

/** Replace one athlete's feedback on one session. */
export async function writeFeedback(athleteId: string, occId: string, body: Omit<AthleteFeedback, "at">): Promise<AthleteFeedback> {
  const feedback: AthleteFeedback = { status: body.status, rpe: body.rpe, note: body.note?.trim() || undefined, performed: body.performed, at: new Date().toISOString() };
  await upsertDoc("app_settings", feedbackId(occId, athleteId), { id: feedbackId(occId, athleteId), athleteId, occurrenceId: occId, feedback });
  return feedback;
}
