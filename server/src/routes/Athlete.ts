import { Router } from "express";
import { listDocs, getDoc, upsertDoc, deleteDoc, getTenantId, query } from "../db";
import { validate } from "../validation/middleware";
import { athleteCreateSchema, athleteUpdateSchema } from "../validation/schemas";
import { logger } from "../utils/logger";
import { getAthleteAnalytics } from "../services/athleteAnalyticsService";
import { attachGoals, deleteGoalsOf } from "../services/goalService";

const router = Router();

// GET all athletes
router.get("/", async (_req, res) => {
  logger.info("GET /athletes");
  res.json(await attachGoals(await listDocs("athletes"), "athlete"));
});

// GET athlete by ID
// GET athlete analytics (attendance + planned weekly volume)
router.get("/:id/analytics", async (req, res) => {
  const { id } = req.params as { id: string };
  if (!(await getDoc("athletes", id))) {
    return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  }
  res.json(await getAthleteAnalytics(id));
});

router.get("/:id", async (req, res) => {
  const { id } = req.params as { id: string };
  logger.info(`GET athlete ${id}`);

  const athlete = await getDoc("athletes", id);

  if (!athlete) {
    logger.info(`Athlete ${id} not found`);
    return res.status(404).json({
      message: "Athlete not found",
      error: { code: "NOT_FOUND" },
    });
  }

  res.json((await attachGoals([athlete], "athlete"))[0]);
});

// GET athletes by group
router.get("/group/:groupId", async (req, res) => {
  const { groupId } = req.params;
  logger.info(`GET athletes for group ${groupId}`);

  const athletes = await listDocs("athletes");
  res.json(athletes.filter((a: any) => Array.isArray(a.groups) && a.groups.includes(groupId)));
});

// CREATE athlete — F0.3: validation + accepts ALL documented fields (fix 4.17)
router.post("/", validate(athleteCreateSchema), async (req, res) => {
  const b = req.body;

  const newAthlete = {
    id: Date.now().toString(),
    name: b.name,
    level: b.level,
    age: b.age,
    birthDate: b.birthDate,
    phone: b.phone,
    email: b.email,
    parentPhone: b.parentPhone,
    notes: b.notes,
    groups: b.groups || [],
    height: b.height,
    weight: b.weight,
    restingHR: b.restingHR,
    maxHR: b.maxHR,
    experience: b.experience,
    tests: [],
    goals: [],
    zones: {},
  };

  await upsertDoc("athletes", newAthlete.id, newAthlete);

  logger.info(`Athlete created: ${newAthlete.name}`);

  res.status(201).json(newAthlete);
});

// UPDATE athlete
router.put("/:id", validate(athleteUpdateSchema), async (req, res) => {
  const { id } = req.params as { id: string };
  logger.info(`UPDATE athlete ${id}`);

  const existing = await getDoc("athletes", id);

  if (!existing) {
    return res.status(404).json({
      message: "Athlete not found",
      error: { code: "NOT_FOUND" },
    });
  }

  const updatedAthlete = {
    ...existing,
    ...req.body,
    goals: existing.goals, // goals live in goal_events now (PUT /goals)
    tests: req.body.tests ?? existing.tests,
    zones: req.body.zones ?? existing.zones,
  };

  await upsertDoc("athletes", id, updatedAthlete);

  res.json(updatedAthlete);
});

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/**
 * LEAVE — the athlete stops (subscription ended, quit the group...). Nothing is deleted:
 * status becomes "inactive", the reason is recorded and every active group membership ends
 * (rows stay as history). { reason, date?: YYYY-MM-DD }
 */
router.post("/:id/leave", async (req, res) => {
  const { id } = req.params as { id: string };
  const { reason, date } = req.body as { reason?: string; date?: string };

  const existing: any = await getDoc("athletes", id);
  if (!existing) return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  if (!reason?.trim()) return res.status(400).json({ message: "reason is required" });
  if (date && !isoDay.test(date)) return res.status(400).json({ message: "date must be YYYY-MM-DD" });

  const day = date || new Date().toISOString().slice(0, 10);
  const tenantId = await getTenantId();
  await query(
    `UPDATE athlete_groups SET left_at = now(), end_reason = $3
     WHERE tenant_id = $1 AND athlete_id = $2 AND left_at IS NULL`,
    [tenantId, id, reason.trim()]
  );

  const updated = {
    ...existing,
    status: "inactive",
    inactiveSince: day,
    leaveReason: reason.trim(),
    statusHistory: [...(existing.statusHistory ?? []), { status: "inactive", date: day, reason: reason.trim() }],
  };
  await upsertDoc("athletes", id, updated);

  logger.info(`Athlete ${id} left: ${reason.trim()}`);
  res.json(updated);
});

// REACTIVATE — the athlete returns. Groups are not restored: they join again on purpose.
router.post("/:id/reactivate", async (req, res) => {
  const { id } = req.params as { id: string };
  const existing: any = await getDoc("athletes", id);
  if (!existing) return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });

  const { inactiveSince: _s, leaveReason: _r, ...rest } = existing;
  const updated = {
    ...rest,
    status: "active",
    statusHistory: [...(existing.statusHistory ?? []), { status: "active", date: new Date().toISOString().slice(0, 10) }],
  };
  await upsertDoc("athletes", id, updated);

  logger.info(`Athlete ${id} reactivated`);
  res.json(updated);
});

// DELETE athlete — F0.3: 404 when not found (fix 4.15)
router.delete("/:id", async (req, res) => {
  const { id } = req.params as { id: string };
  logger.info(`DELETE athlete ${id}`);

  const existing = await getDoc("athletes", id);

  if (!existing) {
    return res.status(404).json({
      message: "Athlete not found",
      error: { code: "NOT_FOUND" },
    });
  }

  await deleteDoc("athletes", id);
  await deleteGoalsOf(id);

  res.json({ message: "Athlete deleted", athlete: existing });
});

export default router;