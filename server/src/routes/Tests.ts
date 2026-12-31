import { Router } from "express";
import { z } from "zod";
import { validate } from "../validation/middleware";
import { deleteProtocol, dismissRun, getRunView, listProtocols, recomputeRun, saveProtocol, saveRun } from "../services/testService";
import { logger } from "../utils/logger";

const router = Router();

const n = z.number().finite().nonnegative();
const segData = z.object({ sec: n.optional(), meters: n.optional(), avgPower: n.optional(), avgHr: n.optional(), maxHr: n.optional() });
const picks = z.object({ A: z.array(z.number().int().nonnegative()).optional(), B: z.array(z.number().int().nonnegative()).optional() });
const manual = z.object({ A: segData.optional(), B: segData.optional() });
const athlete = z.string().min(1);
const computeSchema = z.object({ athleteId: athlete, picks: picks.optional(), manual: manual.optional() });
const saveSchema = z.object({
  athleteId: athlete,
  values: z.record(z.string(), z.number().finite().positive()),
  picks: picks.optional(),
  manual: manual.optional(),
  zones: z.array(z.enum(["power", "hr", "pace"])).optional(),
});

const failed = (res: any, what: string, e: unknown) => {
  logger.error(`${what}: ${String(e)}`);
  res.status(500).json({ message: `${what} failed` });
};

// ---- protocols (library) ----
router.get("/protocols", async (_req, res) => {
  try {
    res.json(await listProtocols());
  } catch (e) {
    failed(res, "List test protocols", e);
  }
});
router.post("/protocols", async (req, res) => {
  const p = await saveProtocol(undefined, req.body ?? {});
  res.status(201).json(p);
});
router.put("/protocols/:id", async (req, res) => {
  const p = await saveProtocol(String(req.params.id), req.body ?? {});
  if (!p) return res.status(404).json({ message: "Protocol not found" });
  res.json(p);
});
router.delete("/protocols/:id", async (req, res) => {
  if (!(await deleteProtocol(String(req.params.id)))) return res.status(404).json({ message: "Protocol not found" });
  res.json({ message: "Protocol deleted" });
});

// ---- a test done in a session (one athlete) ----
// GET /tests/runs/:occId?athleteId= - the result window: laps, the lap found, the values, the athlete's zones
router.get("/runs/:occId", async (req, res) => {
  const athleteId = String(req.query.athleteId ?? "");
  if (!athleteId) return res.status(400).json({ message: "athleteId is required" });
  try {
    const view = await getRunView(String(req.params.occId), athleteId);
    if (!view) return res.status(404).json({ message: "Not a test session", error: { code: "NOT_FOUND" } });
    res.json(view);
  } catch (e) {
    failed(res, "Test result", e);
  }
});
// POST /tests/runs/:occId/compute - the result from other laps or typed data
router.post("/runs/:occId/compute", validate(computeSchema), async (req, res) => {
  try {
    const view = await recomputeRun(String(req.params.occId), req.body.athleteId, req.body);
    if (!view) return res.status(404).json({ message: "Not a test session", error: { code: "NOT_FOUND" } });
    res.json(view);
  } catch (e) {
    failed(res, "Test compute", e);
  }
});
// POST /tests/runs/:occId/save - on the athlete, with the approved zones (and in Intervals)
router.post("/runs/:occId/save", validate(saveSchema), async (req, res) => {
  try {
    const view = await saveRun(String(req.params.occId), req.body.athleteId, req.body);
    if (!view) return res.status(404).json({ message: "Not a test session", error: { code: "NOT_FOUND" } });
    res.json(view);
  } catch (e) {
    failed(res, "Test save", e);
  }
});
router.post("/runs/:occId/dismiss", validate(z.object({ athleteId: athlete })), async (req, res) => {
  if (!(await dismissRun(String(req.params.occId), req.body.athleteId))) return res.status(404).json({ message: "Not a test session" });
  res.json({ ok: true });
});

export default router;
