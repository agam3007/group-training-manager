import { Router } from "express";
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import { validate } from "../validation/middleware";
import { groupCreateSchema, groupUpdateSchema } from "../validation/schemas";
import { logger } from "../utils/logger";
import { getGroupAnalytics } from "../services/groupAnalyticsService";
import { attachGoals, deleteGoalsOf } from "../services/goalService";
import { withStaffNames } from "../services/staffNames";

const router = Router();

// GET group analytics (attendance + planned volume)
router.get("/:id/analytics", async (req, res) => {
  const { id } = req.params as { id: string };
  if (!(await getDoc("groups", id))) return res.status(404).json({ message: "Group not found" });
  res.json(await getGroupAnalytics(id));
});

// GET group by ID
router.get("/:id", async (req, res) => {
  const { id } = req.params as { id: string };

  const group = await getDoc("groups", id);

  if (!group) {
    logger.error(`Group not found: ${id}`);
    return res.status(404).json({ message: "Group not found" });
  }

  logger.info(`GET /groups/${id}`);
  res.json((await attachGoals(await withStaffNames([group]), "group"))[0]);
});

// GET all groups
router.get("/", async (_req, res) => {
  logger.info("GET /groups");
  res.json(await attachGoals(await withStaffNames(await listDocs("groups")), "group"));
});

// CREATE group
router.post("/", validate(groupCreateSchema), async (req, res) => {
  const newGroup = {
    id: Date.now().toString(),
    name: req.body.name,
    coach: req.body.coach,
    level: req.body.level,
    sport: req.body.sport,
    schedule: req.body.schedule || [],
  };

  await upsertDoc("groups", newGroup.id, newGroup);

  logger.info(`Group created: ${newGroup.name}`);

  res.status(201).json(newGroup);
});

// UPDATE group
router.put("/:id", validate(groupUpdateSchema), async (req, res) => {
  const { id } = req.params as { id: string };

  const existing = await getDoc("groups", id);

  if (!existing) {
    logger.error(`Group not found: ${id}`);
    return res.status(404).json({ message: "Group not found" });
  }

  const updatedGroup = { ...existing, ...req.body, id, goals: existing.goals }; // goals live in goal_events now

  await upsertDoc("groups", id, updatedGroup);

  logger.info(`Group updated: ${updatedGroup.name}`);

  res.json((await withStaffNames([updatedGroup]))[0]);
});

// DELETE group (memberships cascade via FK)
router.delete("/:id", async (req, res) => {
  const { id } = req.params as { id: string };

  const existing = await getDoc("groups", id);

  if (!existing) {
    logger.error(`Group not found for delete: ${id}`);
    return res.status(404).json({ message: "Group not found" });
  }

  await deleteDoc("groups", id);
  await deleteGoalsOf(id);

  logger.info(`Group deleted: ${existing.name}`);

  res.json({ message: "Group deleted", group: existing });
});

export default router;