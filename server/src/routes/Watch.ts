import { Router } from "express";
import { z } from "zod";
import { getDoc } from "../db";
import { validate } from "../validation/middleware";
import { IntervalsError } from "../integrations/intervals/client";
import {
  adoptActivity,
  getWatchStatus,
  ignoreActivity,
  linkAthlete,
  sendSession,
  syncAthlete,
  unlinkAthlete,
  unplannedActivities,
  unsendSession,
  updateLink,
} from "../services/watchService";
import { logger } from "../utils/logger";

const router = Router();

const target = z.enum(["HR", "POWER", "PACE"]);
const targets = z.object({ run: target, bike: target, swim: target, gym: target }).partial();
const linkSchema = z.object({ externalId: z.string().trim().min(1).max(40), targets: targets.optional(), cues: targets.optional(), autoSend: z.boolean().optional() });
const patchSchema = z.object({ targets: targets.optional(), cues: targets.optional(), autoSend: z.boolean().optional() });

/** an Intervals failure as an answer the board can show */
function fail(res: any, err: unknown, what: string) {
  if (err instanceof IntervalsError) {
    logger.error(`${what}: ${err.message}`);
    const status = err.status === 401 || err.status === 403 ? 403 : err.status === 404 ? 404 : err.status === 503 ? 503 : 502;
    const code = err.status === 503 ? "NOT_CONFIGURED" : status === 403 ? "NO_ACCESS" : status === 404 ? "NOT_FOUND" : "PROVIDER";
    return res.status(status).json({ message: err.message, error: { code } });
  }
  logger.error(`${what}: ${err}`);
  return res.status(500).json({ message: "Watch request failed" });
}

// GET /watch/athletes/:id - is the watch available, and the athlete's link
router.get("/athletes/:id", async (req, res) => {
  try {
    res.json(await getWatchStatus(String(req.params.id)));
  } catch (err) {
    fail(res, err, "GET /watch/athletes/:id");
  }
});

// PUT /watch/athletes/:id { externalId, targets?, autoSend? } - link the athlete to their Intervals account
router.put("/athletes/:id", validate(linkSchema), async (req, res) => {
  const id = String(req.params.id);
  if (!(await getDoc("athletes", id))) return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  try {
    res.json(await linkAthlete(id, req.body));
  } catch (err) {
    fail(res, err, "PUT /watch/athletes/:id");
  }
});

// PATCH /watch/athletes/:id { targets?, autoSend? }
router.patch("/athletes/:id", validate(patchSchema), async (req, res) => {
  const link = await updateLink(String(req.params.id), req.body);
  if (!link) return res.status(404).json({ message: "Not linked", error: { code: "NOT_FOUND" } });
  res.json(link);
});

// DELETE /watch/athletes/:id - unlink (the coming sessions leave the watch)
router.delete("/athletes/:id", async (req, res) => {
  try {
    await unlinkAthlete(String(req.params.id));
    res.status(204).end();
  } catch (err) {
    fail(res, err, "DELETE /watch/athletes/:id");
  }
});

// POST /watch/athletes/:id/sync - send the coming sessions, pull the last activities
router.post("/athletes/:id/sync", async (req, res) => {
  try {
    const result = await syncAthlete(String(req.params.id));
    if (!result) return res.status(404).json({ message: "Not linked", error: { code: "NOT_FOUND" } });
    res.json(result);
  } catch (err) {
    fail(res, err, "POST /watch/athletes/:id/sync");
  }
});

// GET /watch/athletes/:id/activities?start=ISO&end=ISO - done on the watch, not planned
router.get("/athletes/:id/activities", async (req, res) => {
  const s = new Date(String(req.query.start));
  const e = new Date(String(req.query.end));
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return res.status(400).json({ message: "start and end are required (ISO dates)" });
  res.json(await unplannedActivities(String(req.params.id), s, e));
});

// POST /watch/sessions/:occId/send { athleteId } - one session to the watch by hand
router.post("/sessions/:occId/send", validate(z.object({ athleteId: z.string().min(1) })), async (req, res) => {
  try {
    const r = await sendSession(String(req.params.occId), req.body.athleteId);
    if (r === "sent") return res.json({ ok: true });
    res.status(r === "empty" ? 400 : 404).json({ message: r, error: { code: r.toUpperCase() } });
  } catch (err) {
    fail(res, err, "POST /watch/sessions/:occId/send");
  }
});

// DELETE /watch/sessions/:occId?athleteId= - take one session off the watch
router.delete("/sessions/:occId", async (req, res) => {
  const athleteId = String(req.query.athleteId ?? "");
  if (!athleteId) return res.status(400).json({ message: "athleteId is required" });
  try {
    await unsendSession(String(req.params.occId), athleteId);
    res.status(204).end();
  } catch (err) {
    fail(res, err, "DELETE /watch/sessions/:occId");
  }
});

// POST /watch/activities/:id/adopt - an unplanned activity becomes a personal session, done
router.post("/activities/:id/adopt", async (req, res) => {
  const exc = await adoptActivity(String(req.params.id));
  if (!exc) return res.status(404).json({ message: "Activity not found or already on a session", error: { code: "NOT_FOUND" } });
  res.status(201).json(exc);
});

// POST /watch/activities/:id/ignore - hide an unplanned activity from the board
router.post("/activities/:id/ignore", async (req, res) => {
  if (!(await ignoreActivity(String(req.params.id)))) return res.status(404).json({ message: "Activity not found" });
  res.status(204).end();
});

export default router;
