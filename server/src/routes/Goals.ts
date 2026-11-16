import { Router } from "express";
import { getDoc, upsertDoc, deleteDoc, listDocs } from "../db";
import { validate } from "../validation/middleware";
import { goalEventSchema } from "../validation/schemas";
import { logger } from "../utils/logger";
import type { GoalEvent } from "@shared/types";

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

// DELETE /goals/:id
router.delete("/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!(await getDoc("goal_events", id))) {
    return res.status(404).json({ message: "Goal not found", error: { code: "NOT_FOUND" } });
  }
  await deleteDoc("goal_events", id);
  res.json({ message: "Goal deleted" });
});

export default router;
