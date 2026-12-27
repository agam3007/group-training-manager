import { Router } from "express";
import { getNote, setNote, copyWeek, copyPreviousWeek, listTemplates, saveTemplate, applyTemplate, deleteTemplate, listEvents, saveEvent, deleteEvent } from "../services/weekToolsService";
import { parseWeekStart } from "../services/publicationService";
import { getDoc } from "../db";
import { logger } from "../utils/logger";

const router = Router();
const bad = (res: any, message: string) => res.status(400).json({ message });

// ---- week note ----
router.get("/note", async (req, res) => {
  const ws = parseWeekStart(req.query.weekStart);
  if (!ws || !req.query.groupId) return bad(res, "groupId and weekStart are required");
  res.json({ text: await getNote(String(req.query.groupId), ws) });
});
router.put("/note", async (req, res) => {
  const ws = parseWeekStart(req.body?.weekStart);
  if (!ws || !req.body?.groupId) return bad(res, "groupId and weekStart are required");
  res.json({ text: await setNote(String(req.body.groupId), ws, String(req.body.text ?? "")) });
});

// ---- copy a week into following weeks / other groups ----
router.post("/copy", async (req, res) => {
  const b = req.body ?? {};
  const ws = parseWeekStart(b.weekStart);
  if (!ws || !b.groupId || !(await getDoc("groups", String(b.groupId)))) return bad(res, "a valid groupId and weekStart are required");
  const result = await copyWeek(
    {
      groupId: String(b.groupId),
      weekStart: String(b.weekStart),
      weeksAhead: Math.max(0, Math.min(26, Number(b.weeksAhead) || 0)),
      otherGroupIds: Array.isArray(b.otherGroupIds) ? b.otherGroupIds.map(String) : [],
      scalePercent: Math.max(10, Math.min(300, Number(b.scalePercent) || 100)),
      overwrite: !!b.overwrite,
    },
    ws
  );
  logger.info(`Week copied: group ${b.groupId} ${b.weekStart} -> ${JSON.stringify(result)}`);
  res.json(result);
});

// ---- copy the week before into this one (a group, an athlete's personal sessions, or every group) ----
router.post("/copy-previous", async (req, res) => {
  const b = req.body ?? {};
  const ws = parseWeekStart(b.weekStart);
  if (!ws) return bad(res, "weekStart is required");
  if (b.groupId && !(await getDoc("groups", String(b.groupId)))) return bad(res, "unknown groupId");
  if (b.athleteId && !(await getDoc("athletes", String(b.athleteId)))) return bad(res, "unknown athleteId");
  const result = await copyPreviousWeek(
    {
      groupId: b.groupId ? String(b.groupId) : undefined,
      athleteId: !b.groupId && b.athleteId ? String(b.athleteId) : undefined,
      weekStart: String(b.weekStart),
      overwrite: !!b.overwrite,
      mode: b.mode === "structure" ? "structure" : "workouts",
      dryRun: !!b.dryRun,
    },
    ws
  );
  if (!b.dryRun) logger.info(`Previous week copied into ${b.weekStart}${b.mode === "structure" ? " (structure only)" : ""} (${b.groupId ? `group ${b.groupId}` : b.athleteId ? `athlete ${b.athleteId}` : "all groups"}): ${JSON.stringify(result)}`);
  res.json(result);
});

// ---- templates ----
router.get("/templates", async (_req, res) => res.json(await listTemplates()));
router.post("/templates", async (req, res) => {
  const ws = parseWeekStart(req.body?.weekStart);
  const name = String(req.body?.name ?? "").trim();
  if (!ws || !req.body?.groupId || !name) return bad(res, "name, groupId and weekStart are required");
  const tpl = await saveTemplate(name, String(req.body.groupId), ws);
  if (!tpl) return bad(res, "This week has no workouts to save");
  res.status(201).json(tpl);
});
router.post("/templates/:id/apply", async (req, res) => {
  const ws = parseWeekStart(req.body?.weekStart);
  if (!ws || !req.body?.groupId) return bad(res, "groupId and weekStart are required");
  const result = await applyTemplate(String(req.params.id), String(req.body.groupId), ws, !!req.body.overwrite);
  if (!result) return res.status(404).json({ message: "Template not found", error: { code: "NOT_FOUND" } });
  res.json(result);
});
router.delete("/templates/:id", async (req, res) => {
  await deleteTemplate(String(req.params.id));
  res.json({ message: "Deleted" });
});

// ---- events ----
router.get("/events", async (req, res) => {
  const from = new Date(String(req.query.from));
  const to = new Date(String(req.query.to));
  if (isNaN(from.getTime()) || isNaN(to.getTime())) return bad(res, "from and to (ISO dates) are required");
  res.json(await listEvents(from, to));
});
const eventOk = (b: any) => b?.title?.trim() && !isNaN(new Date(b.startTime).getTime()) && !isNaN(new Date(b.endTime).getTime()) && new Date(b.endTime) > new Date(b.startTime);
router.post("/events", async (req, res) => {
  if (!eventOk(req.body)) return bad(res, "title, startTime and endTime (end after start) are required");
  res.status(201).json(await saveEvent(req.body));
});
router.put("/events/:id", async (req, res) => {
  if (!eventOk(req.body)) return bad(res, "title, startTime and endTime (end after start) are required");
  res.json(await saveEvent(req.body, String(req.params.id)));
});
router.delete("/events/:id", async (req, res) => {
  await deleteEvent(String(req.params.id));
  res.json({ message: "Deleted" });
});

export default router;
