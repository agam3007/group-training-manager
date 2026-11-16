import { Router } from "express";
import { getDoc, upsertDoc, deleteDoc, listDocs } from "../db";
import { validate } from "../validation/middleware";
import { goalEventSchema, goalAthletePlanSchema, goalAlertSettingsSchema } from "../validation/schemas";
import { getParticipants, getGoalAlerts, getAlertSettings } from "../services/goalService";
import { logger } from "../utils/logger";
import type { GoalEvent, GoalAthletePlan } from "@shared/types";

const router = Router();

// GET /goals?from=YYYY-MM-DD&to=YYYY-MM-DD[&ownerType=&ownerId=]  (date range overlaps [from, to])
router.get("/", async (req, res) => {
  const { from, to, ownerType, ownerId } = req.query;
  const all = (await listDocs("goal_events")) as GoalEvent[];
  const out = all
    .filter((g) => (!ownerType || g.ownerType === ownerType) && (!ownerId || g.ownerId === ownerId))
    .filter((g) => (!to || g.date <= String(to)) && (!from || (g.endDate ?? g.date) >= String(from)))
    .sort((a, b) => a.date.localeCompare(b.date));
  res.json(out);
});

// GET /goals/alerts — target races (A) coming up, with how many athletes still have no plan
router.get("/alerts", async (_req, res) => {
  res.json(await getGoalAlerts());
});

// GET / PUT /goals/alert-settings — when each race priority raises a dashboard alert (org setting)
router.get("/alert-settings", async (_req, res) => {
  res.json(await getAlertSettings());
});
router.put("/alert-settings", validate(goalAlertSettingsSchema), async (req, res) => {
  await upsertDoc("app_settings", "goal-alerts", req.body);
  res.json(await getAlertSettings());
});

async function ownerExists(ownerType: string, ownerId: string) {
  return !!(await getDoc(ownerType === "group" ? "groups" : "athletes", ownerId));
}

// POST /goals
router.post("/", validate(goalEventSchema), async (req, res) => {
  const b = req.body;
  if (!(await ownerExists(b.ownerType, b.ownerId))) {
    return res.status(404).json({ message: "Owner not found", error: { code: "NOT_FOUND" } });
  }
  const goal: GoalEvent = {
    ...b,
    id: crypto.randomUUID(),
    priority: b.kind === "race" ? b.priority ?? "B" : b.priority,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("goal_events", goal.id, goal);
  logger.info(`Goal event created: ${goal.kind} ${goal.title}`);
  res.status(201).json(goal);
});

// PUT /goals/:id
router.put("/:id", validate(goalEventSchema), async (req, res) => {
  const id = String(req.params.id);
  const existing = (await getDoc("goal_events", id)) as GoalEvent | null;
  if (!existing) return res.status(404).json({ message: "Goal not found", error: { code: "NOT_FOUND" } });
  const b = req.body;
  if (!(await ownerExists(b.ownerType, b.ownerId))) {
    return res.status(404).json({ message: "Owner not found", error: { code: "NOT_FOUND" } });
  }
  const goal: GoalEvent = {
    ...existing,
    ...b,
    id,
    priority: b.kind === "race" ? b.priority ?? existing.priority ?? "B" : b.priority,
    createdAt: existing.createdAt,
  };
  await upsertDoc("goal_events", id, goal);
  res.json(goal);
});

// GET /goals/:id/athletes — the athletes this goal applies to, with their individual plan / review
router.get("/:id/athletes", async (req, res) => {
  const goal = (await getDoc("goal_events", String(req.params.id))) as GoalEvent | null;
  if (!goal) return res.status(404).json({ message: "Goal not found", error: { code: "NOT_FOUND" } });
  res.json(await getParticipants(goal));
});

// PUT /goals/:id/athletes/:athleteId — one athlete's plan and/or review (merged into what is saved)
router.put("/:id/athletes/:athleteId", validate(goalAthletePlanSchema), async (req, res) => {
  const goalId = String(req.params.id);
  const athleteId = String(req.params.athleteId);
  if (!(await getDoc("goal_events", goalId))) {
    return res.status(404).json({ message: "Goal not found", error: { code: "NOT_FOUND" } });
  }
  if (!(await getDoc("athletes", athleteId))) {
    return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  }
  const id = `${goalId}__${athleteId}`;
  const existing = (await getDoc("goal_athlete_plans", id)) as GoalAthletePlan | null;
  const doc: GoalAthletePlan = {
    id,
    goalId,
    athleteId,
    plan: req.body.plan ?? existing?.plan,
    review: req.body.review ?? existing?.review,
    updatedAt: new Date().toISOString(),
  };
  await upsertDoc("goal_athlete_plans", id, doc);
  res.json(doc);
});

// DELETE /goals/:id
router.delete("/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!(await getDoc("goal_events", id))) {
    return res.status(404).json({ message: "Goal not found", error: { code: "NOT_FOUND" } });
  }
  for (const p of (await listDocs("goal_athlete_plans")) as GoalAthletePlan[]) {
    if (p.goalId === id) await deleteDoc("goal_athlete_plans", p.id);
  }
  await deleteDoc("goal_events", id);
  res.json({ message: "Goal deleted" });
});

export default router;
