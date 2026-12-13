import { Router } from "express";
import { getDoc, upsertDoc, deleteDoc } from "../db";
import { validate } from "../validation/middleware";
import { staffCreateSchema, staffUpdateSchema } from "../validation/schemas";
import { logger } from "../utils/logger";
import { renameCoachEverywhere } from "../services/staffNames";
import { listWithMonth, monthKey, normalizeStaff, summaryFor } from "../services/staffService";

const router = Router();

// GET all staff, with the current month's hours
router.get("/", async (_req, res) => {
  logger.info("GET /staff");
  res.json(await listWithMonth());
});

// GET one staff member's monthly summary (?month=YYYY-MM, default: this month)
router.get("/:id/summary", async (req, res) => {
  const { id } = req.params as { id: string };
  const doc = await getDoc("staff", id);
  if (!doc) return res.status(404).json({ message: "Staff member not found", error: { code: "NOT_FOUND" } });

  const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : monthKey(new Date());
  res.json(await summaryFor(normalizeStaff(doc), month));
});

// GET one staff member
router.get("/:id", async (req, res) => {
  const { id } = req.params as { id: string };
  const doc = await getDoc("staff", id);
  if (!doc) return res.status(404).json({ message: "Staff member not found", error: { code: "NOT_FOUND" } });
  res.json(normalizeStaff(doc));
});

// CREATE
router.post("/", validate(staffCreateSchema), async (req, res) => {
  const id = Date.now().toString();
  const staff = normalizeStaff({ ...req.body, id, createdAt: new Date().toISOString() });
  await upsertDoc("staff", id, staff);
  logger.info(`Staff created: ${id}`);
  res.status(201).json(staff);
});

// UPDATE (merge)
router.put("/:id", validate(staffUpdateSchema), async (req, res) => {
  const { id } = req.params as { id: string };
  const existing = await getDoc("staff", id);
  if (!existing) return res.status(404).json({ message: "Staff member not found", error: { code: "NOT_FOUND" } });

  const updated = normalizeStaff({ ...existing, ...req.body, id });
  await upsertDoc("staff", id, updated);
  if (updated.name && updated.name !== existing.name) await renameCoachEverywhere(id, updated.name);
  res.json(updated);
});

// DELETE
router.delete("/:id", async (req, res) => {
  const { id } = req.params as { id: string };
  if (!(await getDoc("staff", id))) {
    return res.status(404).json({ message: "Staff member not found", error: { code: "NOT_FOUND" } });
  }
  await deleteDoc("staff", id);
  res.json({ message: "Deleted", id });
});

export default router;
