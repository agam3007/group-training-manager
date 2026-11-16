/**
 * Goal events (doc 18 §6): the goals of athletes and groups, individual race plans, and the dashboard alert.
 * The embedded `goals` arrays are retired: reads attach the goals of the entity (legacy fields kept for
 * the existing screens); writes go through /goals.
 */
import { listDocs, getDoc, deleteDoc, query, getTenantId } from "../db";
import type { GoalEvent, GoalAthletePlan, GoalParticipant, GoalAlert, GoalAlertSettings } from "@shared/types";

const DAY_MS = 86_400_000;

/** Defaults until the organization sets its own (Settings → race alerts). */
export const DEFAULT_ALERT_SETTINGS: GoalAlertSettings = {
  A: { enabled: true, windowDays: 30, warningDays: 14, dangerDays: 7 },
  B: { enabled: true, windowDays: 14, warningDays: 7, dangerDays: 3 },
  C: { enabled: false, windowDays: 7, warningDays: 3, dangerDays: 1 },
};

export async function getAlertSettings(): Promise<GoalAlertSettings> {
  const saved = (await getDoc("app_settings", "goal-alerts").catch(() => null)) as Partial<GoalAlertSettings> | null;
  return {
    A: { ...DEFAULT_ALERT_SETTINGS.A, ...saved?.A },
    B: { ...DEFAULT_ALERT_SETTINGS.B, ...saved?.B },
    C: { ...DEFAULT_ALERT_SETTINGS.C, ...saved?.C },
  };
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / DAY_MS);
}

/** Athletes a goal applies to: the owner athlete, or the members of the owner group on the goal's date. */
export async function participantIds(goal: GoalEvent): Promise<string[]> {
  if (goal.ownerType === "athlete") return [goal.ownerId];
  const tenantId = await getTenantId();
  const day = new Date(`${goal.date}T23:59:59`);
  const rows = await query<{ athlete_id: string }>(
    `SELECT DISTINCT athlete_id FROM athlete_groups
     WHERE tenant_id = $1 AND group_id = $2 AND joined_at <= $3 AND (left_at IS NULL OR left_at >= $4)`,
    [tenantId, goal.ownerId, day.toISOString(), new Date(`${goal.date}T00:00:00`).toISOString()]
  );
  return rows.map((r) => r.athlete_id);
}

export async function getParticipants(goal: GoalEvent): Promise<GoalParticipant[]> {
  const [ids, plans, athletes] = await Promise.all([
    participantIds(goal),
    listDocs("goal_athlete_plans") as Promise<GoalAthletePlan[]>,
    listDocs("athletes"),
  ]);
  const mine = plans.filter((p) => p.goalId === goal.id);
  const all = new Set([...ids, ...mine.map((p) => p.athleteId)]); // keep athletes who left but already have a plan
  const name = new Map<string, string>(athletes.map((a: any) => [a.id, a.name]));
  return [...all]
    .filter((id) => name.has(id))
    .map((id) => {
      const p = mine.find((x) => x.athleteId === id);
      return { athleteId: id, athleteName: name.get(id)!, plan: p?.plan, review: p?.review };
    })
    .sort((a, b) => a.athleteName.localeCompare(b.athleteName));
}

const hasText = (o?: Record<string, string>) => !!o && Object.values(o).some((v) => v && v.trim());

/** Races coming up inside their priority's alert window (org settings), with how many athletes still have no plan. */
export async function getGoalAlerts(now = new Date()): Promise<GoalAlert[]> {
  const settings = await getAlertSettings();
  const [goals, groups, athletes] = await Promise.all([
    listDocs("goal_events") as Promise<GoalEvent[]>,
    listDocs("groups"),
    listDocs("athletes"),
  ]);
  const owner = new Map<string, string>([...groups, ...athletes].map((o: any) => [o.id, o.name]));
  const out: GoalAlert[] = [];
  for (const g of goals) {
    if (g.kind !== "race" || !g.priority) continue;
    const rule = settings[g.priority];
    if (!rule.enabled) continue;
    const daysLeft = daysUntil(g.date, now);
    if (daysLeft < 0 || daysLeft > rule.windowDays) continue;
    const people = await getParticipants(g);
    out.push({
      goal: g,
      priority: g.priority,
      ownerName: owner.get(g.ownerId) ?? "",
      daysLeft,
      level: daysLeft <= rule.dangerDays ? "danger" : daysLeft <= rule.warningDays ? "warning" : "info",
      participants: people.length,
      withoutPlan: people.filter((p) => !hasText(p.plan)).length,
    });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

function legacyShape(g: GoalEvent, per?: GoalAthletePlan, fromGroup = false) {
  return {
    ...g,
    plan: per ? per.plan : g.plan,
    review: per ? per.review : g.review,
    fromGroup,
    // legacy Goal fields
    type: g.kind === "race" ? "race" : "general",
    raceName: g.kind === "race" || g.kind === "test" ? g.distance : undefined,
  };
}

/** Deleting an athlete / group removes their goals (and the plans of those goals) too. */
export async function deleteGoalsOf(ownerId: string): Promise<void> {
  const all = (await listDocs("goal_events")) as GoalEvent[];
  const plans = (await listDocs("goal_athlete_plans")) as GoalAthletePlan[];
  for (const g of all) {
    if (g.ownerId !== ownerId) continue;
    for (const p of plans) if (p.goalId === g.id) await deleteDoc("goal_athlete_plans", p.id);
    await deleteDoc("goal_events", g.id);
  }
  // an athlete that is deleted also loses their plans on group goals
  for (const p of plans) if (p.athleteId === ownerId) await deleteDoc("goal_athlete_plans", p.id).catch(() => undefined);
}

/**
 * Athletes get their own goals AND the goals of the groups they belong to (flagged `fromGroup`),
 * each with that athlete's individual plan / review. Groups get their own goals.
 */
export async function attachGoals<T extends { id: string }>(docs: T[], ownerType: "group" | "athlete"): Promise<(T & { goals: unknown[] })[]> {
  const [all, plans] = await Promise.all([
    listDocs("goal_events") as Promise<GoalEvent[]>,
    listDocs("goal_athlete_plans") as Promise<GoalAthletePlan[]>,
  ]);
  const byOwner = new Map<string, GoalEvent[]>();
  for (const g of all) byOwner.set(g.ownerId, [...(byOwner.get(g.ownerId) ?? []), g]);

  if (ownerType === "group") {
    return docs.map((d) => ({
      ...d,
      goals: (byOwner.get(d.id) ?? []).sort((a, b) => a.date.localeCompare(b.date)).map((g) => legacyShape(g)),
    }));
  }

  const tenantId = await getTenantId();
  const memberships = await query<{ athlete_id: string; group_id: string; joined_at: string; left_at: string | null }>(
    `SELECT athlete_id, group_id, joined_at, left_at FROM athlete_groups WHERE tenant_id = $1`,
    [tenantId]
  );
  return docs.map((d) => {
    const own = (byOwner.get(d.id) ?? []).map((g) => ({ g, fromGroup: false }));
    const viaGroups = memberships
      .filter((m) => m.athlete_id === d.id)
      .flatMap((m) =>
        (byOwner.get(m.group_id) ?? [])
          .filter((g) => new Date(m.joined_at) <= new Date(`${g.date}T23:59:59`) && (!m.left_at || new Date(m.left_at) >= new Date(`${g.date}T00:00:00`)))
          .map((g) => ({ g, fromGroup: true }))
      );
    const seen = new Set<string>();
    const goals = [...own, ...viaGroups]
      .filter(({ g }) => (seen.has(g.id) ? false : (seen.add(g.id), true)))
      .sort((a, b) => a.g.date.localeCompare(b.g.date))
      .map(({ g, fromGroup }) => legacyShape(g, plans.find((p) => p.goalId === g.id && p.athleteId === d.id), fromGroup));
    return { ...d, goals };
  });
}
