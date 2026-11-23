import { Router } from "express";
import { getWeekStatuses, publishWeek, publishAllReady, parseWeekStart } from "../services/publicationService";
import { logger } from "../utils/logger";

const router = Router();

// GET /publications/status?weekStart=YYYY-MM-DD[&groupId=]  (publishing state of each group's week)
router.get("/status", async (req, res) => {
  const weekStart = parseWeekStart(req.query.weekStart);
  if (!weekStart) return res.status(400).json({ message: "weekStart (YYYY-MM-DD) is required" });
  res.json(await getWeekStatuses(weekStart, req.query.groupId ? String(req.query.groupId) : undefined));
});

// POST /publications/publish { groupId, weekStart }
router.post("/publish", async (req, res) => {
  const weekStart = parseWeekStart(req.body?.weekStart);
  if (!weekStart || !req.body?.groupId) return res.status(400).json({ message: "groupId and weekStart are required" });
  const status = await publishWeek(String(req.body.groupId), weekStart);
  if (!status) return res.status(404).json({ message: "Group not found", error: { code: "NOT_FOUND" } });
  logger.info(`Week published: group ${req.body.groupId} ${req.body.weekStart}`);
  res.json(status);
});

// POST /publications/publish-all { weekStart }  (every group whose week is ready)
router.post("/publish-all", async (req, res) => {
  const weekStart = parseWeekStart(req.body?.weekStart);
  if (!weekStart) return res.status(400).json({ message: "weekStart (YYYY-MM-DD) is required" });
  const result = await publishAllReady(weekStart);
  logger.info(`Publish all ready: ${result.published.length} groups for ${req.body.weekStart}`);
  res.json(result);
});

export default router;
