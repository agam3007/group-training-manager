import { Router } from "express";
import { getAthleteWeek, saveFeedback } from "../services/athletePortalService";
import { parseWeekStart } from "../services/publicationService";
import { getDoc } from "../db";

const router = Router();

// GET /athlete-portal/:athleteId/week?weekStart=YYYY-MM-DD - the athlete's week: only what the coach published
router.get("/:athleteId/week", async (req, res) => {
  const weekStart = parseWeekStart(req.query.weekStart);
  if (!weekStart) return res.status(400).json({ message: "weekStart (YYYY-MM-DD) is required" });
  const week = await getAthleteWeek(String(req.params.athleteId), weekStart);
  if (!week) return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  res.json(week);
});

// PUT /athlete-portal/:athleteId/sessions/:occId/feedback { rpe: 1-10, note? } - what the athlete reports after a session
router.put("/:athleteId/sessions/:occId/feedback", async (req, res) => {
  const rpe = Number(req.body?.rpe);
  if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) return res.status(400).json({ message: "rpe must be an integer from 1 to 10" });
  if (!(await getDoc("athletes", String(req.params.athleteId)))) return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  const note = typeof req.body.note === "string" ? req.body.note.slice(0, 1000) : undefined;
  res.json(await saveFeedback(String(req.params.athleteId), String(req.params.occId), rpe, note));
});

export default router;
